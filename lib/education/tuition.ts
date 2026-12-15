import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

export function studentSessionScope(studentId: string): Prisma.ClassWhereInput {
  return { course: { enrollments: { some: { studentId } } }, OR: [{ sessionType: "COURSE" }, { assignedStudentIds: { has: studentId } }] };
}
export function assignedToSession(item: { sessionType: string; assignedStudentIds: string[] }, studentId: string) {
  return item.sessionType === "COURSE" || item.assignedStudentIds.includes(studentId);
}
export class ScheduleError extends Error {}
export class ScheduleAccessError extends ScheduleError {}

export async function saveSession(data: Prisma.ClassUncheckedCreateInput, actor: { id: string; role: string }, id?: string, startKey?: string) {
  const started = performance.now();
  const timings: Record<string, number> = {};
  async function measure<T>(name: string, operation: () => Promise<T>) {
    const start = performance.now();
    try { return await operation(); }
    finally { timings[name] = Math.round(performance.now() - start); }
  }
  try {
    return await getPrisma().$transaction(async tx => {
      const [course] = await measure("courseAndEnrollmentMs", () => tx.$queryRaw<{
        teacherId: string; teacherRole: string; teacherActive: boolean;
        teacherStatus: string | null; studentIds: string[];
      }[]>`
        SELECT c."teacherId", u.role AS "teacherRole", u."isActive" AS "teacherActive",
          t.status AS "teacherStatus",
          ARRAY(SELECT e."studentId" FROM "Enrollment" e JOIN "User" s ON s.id = e."studentId"
            WHERE e."courseId" = c.id AND s."isActive" AND s.role = 'STUDENT') AS "studentIds"
        FROM "Course" c JOIN "User" u ON u.id = c."teacherId"
        LEFT JOIN "TeacherProfile" t ON t."userId" = u.id WHERE c.id = ${data.courseId}
      `);
      if (!course || (actor.role !== "ADMIN" && course.teacherId !== actor.id)) throw new ScheduleAccessError("Course is not assigned to you");
      if (course.teacherRole !== "TEACHER" || !course.teacherActive || course.teacherStatus !== "ACTIVE") throw new ScheduleError("Assign an active teacher to the course first");
      const sessionType = String(data.sessionType || "COURSE");
      const selected = data.assignedStudentIds as string[];
      if (!["COURSE", "INDIVIDUAL", "GROUP", "DOUBT_CLEARING"].includes(sessionType) || !Array.isArray(selected) || selected.length > 100 || selected.some(s => typeof s !== "string")) throw new ScheduleError("Invalid session assignment");
      const ids = [...new Set(selected)];
      if (sessionType === "INDIVIDUAL" && ids.length !== 1) throw new ScheduleError("Individual tuition requires one student");
      if ((sessionType === "GROUP" && ids.length < 2) || (sessionType === "DOUBT_CLEARING" && ids.length < 1)) throw new ScheduleError("Group tuition requires two students; doubt-clearing requires at least one");
      const eligible = new Set(course.studentIds);
      if (ids.some(s => !eligible.has(s))) throw new ScheduleError("Students must be active and enrolled in the course");
      const participants = sessionType === "COURSE" ? [...eligible] : ids;

      // Every scheduling writer takes the same ordered locks for shared resources.
      // Hash collisions can only serialize unrelated requests.
      const locks = [...new Set(["teacher:" + course.teacherId, ...participants.map(s => "student:" + s),
        ...(id ? ["class:" + id] : []), ...(startKey ? ["class:" + startKey] : [])])].sort();
      await measure("resourceLockMs", () => tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(key, 89340122))
        FROM (SELECT unnest(ARRAY[${Prisma.join(locks)}]::text[]) AS key ORDER BY key) ordered
      `);
      if (startKey) {
        const previous = await measure("idempotencyMs", () => tx.class.findUnique({ where: { id: startKey } }));
        if (previous) {
          if (previous.courseId !== data.courseId || previous.teacherId !== course.teacherId ||
            (actor.role !== "ADMIN" && previous.teacherId !== actor.id)) throw new ScheduleAccessError("Request key is unavailable");
          return previous;
        }
      }
      if (id) {
        const existing = await tx.class.findUnique({ where: { id }, select: { teacherId: true, status: true } });
        if (!existing || (actor.role !== "ADMIN" && existing.teacherId !== actor.id) || !["SCHEDULED", "LIVE"].includes(existing.status)) throw new ScheduleError("Class is not editable");
      }
      const start = new Date(data.scheduledAt);
      const end = new Date(start.getTime() + Number(data.durationMinutes) * 60000);
      const conflict = await measure("conflictQueryMs", () => tx.$queryRaw<{ id: string }[]>`
        SELECT c.id FROM "Class" c
        WHERE c.status IN ('SCHEDULED', 'LIVE')
          AND c."scheduledAt" < ${end}
          AND c."scheduledAt" + c."durationMinutes" * interval '1 minute' > ${start}
          AND (${id || ""} = '' OR c.id <> ${id || ""})
          AND (c."teacherId" = ${course.teacherId} OR
            c."assignedStudentIds" && ARRAY[${Prisma.join(participants.length ? participants : [""])}]::text[] OR
            (c."sessionType" = 'COURSE' AND EXISTS (
              SELECT 1 FROM "Enrollment" e WHERE e."courseId" = c."courseId"
                AND e."studentId" IN (${Prisma.join(participants.length ? participants : [""])})
            ))) LIMIT 1
      `);
      if (conflict.length) throw new ScheduleError("Schedule conflicts with a teacher or student's existing session");
      const value = { ...data, ...(startKey ? { id: startKey, status: "LIVE" as const } : {}), teacherId: course.teacherId, sessionType, assignedStudentIds: sessionType === "COURSE" ? [] : ids };
      const saved = await measure("classWriteMs", () => id ? tx.class.update({ where: { id }, data: value }) : tx.class.create({ data: value }));
      if (!id && participants.length) await measure("notificationWriteMs", () => tx.studentNotification.createMany({
        data: participants.map(studentId => ({ studentId, type: startKey ? "LIVE_CLASS" : "UPCOMING_CLASS",
          title: startKey ? "Class is live" : "Upcoming class scheduled",
          message: startKey ? `${saved.title} is live. Open your classroom.` : `${saved.title} has been scheduled. Open your class schedule for details.` })),
      }));
      return saved;
    }, { timeout: 15000 });
  } finally {
    if (process.env.VERCEL_ENV === "preview" || process.env.ACADEMY_PERF_LOG === "1") {
      console.info(JSON.stringify({ event: "academy.saveSession", totalMs: Math.round(performance.now() - started), timings }));
    }
  }
}
