import { saveSession, saveRecurringSessions, validateSessionAccess, ScheduleError, ScheduleAccessError, studentSessionScope } from "@/lib/education/tuition";
import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { parseClassMediaInput } from "@/lib/education/videoLinks";
import { createGoogleMeetSpace, GoogleMeetError, googleOAuthConfigured, hashMeetOperationInput, prepareGoogleMeetOperation } from "@/lib/googleMeet";

export async function GET(req: Request) {
  const prisma = getPrisma();
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role === "TEACHER" && !canTeach(user)) return NextResponse.json({ error: "Teacher account is pending approval" }, { status: 403 });

  const now = new Date();
  const query = new URL(req.url).searchParams;
  const offset = Math.max(0, Math.min(100000, Number.parseInt(query.get("offset") || "0", 10) || 0));
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.get("limit") || "100", 10) || 100));
  const paging = { skip: query.has("limit") ? offset : undefined, take: query.has("limit") ? limit : undefined };
  function classResponse(classes: { course: { id: string; enrollments: unknown[] } }[]) {
    if (query.get("compact") !== "1") return NextResponse.json({ classes });
    const enrollmentsByCourse: Record<string, unknown[]> = {};
    const compact = classes.map(item => {
      const { enrollments, ...course } = item.course;
      enrollmentsByCourse[course.id] = enrollments;
      return { ...item, course };
    });
    return NextResponse.json({ classes: compact, enrollmentsByCourse });
  }

  const baseWhere = {
    scheduledAt: { gte: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) },
  };

  if (user.role === "ADMIN") {
    const classes = await prisma.class.findMany({
      where: baseWhere,
      orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      ...paging,
      include: {
        teacher: { select: { name: true, email: true } },
        course: { select: { id: true, title: true, enrollments: { select: { studentId: true, student: { select: { name: true } } } } } },
      },
    });
    return classResponse(classes);
  }

  if (user.role === "TEACHER") {
    const classes = await prisma.class.findMany({
      where: { ...baseWhere, teacherId: user.id },
      orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      ...paging,
      include: {
        teacher: { select: { name: true, email: true } },
        course: { select: { id: true, title: true, enrollments: { select: { studentId: true, student: { select: { name: true } } } } } },
      },
    });
    return classResponse(classes);
  }

  const classes = await prisma.class.findMany({
    where: {
      ...baseWhere,
      ...studentSessionScope(user.id),
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    ...paging,
    select: {
      id: true,
      title: true,
      description: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      classType: true,
      sessionType: true,
      subject: true,
      teacher: { select: { name: true, email: true } },
      course: { select: { id: true, title: true } },
    },
  });
  return NextResponse.json({
    classes: classes.map((klass) => ({
      ...klass,
      youtubeVideoId: null,
      googleMeetUrl: null,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canTeach(user)) {
    return NextResponse.json({ error: "Only teachers can schedule classes" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const startNow = body.startNow === true;
  if (startNow && (req.headers.get("origin") !== new URL(req.url).origin ||
    typeof body.requestKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestKey))) {
    return NextResponse.json({ error: "Invalid start request" }, { status: 400 });
  }

  const title = String(body.title ?? "").trim();
  const courseId = String(body.courseId ?? "").trim();
  const description = String(body.description ?? "").trim() || null;
  const scheduledAtRaw = startNow ? new Date().toISOString() : String(body.scheduledAt ?? "").trim();
  const durationMinutes = Number(body.durationMinutes ?? 45);
  const classType = body.classType;
  const automaticMeet = classType === "GOOGLE_MEET" && !String(body.googleMeetUrl ?? "").trim();
  if (automaticMeet && !googleOAuthConfigured()) return NextResponse.json({ error: "Automatic Google Meet creation is unavailable. Paste an existing Meet link." }, { status: 503 });
  const media = automaticMeet
    ? { ok: true as const, value: { classType: "GOOGLE_MEET" as const, youtubeVideoId: null, googleMeetUrl: null } }
    : parseClassMediaInput(classType, body.youtubeUrl, body.googleMeetUrl);

  if (!title || title.length > 160 || (description?.length ?? 0) > 2000 || !courseId || !scheduledAtRaw || !Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 480) {
    return NextResponse.json({ error: "title, courseId, scheduledAt, and valid durationMinutes are required" }, { status: 400 });
  }

  if (!media.ok) {
    return NextResponse.json({ error: media.error }, { status: 400 });
  }

  if (!/(Z|[+-]\d{2}:\d{2})$/.test(scheduledAtRaw)) return NextResponse.json({ error: "scheduledAt must include a timezone" }, { status: 400 });
  const scheduledAt = new Date(scheduledAtRaw);
  if (Number.isNaN(scheduledAt.getTime())) {
    return NextResponse.json({ error: "Invalid scheduledAt" }, { status: 400 });
  }

  if (!startNow && scheduledAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: "scheduledAt must be in the future" }, { status: 400 });
  }

  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  if (subject.length > 120) return NextResponse.json({ error: "Subject is too long" }, { status: 400 });
  const sessionData = { courseId, title, description, classType: media.value.classType, youtubeVideoId: media.value.youtubeVideoId, googleMeetUrl: media.value.googleMeetUrl, scheduledAt, durationMinutes, teacherId: "", subject: subject || null, sessionType: body.sessionType || "COURSE", assignedStudentIds: body.assignedStudentIds || [] };
  const recurrenceInput = body.recurrence;
  if (recurrenceInput !== undefined && (startNow || !recurrenceInput || typeof recurrenceInput !== "object")) {
    return NextResponse.json({ error: "Recurring classes must be scheduled for a later date" }, { status: 400 });
  }

  try {
    if (recurrenceInput) {
      const recurrenceBody = recurrenceInput as { frequency?: unknown; weekdays?: unknown; endsAt?: unknown };
      const frequency = recurrenceBody.frequency;
      const weekdays = recurrenceBody.weekdays;
      const endsAtRaw = typeof recurrenceBody.endsAt === "string" ? recurrenceBody.endsAt : "";
      if ((frequency !== "DAILY" && frequency !== "WEEKLY") || !Array.isArray(weekdays) || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6) || !/\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(endsAtRaw) || typeof body.scheduleKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.scheduleKey)) {
        return NextResponse.json({ error: "Choose a valid recurrence, weekdays and end date" }, { status: 400 });
      }
      const endsAt = new Date(endsAtRaw);
      if (Number.isNaN(endsAt.getTime())) return NextResponse.json({ error: "Invalid recurrence end date" }, { status: 400 });
      const result = await saveRecurringSessions(sessionData, user, { frequency, weekdays: weekdays as number[], endsAt, requestKey: body.scheduleKey });
      return NextResponse.json({ class: result.session, seriesId: result.seriesId, occurrenceCount: result.occurrenceCount }, { status: 201 });
    }

    if (startNow && automaticMeet) {
      const requestKey = body.requestKey as string;
      await validateSessionAccess(sessionData, user);
      const inputHash = hashMeetOperationInput({ courseId, title, description, durationMinutes, subject, sessionType: sessionData.sessionType, assignedStudentIds: [...sessionData.assignedStudentIds].sort() });
      const prepared = await prepareGoogleMeetOperation({ classId: requestKey, requestKey, teacherId: user.id, inputHash });
      let operation = prepared.operation;
      if (operation.status === "COMPLETED") {
        const existing = await getPrisma().class.findUnique({ where: { id: requestKey } });
        if (!existing) return NextResponse.json({ error: "The completed Meet class could not be found" }, { status: 409 });
        return NextResponse.json({ class: existing }, { status: 200 });
      }
      if (operation.status === "UNKNOWN") return NextResponse.json({ error: "Google’s response was interrupted. Check the teacher’s Meet account, then retry or create a new class only after confirming no link was created." }, { status: 409 });
      if (operation.status === "CREATING" && !prepared.ownsAttempt) return NextResponse.json({ error: "Google Meet is creating this class. Wait a moment and retry the same request." }, { status: 202, headers: { "Retry-After": "2" } });
      if (operation.status === "FAILED" && !prepared.ownsAttempt) return NextResponse.json({ error: "Google Meet could not create this space. Reconnect Google or try again." }, { status: 502 });

      if (operation.status === "CREATING" && prepared.ownsAttempt) {
        try {
          const space = await createGoogleMeetSpace(user.id);
          operation = await getPrisma().googleMeetOperation.update({ where: { classId: requestKey }, data: { status: "SPACE_READY", meetingUri: space.meetingUri, googleSpaceName: space.name, errorCode: null } });
        } catch (error) {
          if (error instanceof GoogleMeetError) {
            await getPrisma().googleMeetOperation.update({ where: { classId: requestKey }, data: { status: error.uncertain ? "UNKNOWN" : "FAILED", errorCode: error.code } });
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus === 429 ? 429 : error.uncertain ? 503 : error.httpStatus === 401 ? 401 : error.httpStatus === 403 ? 403 : 502 });
          }
          await getPrisma().googleMeetOperation.update({ where: { classId: requestKey }, data: { status: "UNKNOWN", errorCode: "GOOGLE_CREATE_OUTCOME_UNKNOWN" } });
          return NextResponse.json({ error: "Google’s response was interrupted. Retry this same class request to recover its saved meeting link." }, { status: 503 });
        }
      }
      if (!operation.meetingUri || !operation.googleSpaceName) return NextResponse.json({ error: "The Google Meet link is not available yet. Retry this same class request." }, { status: 409 });
      const result = await saveSession({ ...sessionData, googleMeetUrl: operation.meetingUri, googleSpaceName: operation.googleSpaceName }, user, undefined, requestKey);
      const completed = await getPrisma().googleMeetOperation.update({ where: { classId: requestKey }, data: { status: "COMPLETED", errorCode: null } });
      return NextResponse.json({ class: result, googleMeetUrl: completed.meetingUri, googleConferenceStarted: false }, { status: 201 });
    }

    const result = await saveSession(sessionData, user, undefined, startNow ? body.requestKey : undefined);
    return NextResponse.json({ class: result, googleConferenceStarted: false }, { status: 201 });
  } catch (error) {
    if (error instanceof ScheduleAccessError) return NextResponse.json({ error: error.message }, { status: 403 });
    if (error instanceof ScheduleError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof GoogleMeetError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}
