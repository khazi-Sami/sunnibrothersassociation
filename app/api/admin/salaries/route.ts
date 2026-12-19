import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
async function requireAdmin() {
  const user = await getCurrentDatabaseUser();
  return user?.role === "ADMIN" ? user : null;
}
const salarySchema = z.object({
  id: z.string().min(1).optional(), teacherId: z.string().min(1),
  month: z.number().int().min(1).max(12), year: z.number().int().min(2020).max(2100),
  baseAmount: z.number().int().nonnegative().max(100000000),
  bonusAmount: z.number().int().nonnegative().max(100000000).default(0),
  deductionAmount: z.number().int().nonnegative().max(100000000).default(0),
  status: z.enum(["PENDING", "ON_HOLD"]).default("PENDING"),
  paymentReference: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

function summarize<T extends { status: string; finalAmount: number; disbursements: { amount: number; reversal: unknown }[]; reconciliations: { amount: number; ledgerTransactionId: string | null; note: string; createdAt: Date }[] }>(salary: T) {
  const disbursed = salary.disbursements.filter(item => !item.reversal).reduce((sum, item) => sum + item.amount, 0);
  const reconciled = salary.reconciliations.reduce((sum, item) => sum + item.amount, 0);
  const legacyUnreconciled = (salary.status === "PAID" || salary.status === "PARTIALLY_PAID") && salary.disbursements.length === 0 && reconciled < salary.finalAmount;
  const paidAmount = disbursed + reconciled;
  return { ...salary, paidAmount, balance: legacyUnreconciled ? null : Math.max(0, salary.finalAmount - paidAmount), legacyUnreconciled };
}

export async function GET(req: Request) {
  if (!await requireAdmin()) return reply({ error: "Forbidden" }, 403);
  const params = new URL(req.url).searchParams;
  const teacherId = params.get("teacherId") || undefined;
  const month = Number(params.get("month")) || undefined;
  const year = Number(params.get("year")) || undefined;
  const q = (params.get("q") || "").trim().slice(0, 100);
  const status = params.get("status");
  const limit = Math.max(1, Math.min(100, Number(params.get("limit")) || 50));
  const page = Math.max(1, Math.min(10001, Number(params.get("page")) || 1));
  const skip = Math.min(100000, (page - 1) * limit);
  const where: Prisma.TeacherSalaryPaymentWhereInput = {
    ...(teacherId ? { teacherId } : {}), ...(month ? { month } : {}), ...(year ? { year } : {}),
    ...(status === "PENDING" || status === "PARTIALLY_PAID" || status === "PAID" || status === "ON_HOLD" ? { status } : {}),
    ...(q ? { teacher: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } } : {}),
  };
  const prisma = getPrisma();
  const [rows, total] = await Promise.all([
    prisma.teacherSalaryPayment.findMany({
      where, orderBy: [{ year: "desc" }, { month: "desc" }, { teacher: { name: "asc" } }], skip, take: limit,
      include: {
        teacher: { select: { id: true, name: true, email: true } },
        disbursements: { orderBy: { paidOn: "desc" }, include: { reversal: true } },
        reconciliations: { orderBy: { createdAt: "desc" }, select: { id: true, amount: true, ledgerTransactionId: true, note: true, createdAt: true } },
      },
    }),
    prisma.teacherSalaryPayment.count({ where }),
  ]);
  const salaries = rows.map(summarize);
  return reply({ salaries, total, page, limit, hasMore: skip + rows.length < total, legacyUnreconciled: salaries.filter(row => row.legacyUnreconciled).length });
}

export async function POST(req: Request) {
  const actor = await requireAdmin();
  if (!actor) return reply({ error: "Forbidden" }, 403);
  const parsed = salarySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.id) return reply({ error: "Valid salary details are required" }, 400);
  const data = salarySchema.omit({ id: true }).parse(parsed.data);
  const finalAmount = data.baseAmount + data.bonusAmount - data.deductionAmount;
  if (finalAmount < 0) return reply({ error: "Deductions cannot exceed base pay plus bonus" }, 400);
  const db = getPrisma();
  const teacher = await db.user.findFirst({ where: { id: data.teacherId, role: "TEACHER" }, select: { id: true } });
  if (!teacher) return reply({ error: "Teacher not found" }, 404);
  try {
    const salary = await db.$transaction(async tx => {
      const record = await tx.teacherSalaryPayment.create({ data: { ...data, finalAmount, paidAt: null, createdById: actor.id } });
      await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: record.id, action: "CREATE", after: { teacherId: record.teacherId, month: record.month, year: record.year, baseAmount: record.baseAmount, bonusAmount: record.bonusAmount, deductionAmount: record.deductionAmount, finalAmount: record.finalAmount, status: record.status } } });
      return record;
    });
    return reply({ salary }, 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply({ error: "A salary record already exists for this teacher and month" }, 409);
    throw error;
  }
}

