import { Prisma, type PrismaClient } from "@prisma/client";
import { indiaBounds, isoDay } from "@/lib/centre/dates";

type FinanceDb = PrismaClient | Prisma.TransactionClient;
type FeeFilter = { yearId?: string; gradeId?: string; installmentId?: string };

const feeFilterSql = (filter: FeeFilter) => Prisma.sql`
  ${filter.yearId ? Prisma.sql`AND e."yearId" = ${filter.yearId}` : Prisma.empty}
  ${filter.gradeId ? Prisma.sql`AND e."gradeId" = ${filter.gradeId}` : Prisma.empty}
  ${filter.installmentId ? Prisma.sql`AND i.id = ${filter.installmentId}` : Prisma.empty}
`;

export function feeBalancesCte(asOf: Date, from: Date, to: Date, filter: FeeFilter = {}) {
  return Prisma.sql`
    WITH concession AS (
      SELECT DISTINCT ON (c."assignmentId") c."assignmentId", c.amount
      FROM "CentreConcession" c
      WHERE c."effectiveOn" <= ${asOf}::date
      ORDER BY c."assignmentId", c."effectiveOn" DESC, c.revision DESC
    ), paid AS (
      SELECT p."assignmentId",
        COALESCE(SUM(p.amount) FILTER (WHERE p."paidOn" <= ${asOf}::date AND (r.id IS NULL OR r."reversedOn" > ${asOf}::date)), 0)::bigint AS received,
        COALESCE(SUM(p.amount) FILTER (WHERE p."paidOn" BETWEEN ${from}::date AND ${to}::date), 0)::bigint AS gross,
        COALESCE(SUM(p.amount) FILTER (WHERE r."reversedOn" BETWEEN ${from}::date AND ${to}::date), 0)::bigint AS reversed
      FROM "CentrePayment" p
      LEFT JOIN "CentrePaymentReversal" r ON r."paymentId" = p.id
      GROUP BY p."assignmentId"
    ), balances AS (
      SELECT a.id, e."studentId", e."yearId", e."gradeId", i.id AS "installmentId", i.label AS "installmentLabel", i."dueOn",
        g.name AS "gradeName", y.name AS "yearName", u.name AS "studentName", u."studentNumber",
        a.amount, COALESCE(c.amount, 0)::int AS concession, COALESCE(p.received, 0)::bigint AS received,
        COALESCE(p.gross, 0)::bigint AS gross, COALESCE(p.reversed, 0)::bigint AS reversed,
        GREATEST(a.amount - COALESCE(c.amount, 0) - COALESCE(p.received, 0), 0)::bigint AS outstanding,
        CASE WHEN i."dueOn" < ${asOf}::date THEN GREATEST(a.amount - COALESCE(c.amount, 0) - COALESCE(p.received, 0), 0) ELSE 0 END::bigint AS overdue
      FROM "CentreFeeAssignment" a
      JOIN "CentreEnrollment" e ON e.id = a."enrollmentId"
      JOIN "CentreInstallment" i ON i.id = a."installmentId"
      JOIN "CentreFeePlan" fp ON fp.id = i."planId"
      JOIN "CentreGrade" g ON g.id = e."gradeId"
      JOIN "CentreAcademicYear" y ON y.id = e."yearId"
      JOIN "User" u ON u.id = e."studentId"
      LEFT JOIN concession c ON c."assignmentId" = a.id
      LEFT JOIN paid p ON p."assignmentId" = a.id
      WHERE true ${feeFilterSql(filter)}
    )
  `;
}

