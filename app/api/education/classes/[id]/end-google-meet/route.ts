import { NextResponse } from "next/server";
import { canTeach, getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { endGoogleMeetConference, GoogleMeetError } from "@/lib/googleMeet";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canTeach(user)) return NextResponse.json({ error: "Only teachers can end a Google Meet conference" }, { status: 403 });
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const { id } = await params;
  const prisma = getPrisma();
  const klass = await prisma.class.findUnique({ where: { id }, select: { id: true, status: true, classType: true, teacherId: true, googleSpaceName: true, googleConferenceEndedAt: true } });
  if (!klass) return NextResponse.json({ error: "Class not found" }, { status: 404 });
  if (user.role === "TEACHER" && klass.teacherId !== user.id) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (klass.classType !== "GOOGLE_MEET" || !klass.googleSpaceName) return NextResponse.json({ error: "This class was not created through a connected Google account." }, { status: 409 });
  if (klass.googleConferenceEndedAt) return NextResponse.json({ class: klass, googleConferenceEnded: true });
  const operation = await prisma.googleMeetOperation.findUnique({ where: { classId: id }, select: { teacherId: true } });
  if (!operation) return NextResponse.json({ error: "Google authorization for this meeting is unavailable." }, { status: 409 });
  try {
    await endGoogleMeetConference(operation.teacherId, klass.googleSpaceName);
    const googleConferenceEndedAt = new Date();
    const updated = await prisma.class.update({ where: { id }, data: { googleConferenceEndedAt }, select: { id: true, googleConferenceEndedAt: true, status: true } });
    return NextResponse.json({ class: updated, googleConferenceEnded: true });
  } catch (error) {
    if (error instanceof GoogleMeetError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus === 401 ? 401 : error.httpStatus === 403 ? 403 : error.httpStatus === 429 ? 429 : 502 });
    throw error;
  }
}