export async function PATCH(req: Request) {
  const actor = await requireAdmin();
  if (!actor) return reply({ error: "Forbidden" }, 403);
  const parsed = salarySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !parsed.data.id) return reply({ error: "Valid salary details are required" }, 400);
  const { id, ...data } = parsed.data;
  const finalAmount = data.baseAmount + data.bonusAmount - data.deductionAmount;
  if (finalAmount < 0) return reply({ error: "Deductions cannot exceed base pay plus bonus" }, 400);
  const db = getPrisma();
  let salary;
  try { salary = await db.$transaction(async tx => {
    const before = await tx.teacherSalaryPayment.findUnique({ where: { id }, include: { disbursements: { include: { reversal: true } }, reconciliations: true } });
    if (!before) return null;
    const hasPaymentHistory = before.disbursements.length > 0 || before.reconciliations.length > 0;
    const legacyUnreconciled = (before.status === "PAID" || before.status === "PARTIALLY_PAID") && !hasPaymentHistory;
    if (legacyUnreconciled) throw Object.assign(new Error("Reconcile this historical paid status before editing the salary"), { status: 409 });
    if (hasPaymentHistory && (data.teacherId !== before.teacherId || data.month !== before.month || data.year !== before.year || data.baseAmount !== before.baseAmount || data.bonusAmount !== before.bonusAmount || data.deductionAmount !== before.deductionAmount)) {
      throw Object.assign(new Error("Salary amounts and period are locked after payment history exists"), { status: 409 });
    }
    const teacher = await tx.user.findFirst({ where: { id: data.teacherId, role: "TEACHER" }, select: { id: true } });
    if (!teacher) throw Object.assign(new Error("Teacher not found"), { status: 404 });
    const updated = await tx.teacherSalaryPayment.update({ where: { id }, data: { ...data, finalAmount, ...(hasPaymentHistory ? { status: before.status, paidAt: before.paidAt } : { paidAt: null }) } });
    await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: id, action: "UPDATE", before: { baseAmount: before.baseAmount, bonusAmount: before.bonusAmount, deductionAmount: before.deductionAmount, finalAmount: before.finalAmount, status: before.status }, after: { baseAmount: updated.baseAmount, bonusAmount: updated.bonusAmount, deductionAmount: updated.deductionAmount, finalAmount: updated.finalAmount, status: updated.status } } });
    return updated;
  }); } catch (error) {
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : 500;
    if (status !== 500) return reply({ error: error instanceof Error ? error.message : "Salary could not be updated" }, status);
    console.error("Salary update failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Salary could not be updated" }, 500);
  }
  if (!salary) return reply({ error: "Salary record not found" }, 404);
  return reply({ salary });
}

export async function DELETE(req: Request) {
  const actor = await requireAdmin();
  if (!actor) return reply({ error: "Forbidden" }, 403);
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return reply({ error: "Salary id is required" }, 400);
  const db = getPrisma();
  let removed;
  try { removed = await db.$transaction(async tx => {
    const salary = await tx.teacherSalaryPayment.findUnique({ where: { id }, include: { disbursements: true, reconciliations: true } });
    if (!salary) return false;
    if (salary.disbursements.length || salary.reconciliations.length || salary.status === "PAID" || salary.status === "PARTIALLY_PAID") {
      throw Object.assign(new Error("Salary records with payment or historical status are retained for financial audit"), { status: 409 });
    }
    await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "teacherSalary", entityId: id, action: "DELETE", before: { teacherId: salary.teacherId, month: salary.month, year: salary.year, finalAmount: salary.finalAmount, status: salary.status } } });
    await tx.teacherSalaryPayment.delete({ where: { id } });
    return true;
  }); } catch (error) {
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : 500;
    if (status !== 500) return reply({ error: error instanceof Error ? error.message : "Salary could not be deleted" }, status);
    console.error("Salary deletion failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Salary could not be deleted" }, 500);
  }
  return removed ? reply({ ok: true }) : reply({ error: "Salary record not found" }, 404);
}
