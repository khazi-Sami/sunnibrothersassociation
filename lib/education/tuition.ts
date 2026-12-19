import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { getPrisma } from "@/lib/prisma";
import { buildRecurringDates } from "@/lib/education/recurrence";

export function studentSessionScope(studentId: string): Prisma.ClassWhereInput {
  return { course: { enrollments: { some: { studentId } } }, OR: [{ sessionType: "COURSE" }, { assignedStudentIds: { has: studentId } }] };
}
export function assignedToSession(item: { sessionType: string; assignedStudentIds: string[] }, studentId: string) {
  return item.sessionType === "COURSE" || item.assignedStudentIds.includes(studentId);
}
export class ScheduleError extends Error {}
export class ScheduleAccessError extends ScheduleError {}

export async function validateSessionAccess(data: Pick<Prisma.ClassUncheckedCreateInput, "courseId" | "sessionType" | "assignedStudentIds">, actor: { id: string; role: string }) {
  const [course] = await getPrisma().$queryRaw<{
    teacherId: string; teacherRole: string; teacherActive: boolean; teacherStatus: string | null; studentIds: string[];
  }[]>`
    SELECT c."teacherId", u.role AS "teacherRole", u."isActive" AS "teacherActive", t.status AS "teacherStatus",
      ARRAY(SELECT e."studentId" FROM "Enrollment" e JOIN "User" s ON s.id=e."studentId"
        WHERE e."courseId"=c.id AND s."isActive" AND s."studentStatus"='ACTIVE' AND s.role='STUDENT') AS "studentIds"
    FROM "Course" c JOIN "User" u ON u.id=c."teacherId" LEFT JOIN "TeacherProfile" t ON t."userId"=u.id WHERE c.id=${data.courseId}
  `;
  if (!course || (actor.role !== "ADMIN" && course.teacherId !== actor.id)) throw new ScheduleAccessError("Course is not assigned to you");
  if (course.teacherRole !== "TEACHER" || !course.teacherActive || course.teacherStatus !== "ACTIVE") throw new ScheduleError("Assign an active teacher to the course first");
  const sessionType = String(data.sessionType || "COURSE");
  const raw = data.assignedStudentIds;
  if (!["COURSE", "INDIVIDUAL", "GROUP", "DOUBT_CLEARING"].includes(sessionType) || !Array.isArray(raw) || raw.length > 100 || raw.some(studentId => typeof studentId !== "string")) throw new ScheduleError("Invalid session assignment");
  const ids = [...new Set(raw)];
  if (sessionType === "INDIVIDUAL" && ids.length !== 1) throw new ScheduleError("Individual tuition requires one student");
  if ((sessionType === "GROUP" && ids.length < 2) || (sessionType === "DOUBT_CLEARING" && ids.length < 1)) throw new ScheduleError("Group tuition requires two students; doubt-clearing requires at least one");
  const eligible = new Set(course.studentIds);
  if (ids.some(studentId => !eligible.has(studentId))) throw new ScheduleError("Students must be active and enrolled in the course");
}

export type RecurringSchedule = { frequency: "DAILY" | "WEEKLY"; weekdays: number[]; endsAt: Date; requestKey: string };

