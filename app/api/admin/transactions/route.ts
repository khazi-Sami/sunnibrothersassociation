import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { dateRange, indiaToday } from "@/lib/finance/periods";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const accounts = z.enum(["CASH", "BANK", "OTHER"]);
const entrySchema = z.object({
  requestKey: z.string().uuid(),
  type: z.enum(["INCOME", "EXPENSE"]).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  amount: z.number().int().positive().max(100000000),
  transactionDate: z.string().datetime({ offset: true }),
  description: z.string().trim().min(2).max(500).optional(),
  reference: z.string().trim().max(160).nullable().optional(),
  paymentAccount: accounts.nullable().optional(),
  correctionOfId: z.string().min(1).max(160).optional(),
  correctionReason: z.string().trim().min(3).max(500).optional(),
});

export async function GET(req: Request) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  const params = new URL(req.url).searchParams;
  const to = params.get("to") || indiaToday();
  const from = params.get("from") || `${to.slice(0, 7)}-01`;
  let range;
  try { range = dateRange(from, to); }
  catch (error) { return reply({ error: error instanceof Error ? error.message : "Invalid date range" }, 400); }
  const type = params.get("type");
  const category = params.get("category")?.trim();
  const account = params.get("account");
  const q = (params.get("q") || "").trim().slice(0, 100);
  const limit = Math.max(1, Math.min(100, Number(params.get("limit")) || 25));
  const page = Math.max(1, Math.min(10001, Number(params.get("page")) || 1));
  const skip = Math.min(100000, (page - 1) * limit);
  const sort = params.get("sort") || "date_desc";
  const orderBy = sort === "date_asc" ? [{ transactionDate: "asc" as const }, { id: "asc" as const }]
    : sort === "amount_desc" ? [{ amount: "desc" as const }, { transactionDate: "desc" as const }]
      : sort === "amount_asc" ? [{ amount: "asc" as const }, { transactionDate: "desc" as const }]
        : sort === "category_asc" ? [{ category: "asc" as const }, { transactionDate: "desc" as const }]
          : [{ transactionDate: "desc" as const }, { id: "desc" as const }];
  const where: Prisma.FinanceTransactionWhereInput = {
    transactionDate: { gte: range.start, lt: range.endExclusive },
    ...(type === "INCOME" || type === "EXPENSE" ? { type } : {}),
    ...(category ? { category } : {}),
    ...(account === "CASH" || account === "BANK" || account === "OTHER" ? { paymentAccount: account } : {}),
    ...(account === "UNASSIGNED" ? { paymentAccount: null } : {}),
    ...(q ? { OR: [{ description: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }, { category: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const prisma = getPrisma();
  const [transactions, total] = await Promise.all([
    prisma.financeTransaction.findMany({ where, orderBy, skip, take: limit, include: {
      correctionOf: { select: { id: true, type: true, category: true, amount: true } },
      corrections: { select: { id: true, type: true, amount: true, correctionReason: true, transactionDate: true } },
    } }),
    prisma.financeTransaction.count({ where }),
  ]);
  return reply({ transactions, total, page, limit, hasMore: skip + transactions.length < total, range: { from, to, timeZone: "Asia/Kolkata" } });
}

export async function POST(req: Request) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  const parsed = entrySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Invalid financial entry", details: parsed.error.issues.map(issue => issue.path.join(".")) }, 400);
  const input = parsed.data;
  const isCorrection = Boolean(input.correctionOfId);
  if (!isCorrection && (!input.type || !input.category || !input.description)) return reply({ error: "Type, category, and description are required" }, 400);
  if (isCorrection && !input.correctionReason) return reply({ error: "A reason is required for a correction" }, 400);
  const db = getPrisma();
  const sourceKey = `${isCorrection ? "manual-correction" : "manual"}:${actor.id}:${input.requestKey}`;
  const date = new Date(input.transactionDate);
  try {
    const transaction = await db.$transaction(async tx => {
      if (isCorrection) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ledger-correction:" + input.correctionOfId}, 918273))`;
      const existing = await tx.financeTransaction.findUnique({ where: { sourceKey } });
      if (existing) {
        const same = existing.amount === input.amount && existing.transactionDate.getTime() === date.getTime() &&
          existing.correctionOfId === (input.correctionOfId || null) && (existing.correctionReason || "") === (input.correctionReason || "") &&
          (isCorrection || (existing.type === input.type && existing.category === input.category && existing.description === input.description));
        if (!same) throw Object.assign(new Error("Request key already used"), { status: 409 });
        return existing;
      }
      let record;
      if (input.correctionOfId) {
        const original = await tx.financeTransaction.findUnique({ where: { id: input.correctionOfId } });
        if (!original || original.correctionOfId || !original.paymentAccount) throw Object.assign(new Error("This ledger entry cannot be corrected here"), { status: 409 });
        if (original.sourceKey?.startsWith("fee:") || original.sourceKey?.startsWith("fee-reversal:") || original.sourceKey?.startsWith("salary-payment:") || original.sourceKey?.startsWith("salary-reversal:")) {
          throw Object.assign(new Error("Use the original fee or salary workflow to reverse this entry"), { status: 409 });
        }
        const applied = await tx.financeTransaction.aggregate({ where: { correctionOfId: original.id }, _sum: { amount: true } });
        if (input.amount > original.amount - (applied._sum.amount || 0)) throw Object.assign(new Error("Correction exceeds the uncorrected amount"), { status: 409 });
        record = await tx.financeTransaction.create({ data: {
          type: original.type === "INCOME" ? "EXPENSE" : "INCOME", category: original.category, amount: input.amount,
          transactionDate: date, description: `Correction of ${original.id}: ${input.correctionReason}`,
          reference: input.reference ?? original.reference, paymentAccount: original.paymentAccount,
          relatedTeacherId: original.relatedTeacherId, relatedStudentId: original.relatedStudentId,
          sourceKey, correctionOfId: original.id, correctionReason: input.correctionReason, createdById: actor.id,
        } });
        await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "financeTransaction", entityId: original.id, action: "CORRECT", before: { id: original.id, type: original.type, amount: original.amount }, after: { id: record.id, type: record.type, amount: record.amount }, reason: input.correctionReason } });
      } else {
        record = await tx.financeTransaction.create({ data: {
          type: input.type!, category: input.category!, amount: input.amount, transactionDate: date,
          description: input.description!, reference: input.reference || null, paymentAccount: input.paymentAccount || null,
          sourceKey, createdById: actor.id,
        } });
        await tx.centreAudit.create({ data: { actorId: actor.id, entityType: "financeTransaction", entityId: record.id, action: "CREATE", after: { id: record.id, type: record.type, category: record.category, amount: record.amount, transactionDate: record.transactionDate, paymentAccount: record.paymentAccount } } });
      }
      return record;
    }, { timeout: 15000 });
    return reply({ transaction }, 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const prior = await db.financeTransaction.findUnique({ where: { sourceKey } });
      if (prior && prior.amount === input.amount && prior.transactionDate.getTime() === date.getTime() && prior.correctionOfId === (input.correctionOfId || null)) return reply({ transaction: prior, alreadyCommitted: true });
      return reply({ error: "This request was already applied" }, 409);
    }
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : 500;
    if (status !== 500) return reply({ error: error instanceof Error ? error.message : "Financial entry could not be saved" }, status);
    console.error("Finance transaction failed", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "Financial entry could not be saved" }, 500);
  }
}

export async function PATCH() {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  return reply({ error: "Ledger entries cannot be overwritten. Post a linked correcting entry." }, 409);
}

export async function DELETE() {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return reply({ error: "Unauthorized" }, 401);
  if (actor.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);
  return reply({ error: "Ledger entries cannot be deleted." }, 409);
}
