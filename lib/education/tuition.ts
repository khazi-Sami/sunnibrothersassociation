import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

export function studentSessionScope(studentId: string): Prisma.ClassWhereInput {
  return { course: { enrollments: { some: { studentId } } }, OR: [{ sessionType: "COURSE" }, { assignedStudentIds: { has: studentId } }] };
}
export function assignedToSession(item: { sessionType: string; assignedStudentIds: string[] }, studentId: string) {
  return item.sessionType === "COURSE" || item.assignedStudentIds.includes(studentId);
}
export class ScheduleError extends Error {}

export async function saveSession(data: Prisma.ClassUncheckedCreateInput, actor: { id: string; role: string }, id?: string, startKey?: string) {
  return getPrisma().$transaction(async tx => {
    // One shared transaction lock serializes scheduling checks and writes, including
    // across serverless instances. Reads occur after the lock at READ COMMITTED.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(89340122)`;
    if (startKey) {
      const previous = await tx.class.findUnique({ where: { id: startKey } });
      if (previous) {
        const ownedCourse = await tx.course.findUnique({ where: { id: data.courseId }, select: { teacherId: true } });
        if (previous.courseId !== data.courseId || previous.teacherId !== ownedCourse?.teacherId ||
          (actor.role !== "ADMIN" && previous.teacherId !== actor.id)) throw new ScheduleError("Request key is unavailable");
        return previous;
      }
    }
    const existing = id ? await tx.class.findUnique({ where: { id } }) : null;
    if (id && (!existing || (actor.role !== "ADMIN" && existing.teacherId !== actor.id) || !["SCHEDULED", "LIVE"].includes(existing.status))) throw new ScheduleError("Class is not editable");
    const course = await tx.course.findUnique({ where: { id: data.courseId }, include: { enrollments: { include: { student: { select: { isActive: true, role: true } } } } } });
    if (!course || (actor.role !== "ADMIN" && course.teacherId !== actor.id)) throw new ScheduleError("Course is not assigned to you");
    const teacher = await tx.user.findFirst({ where: { id: course.teacherId, role: "TEACHER", isActive: true, teacherProfile: { status: "ACTIVE" } }, select: { id: true } });
    if (!teacher) throw new ScheduleError("Assign an active teacher to the course first");
    const sessionType = String(data.sessionType || "COURSE");
    const selected = data.assignedStudentIds as string[];
    if (!["COURSE", "INDIVIDUAL", "GROUP", "DOUBT_CLEARING"].includes(sessionType) || !Array.isArray(selected) || selected.length > 100 || selected.some(s => typeof s !== "string")) throw new ScheduleError("Invalid session assignment");
    const ids = [...new Set(selected)];
    if (sessionType === "INDIVIDUAL" && ids.length !== 1) throw new ScheduleError("Individual tuition requires one student");
    if ((sessionType === "GROUP" && ids.length < 2) || (sessionType === "DOUBT_CLEARING" && ids.length < 1)) throw new ScheduleError("Group tuition requires two students; doubt-clearing requires at least one");
    const eligible = course.enrollments.filter(e => e.student.isActive && e.student.role === "STUDENT").map(e => e.studentId);
    if (ids.some(s => !eligible.includes(s))) throw new ScheduleError("Students must be active and enrolled in the course");
    const participants = sessionType === "COURSE" ? eligible : ids;
    const start = new Date(data.scheduledAt).getTime();
    const end = start + Number(data.durationMinutes) * 60000;
    const candidates = await tx.class.findMany({ where: { id: id ? { not: id } : undefined, status: { in: ["SCHEDULED", "LIVE"] }, scheduledAt: { lt: new Date(end) } }, include: { course: { select: { enrollments: { select: { studentId: true } } } } } });
    for (const other of candidates) {
      if (other.scheduledAt.getTime() + other.durationMinutes * 60000 <= start) continue;
      const otherIds = other.sessionType === "COURSE" ? other.course.enrollments.map(e => e.studentId) : other.assignedStudentIds;
      if (other.teacherId === course.teacherId || participants.some(s => otherIds.includes(s))) throw new ScheduleError("Schedule conflicts with a teacher or student's existing session");
    }
    const value = { ...data, ...(startKey ? { id: startKey, status: "LIVE" as const } : {}), teacherId: course.teacherId, sessionType, assignedStudentIds: sessionType === "COURSE" ? [] : ids };
    const saved = id ? await tx.class.update({ where: { id }, data: value }) : await tx.class.create({ data: value });
    if (!id && participants.length) await tx.studentNotification.createMany({ data: participants.map(studentId => ({ studentId, type: startKey ? "LIVE_CLASS" : "UPCOMING_CLASS", title: startKey ? "Class is live" : "Upcoming class scheduled", message: startKey ? `${saved.title} is live. Open your classroom.` : `${saved.title} has been scheduled. Open your class schedule for details.` })) });
    return saved;
  }, { timeout: 15000 });
}