export async function saveRecurringSessions(data: Prisma.ClassUncheckedCreateInput, actor: { id: string; role: string }, recurrence: RecurringSchedule) {
  const started = performance.now();
  let dates: Date[];
  try { dates = buildRecurringDates(new Date(data.scheduledAt), recurrence); }
  catch (error) { throw new ScheduleError(error instanceof Error ? error.message : "Invalid recurring schedule"); }
  const hashInput = {
    courseId: data.courseId, title: data.title, description: data.description ?? null,
    classType: data.classType, youtubeVideoId: data.youtubeVideoId ?? null, googleMeetUrl: data.googleMeetUrl ?? null,
    durationMinutes: data.durationMinutes, subject: data.subject ?? null, sessionType: data.sessionType || "COURSE",
    assignedStudentIds: [...(data.assignedStudentIds as string[])].sort(), startsAt: dates[0].toISOString(), endsAt: recurrence.endsAt.toISOString(),
    frequency: recurrence.frequency, weekdays: [...recurrence.weekdays].sort((a, b) => a - b),
  };
  const inputHash = createHash("sha256").update(JSON.stringify(hashInput)).digest("hex");
  const prisma = getPrisma();

  const result = await prisma.$transaction(async tx => {
    const existingSeries = await tx.classSeries.findUnique({ where: { requestKey: recurrence.requestKey }, include: { classes: { orderBy: { scheduledAt: "asc" }, take: 1 } } });
    if (existingSeries) {
      if ((actor.role !== "ADMIN" && existingSeries.teacherId !== actor.id) || existingSeries.inputHash !== inputHash || !existingSeries.classes[0]) throw new ScheduleError("This schedule request key has already been used.");
      return { session: existingSeries.classes[0], seriesId: existingSeries.id, occurrenceCount: await tx.class.count({ where: { seriesId: existingSeries.id } }) };
    }

    const [course] = await tx.$queryRaw<{
      teacherId: string; teacherRole: string; teacherActive: boolean; teacherStatus: string | null; studentIds: string[];
    }[]>`
      SELECT c."teacherId", u.role AS "teacherRole", u."isActive" AS "teacherActive", t.status AS "teacherStatus",
        ARRAY(SELECT e."studentId" FROM "Enrollment" e JOIN "User" s ON s.id=e."studentId"
          WHERE e."courseId"=c.id AND s."isActive" AND s."studentStatus"='ACTIVE' AND s.role='STUDENT') AS "studentIds"
      FROM "Course" c JOIN "User" u ON u.id=c."teacherId" LEFT JOIN "TeacherProfile" t ON t."userId"=u.id WHERE c.id=${data.courseId}
    `;
    if (!course || (actor.role !== "ADMIN" && course.teacherId !== actor.id)) throw new ScheduleAccessError("Course is not assigned to you");
    if (course.teacherRole !== "TEACHER" || !course.teacherActive || course.teacherStatus !== "ACTIVE") throw new ScheduleError("Assign an active teacher to the course first");
    const sessionType = String(data.sessionType || "COURSE");
    const selected = data.assignedStudentIds as string[];
    if (!["COURSE", "INDIVIDUAL", "GROUP", "DOUBT_CLEARING"].includes(sessionType) || !Array.isArray(selected) || selected.length > 100 || selected.some(studentId => typeof studentId !== "string")) throw new ScheduleError("Invalid session assignment");
    const studentIds = [...new Set(selected)];
    if (sessionType === "INDIVIDUAL" && studentIds.length !== 1) throw new ScheduleError("Individual tuition requires one student");
    if ((sessionType === "GROUP" && studentIds.length < 2) || (sessionType === "DOUBT_CLEARING" && studentIds.length < 1)) throw new ScheduleError("Group tuition requires two students; doubt-clearing requires at least one");
    const eligible = new Set(course.studentIds);
    if (studentIds.some(studentId => !eligible.has(studentId))) throw new ScheduleError("Students must be active and enrolled in the course");
    const participants = sessionType === "COURSE" ? [...eligible] : studentIds;
    const resourceIds = [...new Set(["teacher:" + course.teacherId, ...participants.map(studentId => "student:" + studentId), "series:" + recurrence.requestKey])].sort();
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(key, 89340122))
      FROM (SELECT unnest(ARRAY[${Prisma.join(resourceIds)}]::text[]) AS key ORDER BY key) ordered
    `;
    const intervalClauses = dates.map(date => {
      const end = new Date(date.getTime() + Number(data.durationMinutes) * 60000);
      return Prisma.sql`(c."scheduledAt" < ${end} AND c."scheduledAt" + c."durationMinutes" * interval '1 minute' > ${date})`;
    });
    const studentArray = participants.length ? participants : [""];
    const conflict = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT c.id FROM "Class" c
      WHERE c.status IN ('SCHEDULED','LIVE') AND (${Prisma.join(intervalClauses, " OR ")}) AND
        (c."teacherId"=${course.teacherId} OR c."assignedStudentIds" && ARRAY[${Prisma.join(studentArray)}]::text[] OR
          (c."sessionType"='COURSE' AND EXISTS (SELECT 1 FROM "Enrollment" e WHERE e."courseId"=c."courseId" AND e."studentId" IN (${Prisma.join(studentArray)}))))
      LIMIT 1
    `);
    if (conflict.length) throw new ScheduleError("Schedule conflicts with a teacher or student's existing session");

    const series = await tx.classSeries.create({ data: {
      requestKey: recurrence.requestKey, inputHash, teacherId: course.teacherId, courseId: data.courseId,
      frequency: recurrence.frequency, weekdays: recurrence.frequency === "WEEKLY" ? [...new Set(recurrence.weekdays)].sort((a, b) => a - b) : [],
      startsAt: dates[0], endsAt: recurrence.endsAt, timeZone: "Asia/Kolkata",
    } });
    const rows = dates.map((scheduledAt, seriesIndex) => ({
      ...data, id: randomUUID(), seriesId: series.id, seriesIndex, scheduledAt, status: "SCHEDULED" as const,
      teacherId: course.teacherId, sessionType, assignedStudentIds: sessionType === "COURSE" ? [] : studentIds,
    }));
    await tx.class.createMany({ data: rows });
    if (participants.length) {
      const notices = dates.flatMap(scheduledAt => participants.map(studentId => ({
        studentId, type: "UPCOMING_CLASS", title: "Upcoming class scheduled",
        message: `${String(data.title)} is scheduled for ${scheduledAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. Open your class schedule for details.`,
      })));
      await tx.studentNotification.createMany({ data: notices });
    }
    return { session: rows[0], seriesId: series.id, occurrenceCount: dates.length };
  }, { timeout: 30000 });

  if (process.env.VERCEL_ENV === "preview" || process.env.ACADEMY_PERF_LOG === "1") {
    console.info(JSON.stringify({ event: "academy.saveRecurringSessions", elapsedMs: Math.round(performance.now() - started), occurrenceCount: result.occurrenceCount }));
  }
  return result;
}

