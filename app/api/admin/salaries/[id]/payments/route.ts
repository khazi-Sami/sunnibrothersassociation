import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { dateOnly, indiaBounds, indiaDay, isoDay } from "@/lib/centre/dates";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const schema = z.object({ requestKey: z.string().uuid(), amount: z.number().int().positive().max(100000000), paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), account: z.enum(["CASH", "BANK", "OTHER"]), reference: z.string().trim().max(160).optional() });
const totalPaid = (salary: { disbursements: { amount: number; reversal: unknown }[]; reconciliations: { amount: number }[] }) => salary.disbursements.filter(payment => !payment.reversal).reduce((sum, payment) => sum + payment.amount, 0) + salary.reconciliations.reduce((sum, item) => sum + item.amount, 0);
const legacyUnreconciled = (salary: { status: string; finalAmount: number; disbursements: unknown[]; reconciliations: { amount: number }[] }) => (salary.status === "PAID" || salary.status === "PARTIALLY_PAID") && salary.disbursements.length === 0 && salary.reconciliations.reduce((sum, row) => sum + row.amount, 0) < salary.finalAmount;
function statusCode(error: unknown) { return typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : null; }

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Invalid salary payment" }, 400);
  try { dateOnly(parsed.data.paidOn); } catch { return reply({ error: "Invalid payment date" }, 400); }
  if (parsed.data.paidOn > indiaDay()) return reply({ error: "A salary payment date cannot be in the future" }, 400);
  const db = getPrisma();
  try {
    const result = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"salary-disbursement:" + id}, 918273))`;
      const existing = await tx.teacherSalaryDisbursement.findUnique({ where: { requestKey: parsed.data.requestKey }, include: { ledgerTransaction: true, reversal: true } });
      if (existing) {
        const matches = existing.salaryId === id && existing.amount === parsed.data.amount && isoDay(existing.paidOn) === parsed.data.paidOn && existing.account === parsed.data.account && (existing.reference || "") === (parsed.data.reference || "");
        if (!matches) throw Object.assign(new Error("Request key already used"), { status: 409 });
        return { payment: existing, alreadyCommitted: true };
      }
      const salary = await tx.teacherSalaryPayment.findUnique({ where: { id }, include: { teacher: { select: { name: true } }, disbursements: { include: { reversal: true } }, reconciliations: true } });
      if (!salary) throw Object.assign(new Error("Salary record not found"), { status: 404 });
      if (legacyUnreconciled(salary)) throw Object.assign(new Error("Reconcile the historical paid status before recording another payout"), { status: 409 });
      if (salary.status === "ON_HOLD") throw Object.assign(new Error("This salary is on hold"), { status: 409 });
      const paid = totalPaid(salary);
      const balance = salary.finalAmount - paid;
      if (parsed.data.amount > balance) throw Object.assign(new Error("Payment exceeds the remaining salary balance"), { status: 409 });
      const payrollName = salary.teacher.name || salary.teacherId;
      const ledger = await tx.financeTransaction.create({ data: {
        type: "EXPENSE", category: "SALARY", amount: parsed.data.amount,
        transactionDate: indiaBounds(parsed.data.paidOn).start,
        description: `Salary payment ${salary.month}/${salary.year} · ${payrollName}`,
        reference: parsed.data.reference || null, relatedTeacherId: salary.teacherId,
        paymentAccount: parsed.data.account, sourceKey: "salary-payment:" + parsed.data.requestKey, createdById: actor.id,
      } });
      const payment = await tx.teacherSalaryDisbursement.create({ data: {
        salaryId: salary.id, requestKey: parsed.data.requestKey, amount: parsed.data.amount,
        paidOn: dateOnly(parsed.data.paidOn), account: parsed.data.account, reference: parsed.data.reference || null,
        ledgerTransactionId: ledger.id, createdById: actor.id,
      }, include: { ledgerTransaction: true, reversal: true } });
      const total = paid + payment.amount;
      const updated = await tx.teacherSalaryPayment.update({ where: { id }, data: { status: total >= salary.finalAmount ? "PAID" : "PARTIALLY_PAID", paidAt: total >= salary.finalAmount ? indiaBounds(parsed.data.paidOn).start : null } });
      await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: id, action: "DISBURSE", before: { paidAmount: paid, balance }, after: { paymentId: payment.id, amount: payment.amount, status: updated.status, balance: Math.max(0, updated.finalAmount - total) }, reason: payment.reference || undefined } });
      return { payment, salary: updated, paidAmount: total, balance: Math.max(0, updated.finalAmount - total) };
    }, { timeout: 15000 });
    return reply(result, result.alreadyCommitted ? 200 : 201);
  } catch (error) {
    const status = statusCode(error);
    if (status) return reply({ error: error instanceof Error ? error.message : "Salary payment failed" }, status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await db.teacherSalaryDisbursement.findUnique({ where: { requestKey: parsed.data.requestKey }, include: { ledgerTransaction: true, reversal: true } });
      if (existing && existing.salaryId === id && existing.amount === parsed.data.amount && isoDay(existing.paidOn) === parsed.data.paidOn && existing.account === parsed.data.account && (existing.reference || "") === (parsed.data.reference || "")) return reply({ payment: existing, alreadyCommitted: true });
      return reply({ error: "This salary payment request was already applied" }, 409);
    }
    console.error("Salary payment failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Salary payment could not be recorded" }, 500);
  }
}
