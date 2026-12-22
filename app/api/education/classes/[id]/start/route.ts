import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { autoExpireClassIfNeeded } from "@/lib/education/liveClasses";
import { getStoredClassMediaError } from "@/lib/education/videoLinks";
import { createGoogleMeetSpace, GoogleMeetError, googleOAuthConfigured, hashMeetOperationInput, prepareGoogleMeetOperation } from "@/lib/googleMeet";
import { assignedToSession } from "@/lib/education/tuition";

const requestKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function markLive(prisma: ReturnType<typeof getPrisma>, id: string, googleSpace?: { name: string; meetingUri: string }) {
  return prisma.$transaction(async tx => {
    const transition = await tx.class.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "LIVE", ...(googleSpace ? { googleMeetUrl: googleSpace.meetingUri, googleSpaceName: googleSpace.name } : {}) } });
    const klass = await tx.class.findUnique({ where: { id } });
    if (!klass) return null;
    if (transition.count === 1) {
      const students = await tx.enrollment.findMany({ where: { courseId: klass.courseId, student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { studentId: true } });
      const recipients = klass.sessionType === "COURSE" ? students.map(row => row.studentId) : students.map(row => row.studentId).filter(studentId => assignedToSession(klass, studentId));
      if (recipients.length) await tx.studentNotification.createMany({ data: recipients.map(studentId => ({ studentId, type: "LIVE_CLASS", title: "Class is live", message: `${klass.title} is live. Open your classroom.` })) });
    }
    return klass;
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const prisma = getPrisma();
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canTeach(user)) {
    return NextResponse.json({ error: "Only teachers can start classes" }, { status: 403 });
  }

  const { id } = await params;
  await autoExpireClassIfNeeded(id);

  const klass = await prisma.class.findUnique({ where: { id } });
  if (!klass) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  if (user.role === "TEACHER" && klass.teacherId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (klass.status === "ENDED" || klass.status === "CANCELLED") {
    return NextResponse.json({ error: "Cannot start an ended or cancelled class" }, { status: 400 });
  }

  const mediaError = klass.classType === "GOOGLE_MEET" && !klass.googleMeetUrl ? null : getStoredClassMediaError({
    classType: klass.classType,
    youtubeVideoId: klass.youtubeVideoId,
    googleMeetUrl: klass.googleMeetUrl,
  });
  if (mediaError) {
    return NextResponse.json({ error: mediaError }, { status: 400 });
  }

  if (klass.status === "LIVE") return NextResponse.json({ class: klass, googleConferenceStarted: false });

  if (klass.classType === "GOOGLE_MEET" && !klass.googleMeetUrl) {
    if (!googleOAuthConfigured()) return NextResponse.json({ error: "Automatic Google Meet creation is unavailable. Add a manual Meet link before starting this class." }, { status: 503 });
    const body = await req.json().catch(() => null) as { requestKey?: unknown } | null;
    if (req.headers.get("origin") !== new URL(req.url).origin || typeof body?.requestKey !== "string" || !requestKeyPattern.test(body.requestKey)) {
      return NextResponse.json({ error: "Invalid Google Meet start request" }, { status: 400 });
    }
    try {
      const requestKey = body.requestKey;
      const prepared = await prepareGoogleMeetOperation({ classId: id, requestKey, teacherId: user.id, inputHash: hashMeetOperationInput({ classId: id }) });
      let operation = prepared.operation;
      if (operation.status === "UNKNOWN") return NextResponse.json({ error: "Google’s response was interrupted. Check the teacher’s Meet account before creating a new meeting." }, { status: 409 });
      if (operation.status === "CREATING" && !prepared.ownsAttempt) return NextResponse.json({ error: "Google Meet is creating this class. Retry in a moment." }, { status: 202, headers: { "Retry-After": "2" } });
      if (operation.status === "FAILED" && !prepared.ownsAttempt) return NextResponse.json({ error: "Google Meet could not create a space. Reconnect Google or try again." }, { status: 502 });
      if (operation.status === "COMPLETED") {
        const existing = await prisma.class.findUnique({ where: { id } });
        return existing ? NextResponse.json({ class: existing, googleConferenceStarted: false }) : NextResponse.json({ error: "Class not found" }, { status: 404 });
      }
      if (operation.status === "CREATING" && prepared.ownsAttempt) {
        try {
          const space = await createGoogleMeetSpace(user.id);
          operation = await prisma.googleMeetOperation.update({ where: { classId: id }, data: { status: "SPACE_READY", meetingUri: space.meetingUri, googleSpaceName: space.name, errorCode: null } });
        } catch (error) {
          if (error instanceof GoogleMeetError) {
            await prisma.googleMeetOperation.update({ where: { classId: id }, data: { status: error.uncertain ? "UNKNOWN" : "FAILED", errorCode: error.code } });
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus === 429 ? 429 : error.uncertain ? 503 : error.httpStatus === 401 ? 401 : error.httpStatus === 403 ? 403 : 502 });
          }
          await prisma.googleMeetOperation.update({ where: { classId: id }, data: { status: "UNKNOWN", errorCode: "GOOGLE_CREATE_OUTCOME_UNKNOWN" } });
          return NextResponse.json({ error: "Google’s response was interrupted. Retry the same class request to recover the meeting link." }, { status: 503 });
        }
      }
      if (!operation.meetingUri || !operation.googleSpaceName) return NextResponse.json({ error: "The meeting link is not available yet. Retry this class start." }, { status: 409 });
      const updated = await prisma.$transaction(async tx => {
        const transition = await tx.class.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "LIVE", googleMeetUrl: operation.meetingUri, googleSpaceName: operation.googleSpaceName } });
        const current = await tx.class.findUnique({ where: { id } });
        if (!current || !["SCHEDULED", "LIVE"].includes(current.status)) return null;
        if (transition.count === 1) {
          const enrolled = await tx.enrollment.findMany({ where: { courseId: current.courseId, student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { studentId: true } });
          const recipients = current.sessionType === "COURSE" ? enrolled.map(row => row.studentId) : enrolled.map(row => row.studentId).filter(studentId => assignedToSession(current, studentId));
          if (recipients.length) await tx.studentNotification.createMany({ data: recipients.map(studentId => ({ studentId, type: "LIVE_CLASS", title: "Class is live", message: `${current.title} is live. Open your classroom.` })) });
        }
        if (current.status === "LIVE" && current.googleSpaceName === operation.googleSpaceName && current.googleMeetUrl === operation.meetingUri) {
          await tx.googleMeetOperation.update({ where: { classId: id }, data: { status: "COMPLETED", errorCode: null } });
        }
        return current;
      });
      if (!updated) return NextResponse.json({ error: "Class changed while Google Meet was starting. Its generated link is saved for recovery." }, { status: 409 });
      return NextResponse.json({ class: updated, googleConferenceStarted: false });
    } catch (error) {
      if (error instanceof GoogleMeetError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
      throw error;
    }
  }

  const updated = await markLive(prisma, id);
  return updated ? NextResponse.json({ class: updated, googleConferenceStarted: false }) : NextResponse.json({ error: "Class not found" }, { status: 404 });
}
