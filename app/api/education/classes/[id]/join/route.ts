import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { assignedToSession } from "@/lib/education/tuition";
import { autoExpireClassIfNeeded } from "@/lib/education/liveClasses";
import { normalizeGoogleMeetUrl } from "@/lib/education/videoLinks";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  await autoExpireClassIfNeeded(id);
  const prisma = getPrisma();
  const klass = await prisma.class.findUnique({ where: { id }, include: { course: { select: { enrollments: { where: { studentId: user.id }, select: { id: true } } } } } });
  if (!klass || klass.status !== "LIVE" || klass.classType !== "GOOGLE_MEET" || klass.googleConferenceEndedAt) return NextResponse.json({ error: "Meeting is not live" }, { status: 409 });
  const student = user.role === "STUDENT" && klass.course.enrollments.length > 0 && assignedToSession(klass, user.id);
  const manager = user.role === "ADMIN" || (canTeach(user) && klass.teacherId === user.id);
  if (!student && !manager) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const url = normalizeGoogleMeetUrl(klass.googleMeetUrl || "");
  if (!url) return NextResponse.json({ error: "Meeting link unavailable" }, { status: 409 });
  if (student) await prisma.$transaction(async tx => {
    const now = new Date();
    await tx.classAttendance.upsert({ where: { classId_studentId: { classId: id, studentId: user.id } }, create: { classId: id, studentId: user.id, joinClickedAt: now, lastSeenAt: now }, update: { lastSeenAt: now } });
    await tx.classAttendance.updateMany({ where: { classId: id, studentId: user.id, joinClickedAt: null }, data: { joinClickedAt: now } });
  });
  return NextResponse.redirect(url, 303);
}