export type RecurringSessionUpdate = {
  courseId: string;
  title: string;
  description: string | null;
  classType: "GOOGLE_MEET" | "YOUTUBE_LIVE";
  youtubeVideoId: string | null;
  googleMeetUrl: string | null;
  scheduledAt: Date;
  durationMinutes: number;
  teacherId: string;
  subject: string | null;
  sessionType: string;
  assignedStudentIds: string[];
};

export async function updateRecurringSessions(classId: string, data: RecurringSessionUpdate, actor: { id: string; role: string }, scope: "OCCURRENCE" | "FUTURE") {
  return getPrisma().$transaction(async tx => {
    const anchor = await tx.class.findUnique({ where: { id: classId }, include: { series: true } });
    if (!anchor || !anchor.seriesId || !anchor.series) throw new ScheduleError("Class is not part of a recurring series");
    if (actor.role !== "ADMIN" && anchor.teacherId !== actor.id) throw new ScheduleAccessError("Class is not assigned to you");
    if (anchor.status !== "SCHEDULED") throw new ScheduleError("Only scheduled occurrences can be edited");
    if (data.courseId !== anchor.series.courseId) throw new ScheduleError("A recurring series must keep its original course");
    let existing = scope === "FUTURE"
      ? await tx.class.findMany({ where: { seriesId: anchor.seriesId, status: "SCHEDULED", scheduledAt: { gte: anchor.scheduledAt } }, orderBy: { scheduledAt: "asc" } })
      : await tx.class.findMany({ where: { id: anchor.id, status: "SCHEDULED" } });
    if (!existing.length) throw new ScheduleError("No scheduled occurrences remain to edit");
    const course = await tx.course.findUnique({ where: { id: anchor.series.courseId }, select: { teacherId: true, teacher: { select: { role: true, isActive: true, teacherProfile: { select: { status: true } } } }, enrollments: { where: { student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { studentId: true } } } });
    if (!course || (actor.role !== "ADMIN" && course.teacherId !== actor.id)) throw new ScheduleAccessError("Course is not assigned to you");
    if (course.teacher.role !== "TEACHER" || !course.teacher.isActive || course.teacher.teacherProfile?.status !== "ACTIVE") throw new ScheduleError("Assign an active teacher to the course first");
    const selected = [...new Set(data.assignedStudentIds)];
    const sessionType = data.sessionType || "COURSE";
    if (!["COURSE", "INDIVIDUAL", "GROUP", "DOUBT_CLEARING"].includes(sessionType)) throw new ScheduleError("Invalid session assignment");
    if (sessionType === "INDIVIDUAL" && selected.length !== 1) throw new ScheduleError("Individual tuition requires one student");
    if ((sessionType === "GROUP" && selected.length < 2) || (sessionType === "DOUBT_CLEARING" && selected.length < 1)) throw new ScheduleError("Group tuition requires two students; doubt-clearing requires at least one");
    const eligible = new Set(course.enrollments.map(row => row.studentId));
    if (selected.some(studentId => !eligible.has(studentId))) throw new ScheduleError("Students must be active and enrolled in the course");
    const participants = sessionType === "COURSE" ? [...eligible] : selected;
    const idsToUpdate = existing.map(item => item.id).sort();
    const lockKeys = [...new Set(["teacher:" + course.teacherId, ...participants.map(studentId => "student:" + studentId), ...idsToUpdate.map(id => "class:" + id)])].sort();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(key, 89340122)) FROM (SELECT unnest(ARRAY[${Prisma.join(lockKeys)}]::text[]) AS key ORDER BY key) ordered`;
    const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Class" WHERE "id" = ANY(ARRAY[${Prisma.join(idsToUpdate)}]::text[]) AND "status"='SCHEDULED' ORDER BY "id" FOR UPDATE`);
    existing = await tx.class.findMany({ where: { id: { in: locked.map(row => row.id) }, status: "SCHEDULED" }, orderBy: { scheduledAt: "asc" } });
    const currentAnchor = existing.find(item => item.id === classId);
    if (!currentAnchor) throw new ScheduleError("This class started or changed while the series was being edited");
    const anchorTime = currentAnchor.scheduledAt.getTime();
    const scheduled = existing.map(item => new Date(data.scheduledAt.getTime() + item.scheduledAt.getTime() - anchorTime));
    if (scheduled.some(time => time.getTime() <= Date.now())) throw new ScheduleError("Class occurrences must remain in the future");
    const intervals = scheduled.map(time => Prisma.sql`(c."scheduledAt" < ${new Date(time.getTime() + data.durationMinutes * 60000)} AND c."scheduledAt" + c."durationMinutes" * interval '1 minute' > ${time})`);
    const studentArray = participants.length ? participants : [""];
    const conflicts = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT c.id FROM "Class" c WHERE c.status IN ('SCHEDULED','LIVE') AND (${Prisma.join(intervals, " OR ")})
      AND NOT (c.id = ANY(ARRAY[${Prisma.join(idsToUpdate)}]::text[]))
      AND (c."teacherId"=${course.teacherId} OR c."assignedStudentIds" && ARRAY[${Prisma.join(studentArray)}]::text[] OR
        (c."sessionType"='COURSE' AND EXISTS (SELECT 1 FROM "Enrollment" e WHERE e."courseId"=c."courseId" AND e."studentId" IN (${Prisma.join(studentArray)})))) LIMIT 1
    `);
    if (conflicts.length) throw new ScheduleError("Schedule conflicts with a teacher or student's existing session");
    const updated = [];
    for (let index = 0; index < existing.length; index += 1) {
      updated.push(await tx.class.update({ where: { id: existing[index].id }, data: {
        title: data.title, description: data.description, classType: data.classType, youtubeVideoId: data.youtubeVideoId,
        googleMeetUrl: data.googleMeetUrl, googleSpaceName: null, googleConferenceEndedAt: null, scheduledAt: scheduled[index],
        durationMinutes: data.durationMinutes, teacherId: course.teacherId, subject: data.subject, sessionType,
        assignedStudentIds: sessionType === "COURSE" ? [] : selected,
      } }));
    }
    return { session: updated[0], updatedCount: updated.length };
  }, { timeout: 20000 });
}

export async function cancelRecurringSessions(classId: string, actor: { id: string; role: string }, scope: "OCCURRENCE" | "FUTURE") {
  return getPrisma().$transaction(async tx => {
    const anchor = await tx.class.findUnique({ where: { id: classId }, include: { series: true } });
    if (!anchor) throw new ScheduleError("Class not found");
    if (actor.role !== "ADMIN" && anchor.teacherId !== actor.id) throw new ScheduleAccessError("Class is not assigned to you");
    if (["ENDED", "CANCELLED"].includes(anchor.status)) throw new ScheduleError("Cannot cancel an ended or already cancelled class");
    if (!anchor.seriesId || !anchor.series) return { cancelledCount: 1, cancelledIds: [anchor.id] };
    const where: Prisma.ClassWhereInput = scope === "FUTURE"
      ? { seriesId: anchor.seriesId, status: "SCHEDULED", scheduledAt: { gte: anchor.scheduledAt } }
      : { id: anchor.id, status: { in: ["SCHEDULED", "LIVE"] } };
    const candidates = await tx.class.findMany({ where, orderBy: { scheduledAt: "asc" } });
    if (!candidates.length) throw new ScheduleError("No scheduled occurrences remain to cancel");
    const lockKeys = candidates.map(item => "class:" + item.id).sort();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(key, 89340122)) FROM (SELECT unnest(ARRAY[${Prisma.join(lockKeys)}]::text[]) AS key ORDER BY key) ordered`;
    await tx.$queryRaw`SELECT "id" FROM "Class" WHERE "id" = ANY(ARRAY[${Prisma.join(candidates.map(item => item.id))}]::text[]) AND "status" IN ('SCHEDULED','LIVE') FOR UPDATE`;
    const current = await tx.class.findMany({ where: { ...where, id: { in: candidates.map(item => item.id) } }, orderBy: { scheduledAt: "asc" } });
    const result = await tx.class.updateMany({ where: { id: { in: current.map(item => item.id) }, status: { in: scope === "OCCURRENCE" ? ["SCHEDULED", "LIVE"] : ["SCHEDULED"] } }, data: { status: "CANCELLED" } });
    if (result.count) {
      const notices = [];
      const enrollmentRows = await tx.enrollment.findMany({ where: { courseId: { in: [...new Set(current.map(item => item.courseId))] }, student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { courseId: true, studentId: true } });
      const studentsByCourse = new Map<string, string[]>();
      for (const row of enrollmentRows) studentsByCourse.set(row.courseId, [...(studentsByCourse.get(row.courseId) || []), row.studentId]);
      for (const item of current) {
        if (!(["SCHEDULED", "LIVE"] as string[]).includes(item.status) || (scope === "FUTURE" && item.status !== "SCHEDULED")) continue;
        const enrollments = studentsByCourse.get(item.courseId) || [];
        const recipients = item.sessionType === "COURSE" ? enrollments : enrollments.filter(studentId => assignedToSession(item, studentId));
        notices.push(...recipients.map(studentId => ({ studentId, type: "CLASS_CANCELLED", title: "Class cancelled", message: `${item.title} scheduled for ${item.scheduledAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} has been cancelled.` })));
      }
      if (notices.length) await tx.studentNotification.createMany({ data: notices });
    }
    return { cancelledCount: result.count, cancelledIds: current.map(item => item.id) };
  }, { timeout: 20000 });
}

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
            WHERE e."courseId" = c.id AND s."isActive" AND s."studentStatus" = 'ACTIVE' AND s.role = 'STUDENT') AS "studentIds"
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
