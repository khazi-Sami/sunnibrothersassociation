import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ImportType, PreparedRow } from "./importCatalog";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;
type Actor = { id: string; role: string };
const value = <T,>(row: PreparedRow, key: string) => row.resolved[key] as T;
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);
const audit = (actorId: string, entityType: string, entityId: string, action: string, before?: unknown, after?: unknown) => ({
  actorId, entityType, entityId, action,
  ...(before === undefined ? {} : { before: JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue }),
  ...(after === undefined ? {} : { after: JSON.parse(JSON.stringify(after)) as Prisma.InputJsonValue }),
});

export async function applyImport(tx: Tx, actor: Actor, kind: ImportType, rows: PreparedRow[]) {
  const created: string[] = [];
  const audits: Array<ReturnType<typeof audit>> = [];
  if (kind === "STUDENT_DETAILS") {
    const makeProfile = (row: PreparedRow) => ({
        fullName: value<string>(row, "name"),
        phone: value<string | null>(row, "phone"), schoolOrCollege: value<string | null>(row, "schoolOrCollege"),
        gradeOrClass: value<string | null>(row, "gradeOrClass"), city: value<string | null>(row, "city"),
        guardianName: value<string | null>(row, "guardianName"), guardianPhone: value<string | null>(row, "guardianPhone"),
        guardianRelationship: value<string | null>(row, "guardianRelationship"), address: value<string | null>(row, "address"),
        state: value<string | null>(row, "state"), country: value<string | null>(row, "country"),
        postalCode: value<string | null>(row, "postalCode"), preferredLanguage: value<string | null>(row, "preferredLanguage"),
        dateOfBirth: value<string | null>(row, "dateOfBirth") ? date(value<string>(row, "dateOfBirth")) : null,
      });
    const newRows = rows.filter(row => !value<string | null>(row, "studentId"));
    const existingRows = rows.filter(row => Boolean(value<string | null>(row, "studentId")));
    const newUsers = await Promise.all(newRows.map(async row => ({
      id: randomUUID(), email: value<string>(row, "email"), name: value<string>(row, "name"), role: "STUDENT" as const,
      studentStatus: "PENDING_APPROVAL" as const, studentNumber: value<string>(row, "studentNumber"),
      password: await bcrypt.hash(randomBytes(32).toString("base64url"), 12), isActive: true,
    })));
    if (newUsers.length) {
      await tx.user.createMany({ data: newUsers });
      await tx.studentProfile.createMany({ data: newRows.map((row, index) => ({ userId: newUsers[index].id, ...makeProfile(row) })) });
      await tx.studentStatusHistory.createMany({ data: newUsers.map(user => ({ studentId: user.id, actorId: actor.id, toStatus: "PENDING_APPROVAL" as const, reason: "Created by administrator bulk import" })) });
      await tx.studentNotification.createMany({ data: newUsers.map(user => ({ studentId: user.id, type: "ACCOUNT_PENDING", title: "Account pending approval", message: "An administrator created your student account. It will be available after approval." })) });
      await tx.adminNotification.createMany({ data: newUsers.map(user => ({ type: "STUDENT_REGISTERED", actorUserId: actor.id, title: "Student import needs approval", message: `${user.name} (${user.studentNumber}) was added as a pending student.`, entityType: "User", entityId: user.id })) });
      created.push(...newUsers.map(user => user.id));
    }
    for (const row of existingRows) {
      const studentId = value<string>(row, "studentId");
      const profile = makeProfile(row);
      const name = value<string>(row, "name");
      const studentNumber = value<string>(row, "studentNumber");
      await tx.user.update({ where: { id: studentId }, data: { name, studentNumber } });
      const profileUpdates = Object.fromEntries(Object.entries(profile).filter(([key, item]) => key === "fullName" || (key === "dateOfBirth" ? item !== null : Boolean(item))));
      await tx.studentProfile.upsert({ where: { userId: studentId }, create: { userId: studentId, ...profile }, update: profileUpdates });
    }
  } else if (kind === "TEACHER_DETAILS") {
    const makeProfile = (row: PreparedRow) => ({
      fullName: value<string>(row, "name"), phone: value<string | null>(row, "phone"), city: value<string | null>(row, "city"),
      qualifications: value<string | null>(row, "qualifications"), teachingExperience: value<string | null>(row, "teachingExperience"),
      subjects: value<string[]>(row, "subjects"), languages: value<string[]>(row, "languages"), shortBio: value<string | null>(row, "shortBio"),
    });
    const newRows = rows.filter(row => !value<string | null>(row, "teacherId"));
    const existingRows = rows.filter(row => Boolean(value<string | null>(row, "teacherId")));
    const newUsers = await Promise.all(newRows.map(async row => ({ id: randomUUID(), email: value<string>(row, "email"), name: value<string>(row, "name"), role: "TEACHER" as const, password: await bcrypt.hash(randomBytes(32).toString("base64url"), 12), isActive: true })));
    if (newUsers.length) {
      await tx.user.createMany({ data: newUsers });
      await tx.teacherProfile.createMany({ data: newRows.map((row, index) => ({ userId: newUsers[index].id, ...makeProfile(row), status: "PENDING" as const })) });
      await tx.adminNotification.createMany({ data: newUsers.map(user => ({ type: "TEACHER_IMPORTED", actorUserId: actor.id, title: "Teacher profile needs review", message: `${user.name} was created with a pending profile.`, entityType: "User", entityId: user.id })) });
      created.push(...newUsers.map(user => user.id));
    }
    for (const row of existingRows) {
      const teacherId = value<string>(row, "teacherId"), name = value<string>(row, "name"), profile = makeProfile(row);
      await tx.user.update({ where: { id: teacherId }, data: { name } });
      const profileUpdates = Object.fromEntries(Object.entries(profile).filter(([, item]) => Array.isArray(item) ? item.length > 0 : Boolean(item)));
      await tx.teacherProfile.upsert({ where: { userId: teacherId }, create: { userId: teacherId, ...profile, status: "PENDING" }, update: profileUpdates });
    }
  } else if (kind === "TEACHER_ASSIGNMENTS") {
    await tx.centreStaffAssignment.createMany({ data: rows.map(row => ({
      teacherId: value<string>(row, "teacherId"), yearId: value<string>(row, "yearId"), gradeId: value<string>(row, "gradeId"),
    })) });
    for (const row of rows) audits.push(audit(actor.id, "teacherAssignment", `${value<string>(row, "yearId")}:${value<string>(row, "gradeId")}:${value<string>(row, "teacherId")}`, "CREATE", undefined, row.resolved));
  } else if (kind === "CENTRE_ENROLLMENTS") {
    const transferRows = rows.filter(row => value<string>(row, "action") === "TRANSFER");
    if (transferRows.length) {
      const studentIds = [...new Set(transferRows.map(row => value<string>(row, "studentId")))];
      const yearIds = [...new Set(transferRows.map(row => value<string>(row, "yearId")))];
      const previous = await tx.centreEnrollment.findMany({ where: { studentId: { in: studentIds }, yearId: { in: yearIds }, endsOn: null } });
      const closeGroups = new Map<string, string[]>();
      for (const row of transferRows) {
        const studentId = value<string>(row, "studentId"), yearId = value<string>(row, "yearId"), startsOn = date(value<string>(row, "startsOn"));
        const current = previous.find(item => item.studentId === studentId && item.yearId === yearId);
        if (!current) throw new Error("A transfer enrollment changed during import. Preview the workbook again.");
        const endOn = new Date(startsOn.getTime() - 86_400_000), closeOn = endOn.toISOString().slice(0, 10);
        const group = closeGroups.get(closeOn) || []; group.push(current.id); closeGroups.set(closeOn, group);
        const closed = { ...current, endsOn: endOn, endReason: "TRANSFERRED" };
        audits.push(audit(actor.id, "enrollment", current.id, "TRANSFER_CLOSE", current, closed));
      }
      for (const [closeOn, ids] of closeGroups) await tx.centreEnrollment.updateMany({ where: { id: { in: ids }, endsOn: null }, data: { endsOn: date(closeOn), endReason: "TRANSFERRED" } });
    }
    const enrollments = rows.map(row => ({
      id: randomUUID(), studentId: value<string>(row, "studentId"), yearId: value<string>(row, "yearId"), gradeId: value<string>(row, "gradeId"),
      startsOn: date(value<string>(row, "startsOn")), endsOn: value<string | null>(row, "endsOn") ? date(value<string>(row, "endsOn")) : null,
      isAdmission: value<boolean>(row, "isAdmission"), endReason: value<string | null>(row, "endReason"),
    }));
    const result = await tx.centreEnrollment.createMany({ data: enrollments });
    if (result.count !== enrollments.length) throw new Error("Enrollment rows changed during this import. Preview the workbook again.");
    created.push(...enrollments.map(item => item.id));
    for (const enrollment of enrollments) audits.push(audit(actor.id, "enrollment", enrollment.id, "CREATE", undefined, enrollment));
  } else if (kind === "PHYSICAL_ATTENDANCE") {
    const records = rows.map(row => ({
      id: randomUUID(), enrollmentId: value<string>(row, "enrollmentId"), day: date(value<string>(row, "date")),
      status: value<"PRESENT" | "ABSENT" | "LATE" | "EXCUSED" | "UNMARKED">(row, "status"),
      remarks: value<string | null>(row, "remarks"), markedById: actor.id, updatedAt: new Date(),
    }));
    const result = await tx.centreStudentAttendance.createMany({ data: records });
    if (result.count !== records.length) throw new Error("Some attendance rows changed during this import. No rows were imported; preview the workbook again.");
    for (const record of records) audits.push(audit(actor.id, "studentAttendance", `${record.enrollmentId}:${record.day.toISOString().slice(0, 10)}`, "IMPORT", undefined, record));
    created.push(...records.map(record => record.id));
  } else if (kind === "FEE_STRUCTURES") {
    const pairs = [...new Map(rows.map(row => {
      const yearId = value<string>(row, "yearId"), gradeId = value<string>(row, "gradeId");
      return [`${yearId}:${gradeId}`, { yearId, gradeId, name: value<string>(row, "planName") }];
    })).values()];
    const existing = await tx.centreFeePlan.findMany({ where: { OR: pairs.map(({ yearId, gradeId }) => ({ yearId, gradeId })) }, select: { id: true, yearId: true, gradeId: true } });
    const existingPairs = new Set(existing.map(item => `${item.yearId}:${item.gradeId}`));
    const missing = pairs.filter(item => !existingPairs.has(`${item.yearId}:${item.gradeId}`)).map(item => ({ id: randomUUID(), ...item }));
    if (missing.length) await tx.centreFeePlan.createMany({ data: missing, skipDuplicates: true });
    const plans = await tx.centreFeePlan.findMany({ where: { OR: pairs.map(({ yearId, gradeId }) => ({ yearId, gradeId })) }, select: { id: true, yearId: true, gradeId: true } });
    const planIds = new Map(plans.map(plan => [`${plan.yearId}:${plan.gradeId}`, plan.id]));
    const installments = rows.map(row => ({ id: randomUUID(), planId: planIds.get(`${value<string>(row, "yearId")}:${value<string>(row, "gradeId")}`)!, label: value<string>(row, "installment"), dueOn: date(value<string>(row, "dueOn")), amount: value<number>(row, "amount"), sortOrder: value<number>(row, "sortOrder") }));
    const result = await tx.centreInstallment.createMany({ data: installments });
    if (result.count !== installments.length) throw new Error("Fee installments changed during this import. Preview the workbook again.");
    created.push(...installments.map(item => item.id));
    for (const installment of installments) audits.push(audit(actor.id, "feeInstallment", installment.id, "CREATE", undefined, installment));
  } else if (kind === "FEE_ASSIGNMENTS") {
    const ids = [...new Set(rows.map(row => value<string>(row, "installmentId")))];
    const installments = await tx.centreInstallment.findMany({ where: { id: { in: ids } }, select: { id: true, amount: true } });
    const amounts = new Map(installments.map(item => [item.id, item.amount]));
    const records = rows.map(row => ({ id: randomUUID(), enrollmentId: value<string>(row, "enrollmentId"), installmentId: value<string>(row, "installmentId"), amount: amounts.get(value<string>(row, "installmentId"))! }));
    const result = await tx.centreFeeAssignment.createMany({ data: records });
    if (result.count !== records.length) throw new Error("Some fee assignments changed during this import. Nothing was imported; preview the workbook again.");
    for (const record of records) audits.push(audit(actor.id, "feeAssignment", record.id, "CREATE", undefined, record));
    created.push(...records.map(record => record.id));
  } else if (kind === "COURSE_ASSIGNMENTS") {
    const enrollments = rows.map(row => ({ id: randomUUID(), studentId: value<string>(row, "studentId"), courseId: value<string>(row, "courseId") }));
    const result = await tx.enrollment.createMany({ data: enrollments });
    if (result.count !== enrollments.length) throw new Error("Course enrollments changed during this import. Preview the workbook again.");
    await tx.enrollmentHistory.createMany({ data: enrollments.map(item => ({ studentId: item.studentId, courseId: item.courseId, actorId: actor.id, action: "BULK_ENROLL" })) });
    created.push(...enrollments.map(item => item.id));
  }
  if (audits.length) await tx.centreAudit.createMany({ data: audits });
  return { createdRows: rows.length, createdIds: created };
}

export async function withImportLock<T>(db: Db, batchId: string, callback: (tx: Tx) => Promise<T>): Promise<T> {
  if (!("$transaction" in db)) throw new Error("Import transaction is unavailable");
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`admin-import:${batchId}`}, 481516))::text AS locked`;
    return callback(tx);
  }, { maxWait: 10000, timeout: 60000 });
}
