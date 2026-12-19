import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { cancelRecurringSessions, ScheduleAccessError, ScheduleError } from "@/lib/education/tuition";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const prisma = getPrisma();
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canTeach(user)) {
    return NextResponse.json({ error: "Only teachers can cancel classes" }, { status: 403 });
  }

  const { id } = await params;
  const klass = await prisma.class.findUnique({ where: { id } });
  if (!klass) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  if (user.role === "TEACHER" && klass.teacherId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({})) as { applyTo?: unknown };
  if (klass.seriesId) {
    try {
      const result = await cancelRecurringSessions(id, user, body.applyTo === "FUTURE" ? "FUTURE" : "OCCURRENCE");
      return NextResponse.json({ ok: true, ...result, message: "SBA classroom status was updated. Any active Google Meet conference remains separate." });
    } catch (error) {
      if (error instanceof ScheduleAccessError) return NextResponse.json({ error: error.message }, { status: 403 });
      if (error instanceof ScheduleError) return NextResponse.json({ error: error.message }, { status: 409 });
      throw error;
    }
  }

  if (klass.status === "ENDED" || klass.status === "CANCELLED") {
    return NextResponse.json({ error: "Cannot cancel an ended or already cancelled class" }, { status: 400 });
  }

  const updated = await prisma.$transaction(async tx => {
    const transition = await tx.class.updateMany({ where: { id, status: { in: ["SCHEDULED", "LIVE"] } }, data: { status: "CANCELLED" } });
    const cancelled = await tx.class.findUnique({ where: { id } });
    if (transition.count && cancelled) {
      const enrollments = await tx.enrollment.findMany({ where: { courseId: cancelled.courseId, student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { studentId: true } });
      const recipients = cancelled.sessionType === "COURSE" ? enrollments.map(row => row.studentId) : enrollments.map(row => row.studentId).filter(studentId => klass.assignedStudentIds.includes(studentId));
      if (recipients.length) await tx.studentNotification.createMany({ data: recipients.map(studentId => ({ studentId, type: "CLASS_CANCELLED", title: "Class cancelled", message: `${cancelled.title} has been cancelled.` })) });
    }
    return cancelled;
  });

  return NextResponse.json({ class: updated, message: "SBA classroom was cancelled. Any active Google Meet conference remains separate." });
}
