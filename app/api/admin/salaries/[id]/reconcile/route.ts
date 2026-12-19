import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const schema = z.object({ requestKey: z.string().uuid(), amount: z.number().int().positive().max(100000000), ledgerTransactionId: z.string().min(1).max(160).optional(), note: z.string().trim().min(8).max(500) });
const statusCode = (error: unknown) => typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : null;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "A paid amount and reconciliation note are required" }, 400);
  const db = getPrisma();
  try {
    const result = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"salary-disbursement:" + id}, 918273))`;
      if (parsed.data.ledgerTransactionId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"salary-reconciliation-ledger:" + parsed.data.ledgerTransactionId}, 918273))`;
      const existing = await tx.teacherSalaryReconciliation.findUnique({ where: { requestKey: parsed.data.requestKey } });
      if (existing) {
        const matches = existing.salaryId === id && existing.amount === parsed.data.amount && existing.ledgerTransactionId === (parsed.data.ledgerTransactionId || null) && existing.note === parsed.data.note;
        if (!matches) throw Object.assign(new Error("Request key already used"), { status: 409 });
        return { reconciliation: existing, alreadyCommitted: true };
      }
      const salary = await tx.teacherSalaryPayment.findUnique({ where: { id }, include: { disbursements: { include: { reversal: true } }, reconciliations: true } });
      if (!salary) throw Object.assign(new Error("Salary record not found"), { status: 404 });
      const isLegacy = (salary.status === "PAID" || salary.status === "PARTIALLY_PAID") && salary.disbursements.length === 0;
      if (!isLegacy) throw Object.assign(new Error("This salary is not an unreconciled historical paid record"), { status: 409 });
      const alreadyRecorded = salary.reconciliations.reduce((sum, row) => sum + row.amount, 0);
      if (parsed.data.amount > salary.finalAmount - alreadyRecorded) throw Object.assign(new Error("Reconciled amount exceeds the salary total"), { status: 409 });
      if (parsed.data.ledgerTransactionId) {
        const ledger = await tx.financeTransaction.findUnique({ where: { id: parsed.data.ledgerTransactionId }, include: { salaryDisbursement: true, salaryReversal: true } });
        if (!ledger || ledger.type !== "EXPENSE" || ledger.correctionOfId || ledger.salaryDisbursement || ledger.salaryReversal) throw Object.assign(new Error("Choose an existing, uncorrected expense transaction"), { status: 400 });
        if (ledger.relatedTeacherId && ledger.relatedTeacherId !== salary.teacherId) throw Object.assign(new Error("The expense is linked to another teacher"), { status: 409 });
        if (!ledger.relatedTeacherId && !/salary|payroll/i.test(ledger.category)) throw Object.assign(new Error("Link a teacher expense or an existing salary/payroll category"), { status: 400 });
        const allocation = await tx.teacherSalaryReconciliation.aggregate({ where: { ledgerTransactionId: ledger.id }, _sum: { amount: true } });
        if (parsed.data.amount > ledger.amount - (allocation._sum.amount || 0)) throw Object.assign(new Error("Reconciliation exceeds the unallocated ledger amount"), { status: 409 });
      }
      const reconciliation = await tx.teacherSalaryReconciliation.create({ data: {
        salaryId: id, amount: parsed.data.amount, ledgerTransactionId: parsed.data.ledgerTransactionId || null,
        requestKey: parsed.data.requestKey, note: parsed.data.note, actorId: actor.id,
      } });
      const total = alreadyRecorded + parsed.data.amount;
      const updated = await tx.teacherSalaryPayment.update({ where: { id }, data: { status: total >= salary.finalAmount ? "PAID" : "PARTIALLY_PAID" } });
      await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: id, action: "RECONCILE_HISTORY", before: { legacyStatus: salary.status, previouslyReconciled: alreadyRecorded }, after: { reconciliationId: reconciliation.id, amount: reconciliation.amount, ledgerTransactionId: reconciliation.ledgerTransactionId, status: updated.status }, reason: reconciliation.note } });
      return { reconciliation, salary: updated, ledgerCreated: false, reconciledAmount: total };
    }, { timeout: 15000 });
    return reply(result, result.alreadyCommitted ? 200 : 201);
  } catch (error) {
    const status = statusCode(error);
    if (status) return reply({ error: error instanceof Error ? error.message : "Salary reconciliation failed" }, status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply({ error: "This reconciliation was already recorded" }, 409);
    console.error("Salary reconciliation failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Salary reconciliation could not be saved" }, 500);
  }
}