export async function feeSummary(db: FinanceDb, asOfDay: string, fromDay: string, toDay: string, filter: FeeFilter = {}) {
  const asOf = new Date(asOfDay + "T00:00:00.000Z");
  const from = new Date(fromDay + "T00:00:00.000Z");
  const to = new Date(toDay + "T00:00:00.000Z");
  const cte = feeBalancesCte(asOf, from, to, filter);
  const [overall, byGrade, byInstallment] = await Promise.all([
    db.$queryRaw<Array<{ outstanding: bigint; overdue: bigint; owingStudents: bigint; overdueStudents: bigint; gross: bigint; reversed: bigint }>>(Prisma.sql`
      ${cte}
      SELECT COALESCE(SUM(outstanding), 0)::bigint AS outstanding,
        COALESCE(SUM(overdue), 0)::bigint AS overdue,
        COUNT(DISTINCT "studentId") FILTER (WHERE outstanding > 0)::bigint AS "owingStudents",
        COUNT(DISTINCT "studentId") FILTER (WHERE overdue > 0)::bigint AS "overdueStudents",
        COALESCE(SUM(gross), 0)::bigint AS gross,
        COALESCE(SUM(reversed), 0)::bigint AS reversed
      FROM balances
    `),
    db.$queryRaw<Array<{ id: string; name: string; billed: bigint; concession: bigint; received: bigint; outstanding: bigint; overdue: bigint }>>(Prisma.sql`
      ${cte}
      SELECT "gradeId" AS id, "gradeName" AS name, COALESCE(SUM(amount),0)::bigint AS billed,
        COALESCE(SUM(concession),0)::bigint AS concession, COALESCE(SUM(received),0)::bigint AS received,
        COALESCE(SUM(outstanding),0)::bigint AS outstanding, COALESCE(SUM(overdue),0)::bigint AS overdue
      FROM balances GROUP BY "gradeId", "gradeName" ORDER BY "gradeName"
    `),
    db.$queryRaw<Array<{ id: string; label: string; dueOn: Date; billed: bigint; concession: bigint; received: bigint; outstanding: bigint; overdue: bigint }>>(Prisma.sql`
      ${cte}
      SELECT "installmentId" AS id, "installmentLabel" AS label, "dueOn",
        COALESCE(SUM(amount),0)::bigint AS billed, COALESCE(SUM(concession),0)::bigint AS concession,
        COALESCE(SUM(received),0)::bigint AS received, COALESCE(SUM(outstanding),0)::bigint AS outstanding,
        COALESCE(SUM(overdue),0)::bigint AS overdue
      FROM balances GROUP BY "installmentId", "installmentLabel", "dueOn" ORDER BY "dueOn", "installmentLabel"
    `),
  ]);
  const totals = overall[0];
  return {
    outstanding: Number(totals?.outstanding || 0), overdue: Number(totals?.overdue || 0),
    owingStudents: Number(totals?.owingStudents || 0), overdueStudents: Number(totals?.overdueStudents || 0),
    receivedInRange: Number(totals?.gross || 0), reversedInRange: Number(totals?.reversed || 0),
    netCollectedInRange: Number((totals?.gross || BigInt(0)) - (totals?.reversed || BigInt(0))),
    byGrade: byGrade.map(row => ({ ...row, billed: Number(row.billed), concession: Number(row.concession), received: Number(row.received), outstanding: Number(row.outstanding), overdue: Number(row.overdue) })),
    byInstallment: byInstallment.map(row => ({ ...row, dueOn: isoDay(row.dueOn), billed: Number(row.billed), concession: Number(row.concession), received: Number(row.received), outstanding: Number(row.outstanding), overdue: Number(row.overdue) })),
  };
}

