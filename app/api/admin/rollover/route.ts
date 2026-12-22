import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { withImportLock } from "@/lib/admin/importApply";

export const runtime = "nodejs";
export const maxDuration = 60;

type Decision = { enrollmentId: string; action: "PROMOTE" | "REPEAT" | "GRADUATE" | "WITHDRAW" | "DEFER"; targetGradeId: string | null };
const day = (value: Date) => value.toISOString().slice(0, 10);
const jsonError = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

async function admin() {
  const user = await getCurrentDatabaseUser();
  if (!user) return { response: jsonError("Unauthorized", 401) };
  if (user.role !== "ADMIN") return { response: jsonError("Administrator access required", 403) };
  return { user };
}

export async function GET(request: Request) {
  const auth = await admin();
  if (auth.response) return auth.response;
  const sourceYearId = new URL(request.url).searchParams.get("sourceYearId");
  if (!sourceYearId) return jsonError("Select an academic year to roll over.");
  const prisma = getPrisma();
  const source = await prisma.centreAcademicYear.findUnique({ where: { id: sourceYearId } });
  if (!source) return jsonError("Source academic year was not found.", 404);
  const [years, grades, enrollments] = await Promise.all([
    prisma.centreAcademicYear.findMany({ orderBy: { startsOn: "asc" }, select: { id: true, name: true, startsOn: true, endsOn: true } }),
    prisma.centreGrade.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } }),
    prisma.centreEnrollment.findMany({
      where: { yearId: sourceYearId, startsOn: { lte: source.endsOn }, OR: [{ endsOn: null }, { endsOn: { gte: source.endsOn } }] },
      orderBy: [{ grade: { sortOrder: "asc" } }, { student: { studentNumber: "asc" } }],
      select: { id: true, studentId: true, gradeId: true, startsOn: true, endsOn: true, student: { select: { name: true, studentNumber: true } }, grade: { select: { name: true, sortOrder: true } } },
    }),
  ]);
  const targetByOrder = new Map(grades.map(grade => [grade.sortOrder, grade]));
  const candidates = enrollments.map(enrollment => {
    const next = targetByOrder.get(enrollment.grade.sortOrder + 1);
    return {
      enrollmentId: enrollment.id,
      studentNumber: enrollment.student.studentNumber,
      name: enrollment.student.name,
      currentGradeId: enrollment.gradeId,
      currentGrade: enrollment.grade.name,
      suggestedAction: next ? "PROMOTE" : "GRADUATE",
      suggestedGradeId: next?.id || null,
      suggestedGrade: next?.name || null,
    };
  });
  return NextResponse.json({ source: { ...source, endsOn: day(source.endsOn) }, years: years.map(year => ({ ...year, startsOn: day(year.startsOn), endsOn: day(year.endsOn) })), grades, candidates }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const auth = await admin();
  if (auth.response) return auth.response;
  const { user } = auth;
  let body: unknown;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  if (!body || typeof body !== "object" || !("mode" in body)) return jsonError("Invalid rollover request.");
  const mode = (body as { mode?: unknown }).mode;
  const prisma = getPrisma();
  if (mode === "commit") {
    const batchId = (body as { batchId?: unknown }).batchId;
    if (typeof batchId !== "string" || batchId.length > 128) return jsonError("Preview rollover decisions before confirming.");
    try {
      const result = await withImportLock(prisma, batchId, async tx => {
        const batch = await tx.adminImportBatch.findUnique({ where: { id: batchId } });
        if (!batch || batch.kind !== "ACADEMIC_ROLLOVER") throw new Error("Rollover preview was not found. Preview the decisions again.");
        if (batch.status === "COMMITTED") return { status: "COMMITTED", applied: batch.committedRows, alreadyCommitted: true };
        const plan = batch.plan as unknown as { sourceYearId: string; targetYearId: string; decisions: Decision[] } | null;
        if (!plan || !Array.isArray(plan.decisions)) throw new Error("Rollover preview is invalid.");
        const [source, target, grades] = await Promise.all([
          tx.centreAcademicYear.findUnique({ where: { id: plan.sourceYearId } }),
          tx.centreAcademicYear.findUnique({ where: { id: plan.targetYearId } }),
          tx.centreGrade.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } }),
        ]);
        if (!source || !target || target.startsOn <= source.endsOn) throw new Error("Academic years changed since preview. Check the year dates and preview again.");
        const candidates = await tx.centreEnrollment.findMany({ where: { yearId: source.id, startsOn: { lte: source.endsOn }, OR: [{ endsOn: null }, { endsOn: { gte: source.endsOn } }] }, select: { id: true, studentId: true, gradeId: true, startsOn: true, endsOn: true, grade: { select: { name: true, sortOrder: true } } } });
        const byEnrollment = new Map(candidates.map(item => [item.id, item]));
        if (candidates.length !== plan.decisions.length || plan.decisions.some(item => !byEnrollment.has(item.enrollmentId))) throw new Error("Student enrollments changed since preview. Review the new roster and preview again.");
        const gradeById = new Map(grades.map(grade => [grade.id, grade]));
        for (const decision of plan.decisions) {
          const current = byEnrollment.get(decision.enrollmentId)!;
          if ((decision.action === "PROMOTE" || decision.action === "REPEAT") && (!decision.targetGradeId || !gradeById.has(decision.targetGradeId))) throw new Error("Every promoted or repeating student needs a valid destination grade.");
          if (decision.action === "PROMOTE" && gradeById.get(decision.targetGradeId!)!.sortOrder <= current.grade.sortOrder) throw new Error("Promotion targets must be above the current grade.");
          if (decision.action === "REPEAT" && decision.targetGradeId !== current.gradeId) throw new Error("A repeat decision must retain the current grade.");
          if (decision.action === "GRADUATE" && current.grade.sortOrder !== Math.max(...grades.map(grade => grade.sortOrder))) throw new Error("Only students in the final grade can be marked graduated.");
        }
        const targetExisting = await tx.centreEnrollment.findMany({ where: { yearId: target.id, studentId: { in: candidates.map(item => item.studentId) } }, select: { studentId: true } });
        const destinationStudents = new Set(targetExisting.map(item => item.studentId));
        if (plan.decisions.some(item => item.action !== "DEFER" && destinationStudents.has(byEnrollment.get(item.enrollmentId)!.studentId))) throw new Error("Some selected students already have destination-year enrollment. Defer them or remove them from this rollover before confirming.");
        const closeReason = (action: Decision["action"]) => action === "PROMOTE" ? "PROMOTED" : action === "REPEAT" ? "REPEATED" : action === "GRADUATE" ? "GRADUATED" : action === "WITHDRAW" ? "WITHDRAWN" : "DEFERRED";
        const closeGroups = new Map<string, string[]>();
        for (const decision of plan.decisions) { const reason = closeReason(decision.action); const group = closeGroups.get(reason) || []; group.push(decision.enrollmentId); closeGroups.set(reason, group); }
        await Promise.all([...closeGroups].map(([reason, enrollmentIds]) => tx.centreEnrollment.updateMany({ where: { id: { in: enrollmentIds } }, data: { endsOn: source.endsOn, endReason: reason } })));
        const audits: Array<{ actorId: string; entityType: string; entityId: string; action: string; before: Prisma.InputJsonValue; after: Prisma.InputJsonValue }> = [];
        for (const decision of plan.decisions) {
          const current = byEnrollment.get(decision.enrollmentId)!;
          const closed = { ...current, endsOn: source.endsOn, endReason: closeReason(decision.action) };
          audits.push({ actorId: user.id, entityType: "enrollment", entityId: current.id, action: "ACADEMIC_ROLLOVER_CLOSE", before: JSON.parse(JSON.stringify(current)) as Prisma.InputJsonValue, after: JSON.parse(JSON.stringify(closed)) as Prisma.InputJsonValue });
        }
        const destinations = plan.decisions.filter(item => item.action === "PROMOTE" || item.action === "REPEAT").map(item => ({ id: randomUUID(), studentId: byEnrollment.get(item.enrollmentId)!.studentId, yearId: target.id, gradeId: item.targetGradeId!, startsOn: target.startsOn, isAdmission: false }));
        if (destinations.length) {
          const created = await tx.centreEnrollment.createMany({ data: destinations });
          if (created.count !== destinations.length) throw new Error("Destination enrollments changed during rollover. Preview the roster again.");
          for (const enrollment of destinations) audits.push({ actorId: user.id, entityType: "enrollment", entityId: enrollment.id, action: "ACADEMIC_ROLLOVER_CREATE", before: Prisma.JsonNull as unknown as Prisma.InputJsonValue, after: JSON.parse(JSON.stringify(enrollment)) as Prisma.InputJsonValue });
        }
        if (audits.length) await tx.centreAudit.createMany({ data: audits });
        const applied = plan.decisions.filter(item => item.action !== "DEFER").length;
        const deferred = plan.decisions.length - applied;
        await tx.adminImportBatch.update({ where: { id: batch.id }, data: { status: "COMMITTED", committedRows: plan.decisions.length, committedAt: new Date() } });
        await tx.adminNotification.create({ data: { type: "ACADEMIC_ROLLOVER", actorUserId: user.id, title: "Academic year rollover completed", message: `${plan.decisions.length} source enrollments were closed; ${destinations.length} destination enrollments were created.`, entityType: "AcademicYear", entityId: target.id } });
        return { status: "COMMITTED", applied, alreadyCommitted: false, deferred, destinationEnrollments: destinations.length };
      });
      return NextResponse.json(result);
    } catch (error) { return jsonError(error instanceof Error ? error.message : "Rollover failed. No partial records were written.", 409); }
  }
  if (mode !== "preview") return jsonError("Choose preview or commit.");
  const input = body as { sourceYearId?: unknown; targetYearId?: unknown; decisions?: unknown };
  if (typeof input.sourceYearId !== "string" || typeof input.targetYearId !== "string" || !Array.isArray(input.decisions) || input.decisions.length > 500) return jsonError("Select source and destination academic years and provide the student decisions.");
  const decisions: Decision[] = [];
  const seen = new Set<string>();
  for (const item of input.decisions) {
    if (!item || typeof item !== "object") return jsonError("Invalid student decision.");
    const row = item as Record<string, unknown>;
    if (typeof row.enrollmentId !== "string" || seen.has(row.enrollmentId) || !["PROMOTE", "REPEAT", "GRADUATE", "WITHDRAW", "DEFER"].includes(String(row.action)) || (row.targetGradeId !== null && typeof row.targetGradeId !== "string")) return jsonError("Each student must have one valid rollover decision.");
    seen.add(row.enrollmentId);
    decisions.push({ enrollmentId: row.enrollmentId, action: row.action as Decision["action"], targetGradeId: row.targetGradeId as string | null });
  }
  const canonical = JSON.stringify({ actorId: user.id, sourceYearId: input.sourceYearId, targetYearId: input.targetYearId, decisions: decisions.sort((a,b) => a.enrollmentId.localeCompare(b.enrollmentId)) });
  const sourceHash = createHash("sha256").update(canonical).digest("hex");
  const [source, target, grades] = await Promise.all([
    prisma.centreAcademicYear.findUnique({ where: { id: input.sourceYearId } }),
    prisma.centreAcademicYear.findUnique({ where: { id: input.targetYearId } }),
    prisma.centreGrade.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } }),
  ]);
  if (!source || !target || source.id === target.id || target.startsOn <= source.endsOn) return jsonError("Choose an existing destination year that starts after the source year ends.");
  const active = await prisma.centreEnrollment.findMany({ where: { yearId: source.id, startsOn: { lte: source.endsOn }, OR: [{ endsOn: null }, { endsOn: { gte: source.endsOn } }] }, select: { id: true } });
  if (active.length !== decisions.length || decisions.some(decision => !active.some(enrollment => enrollment.id === decision.enrollmentId))) return jsonError("The submitted decisions must cover each active source-year enrollment exactly once.", 409);
  const plan = { sourceYearId: source.id, targetYearId: target.id, decisions };
  const existing = await prisma.adminImportBatch.findUnique({ where: { kind_sourceHash: { kind: "ACADEMIC_ROLLOVER", sourceHash } }, select: { id: true, status: true } });
  if (existing?.status === "COMMITTED") return jsonError("These exact rollover decisions were already applied.", 409);
  const batch = await prisma.adminImportBatch.upsert({
    where: { kind_sourceHash: { kind: "ACADEMIC_ROLLOVER", sourceHash } },
    create: { kind: "ACADEMIC_ROLLOVER", filename: "Academic year rollover", sourceHash, status: "PREVIEWED", totalRows: decisions.length, validRows: decisions.length, errorRows: 0, createdById: user.id, plan: plan as unknown as Prisma.InputJsonValue },
    update: { totalRows: decisions.length, validRows: decisions.length, errorRows: 0, rowErrors: [], plan: plan as unknown as Prisma.InputJsonValue },
    select: { id: true, status: true },
  });
  if (batch.status === "COMMITTED") return jsonError("These exact rollover decisions were already applied.", 409);
  return NextResponse.json({ batchId: batch.id, source, target, decisions: decisions.length, plan: decisions, grades }, { headers: { "Cache-Control": "private, no-store" } });
}
