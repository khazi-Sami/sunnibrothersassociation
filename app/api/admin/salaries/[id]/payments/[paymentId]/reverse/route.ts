import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { dateOnly, indiaBounds, indiaDay, isoDay } from "@/lib/centre/dates";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const schema = z.object({ requestKey: z.string().uuid(), reason: z.string().trim().min(3).max(500), reversedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const statusCode = (error: unknown) => typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : null;

export async function POST(req: Request, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  const { id, paymentId } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "A reversal date and reason are required" }, 400);
  try { dateOnly(parsed.data.reversedOn); } catch { return reply({ error: "Invalid reversal date" }, 400); }
  if (parsed.data.reversedOn > indiaDay()) return reply({ error: "A reversal date cannot be in the future" }, 400);
  const db = getPrisma();
  try {
    const result = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"salary-disbursement:" + id}, 918273))`;
      const existingRequest = await tx.teacherSalaryReversal.findUnique({ where: { requestKey: parsed.data.requestKey }, include: { ledgerTransaction: true } });
      if (existingRequest) {
        const old = await tx.teacherSalaryDisbursement.findUnique({ where: { id: existingRequest.disbursementId } });
        const matches = old?.salaryId === id && old.id === paymentId && existingRequest.reason === parsed.data.reason && isoDay(existingRequest.reversedOn) === parsed.data.reversedOn;
        if (!matches) throw Object.assign(new Error("Request key already used"), { status: 409 });
        return { reversal: existingRequest, alreadyCommitted: true };
      }
      const payment = await tx.teacherSalaryDisbursement.findUnique({ where: { id: paymentId }, include: { reversal: true, ledgerTransaction: true, salary: { include: { teacher: { select: { name: true } }, disbursements: { include: { reversal: true } }, reconciliations: true } } } });
      if (!payment || payment.salaryId !== id) throw Object.assign(new Error("Salary payment not found"), { status: 404 });
      if (payment.reversal) throw Object.assign(new Error("This salary payment has already been reversed"), { status: 409 });
      const reversedOn = dateOnly(parsed.data.reversedOn);
      if (reversedOn < payment.paidOn) throw Object.assign(new Error("Reversal date precedes the payment"), { status: 400 });
      const teacherName = payment.salary.teacher.name || payment.salary.teacherId;
      const ledger = await tx.financeTransaction.create({ data: {
        type: "INCOME", category: "SALARY_REVERSAL", amount: payment.amount,
        transactionDate: indiaBounds(parsed.data.reversedOn).start,
        description: `Salary reversal ${payment.salary.month}/${payment.salary.year} · ${teacherName}`,
        reference: payment.reference, relatedTeacherId: payment.salary.teacherId,
        paymentAccount: payment.account, sourceKey: "salary-reversal:" + parsed.data.requestKey,
        correctionOfId: payment.ledgerTransactionId, correctionReason: parsed.data.reason, createdById: actor.id,
      } });
      const reversal = await tx.teacherSalaryReversal.create({ data: { disbursementId: payment.id, requestKey: parsed.data.requestKey, ledgerTransactionId: ledger.id, reason: parsed.data.reason, reversedOn, actorId: actor.id }, include: { ledgerTransaction: true } });
      const paidAmount = payment.salary.reconciliations.reduce((sum, item) => sum + item.amount, 0) + payment.salary.disbursements.filter(item => item.id !== payment.id && !item.reversal).reduce((sum, item) => sum + item.amount, 0);
      const status = paidAmount >= payment.salary.finalAmount ? "PAID" : paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";
      const salary = await tx.teacherSalaryPayment.update({ where: { id }, data: { status, paidAt: status === "PAID" ? payment.salary.paidAt : null } });
      await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: id, action: "REVERSE_DISBURSEMENT", before: { paymentId: payment.id, amount: payment.amount, paidAmount: paidAmount + payment.amount }, after: { reversalId: reversal.id, amount: payment.amount, paidAmount, status: salary.status }, reason: parsed.data.reason } });
      return { reversal, salary, paidAmount, balance: Math.max(0, salary.finalAmount - paidAmount) };
    }, { timeout: 15000 });
    return reply(result, result.alreadyCommitted ? 200 : 201);
  } catch (error) {
    const status = statusCode(error);
    if (status) return reply({ error: error instanceof Error ? error.message : "Salary reversal failed" }, status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply({ error: "This salary payment was already reversed" }, 409);
    console.error("Salary reversal failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Salary reversal could not be recorded" }, 500);
  }
}