export async function verifiedBalances(db: FinanceDb, asOfDay: string) {
  const end = indiaBounds(asOfDay).end;
  const openings = await db.centreOpeningBalance.findMany({ where: { effectiveOn: { lte: new Date(asOfDay + "T00:00:00.000Z") } }, orderBy: { effectiveOn: "desc" } });
  const latest = new Map<string, (typeof openings)[number]>();
  for (const opening of openings) if (!latest.has(opening.account)) latest.set(opening.account, opening);
  const accounts: Record<string, number | null> = { CASH: null, BANK: null, OTHER: null };
  let totalOpening: number | null = null;
  await Promise.all([...latest.entries()].map(async ([account, opening]) => {
    const openingDay = isoDay(opening.effectiveOn);
    const grouped = await db.financeTransaction.groupBy({
      by: ["type", "paymentAccount"],
      where: { transactionDate: { gte: indiaBounds(openingDay).start, lt: end } },
      _sum: { amount: true },
    });
    const hasUnknownAccount = grouped.some(row => row.paymentAccount === null && (row._sum.amount || 0) !== 0);
    if (account === "TOTAL" && hasUnknownAccount) { accounts.TOTAL = null; return; }
    if (account !== "TOTAL" && hasUnknownAccount) { accounts[account] = null; return; }
    const balance = opening.amount + grouped.filter(row => account === "TOTAL" || row.paymentAccount === account).reduce((sum, row) => sum + (row.type === "INCOME" ? 1 : -1) * (row._sum.amount || 0), 0);
    if (account === "TOTAL") totalOpening = opening.amount;
    else if (account in accounts) accounts[account] = balance;
    if (account === "TOTAL") accounts.TOTAL = balance;
  }));
  if (accounts.TOTAL === undefined) accounts.TOTAL = null;
  if (accounts.TOTAL === null && accounts.CASH !== null && accounts.BANK !== null && accounts.OTHER !== null) accounts.TOTAL = accounts.CASH! + accounts.BANK! + accounts.OTHER!;
  return { opening: totalOpening, available: accounts.TOTAL ?? null, accounts, asOf: asOfDay };
}

export async function salaryBalances(db: FinanceDb) {
  const rows = await db.$queryRaw<Array<{ outstanding: bigint; legacyCount: bigint; legacyAmount: bigint; payrollCount: bigint }>>(Prisma.sql`
    WITH reconciled AS (
      SELECT "salaryId", SUM(amount)::bigint AS amount
      FROM "TeacherSalaryReconciliation" GROUP BY "salaryId"
    ), disbursed AS (
      SELECT d."salaryId", SUM(d.amount) FILTER (WHERE r.id IS NULL)::bigint AS amount
      FROM "TeacherSalaryDisbursement" d
      LEFT JOIN "TeacherSalaryReversal" r ON r."disbursementId" = d.id
      GROUP BY d."salaryId"
    )
    SELECT
      COALESCE(SUM(GREATEST(s."finalAmount" - COALESCE(rc.amount,0) - COALESCE(ds.amount,0),0)) FILTER (
        WHERE NOT (s.status IN ('PAID','PARTIALLY_PAID') AND COALESCE(ds.amount,0) = 0 AND COALESCE(rc.amount,0) < s."finalAmount")
      ),0)::bigint AS outstanding,
      COUNT(*) FILTER (WHERE s.status IN ('PAID','PARTIALLY_PAID') AND COALESCE(ds.amount,0) = 0 AND COALESCE(rc.amount,0) < s."finalAmount")::bigint AS "legacyCount",
      COALESCE(SUM(GREATEST(s."finalAmount" - COALESCE(rc.amount,0),0)) FILTER (WHERE s.status IN ('PAID','PARTIALLY_PAID') AND COALESCE(ds.amount,0) = 0 AND COALESCE(rc.amount,0) < s."finalAmount"),0)::bigint AS "legacyAmount",
      COUNT(*)::bigint AS "payrollCount"
    FROM "TeacherSalaryPayment" s
    LEFT JOIN reconciled rc ON rc."salaryId" = s.id
    LEFT JOIN disbursed ds ON ds."salaryId" = s.id
  `);
  const row = rows[0];
  return { outstanding: Number(row?.outstanding || 0), legacyNeedsReconciliation: Number(row?.legacyCount || 0), legacyAmount: Number(row?.legacyAmount || 0), payrollCount: Number(row?.payrollCount || 0) };
}
