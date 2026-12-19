import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { feeSummary, salaryBalances, verifiedBalances } from "@/lib/finance/data";
import { dateRange, indiaToday } from "@/lib/finance/periods";

const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: Request) {
  const user = await getCurrentDatabaseUser();
  if (!user) return reply({ error: "Unauthorized" }, 401);
  if (user.role !== "ADMIN") return reply({ error: "Forbidden" }, 403);

  const params = new URL(req.url).searchParams;
  const to = params.get("to") || indiaToday();
  const from = params.get("from") || `${to.slice(0, 7)}-01`;
  let range;
  try { range = dateRange(from, to); }
  catch (error) { return reply({ error: error instanceof Error ? error.message : "Invalid date range" }, 400); }

  const prisma = getPrisma();
  const [ledger, fee, salaries, balances, assistance, unassigned] = await Promise.all([
    prisma.financeTransaction.groupBy({
      by: ["type", "category"],
      where: { transactionDate: { gte: range.start, lt: range.endExclusive } },
      _sum: { amount: true }, _count: { _all: true },
      orderBy: [{ type: "asc" }, { category: "asc" }],
    }),
    feeSummary(prisma, to, from, to),
    salaryBalances(prisma),
    verifiedBalances(prisma, to),
    prisma.financialAssistanceRequest.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } }),
    prisma.financeTransaction.count({ where: { transactionDate: { gte: range.start, lt: range.endExclusive }, paymentAccount: null } }),
  ]);
  const categories = ledger.map(row => ({ type: row.type, category: row.category, amount: row._sum.amount || 0, transactions: row._count._all }));
  const income = categories.filter(row => row.type === "INCOME").reduce((sum, row) => sum + row.amount, 0);
  const expenses = categories.filter(row => row.type === "EXPENSE").reduce((sum, row) => sum + row.amount, 0);
  const donations = categories.filter(row => row.type === "INCOME" && /donat|zakat|sadaqah/i.test(row.category)).reduce((sum, row) => sum + row.amount, 0);
  const transactionCount = categories.reduce((sum, row) => sum + row.transactions, 0);
  return reply({
    range: { from, to, timeZone: "Asia/Kolkata" },
    income, expenses, net: income - expenses, donations, transactionCount, categories,
    fees: fee,
    salaries,
    funds: balances,
    unassignedAccountTransactions: unassigned,
    pendingAssistance: assistance,
    preparedAt: new Date().toISOString(),
  });
}
