import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const base = process.env.TEST_BASE_URL || "http://localhost:3001";
const databaseUrl = process.env.DATABASE_URL || "";
assert.ok(databaseUrl, "DATABASE_URL must target an isolated test database");
const database = new URL(databaseUrl);
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) && database.pathname.endsWith("_demo"), "Salary browser tests require the isolated local demo database");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 4 }) });
const browser = await chromium.launch();
const suffix = randomUUID();
const password = `SbaSalary-${randomUUID()}!`;
const adminId = `salary-admin-${suffix}`;
const teacherId = `salary-teacher-${suffix}`;
const adminEmail = `${adminId}@example.test`;
const teacherEmail = `${teacherId}@example.test`;
const legacyMonth = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", month: "2-digit" }).format(new Date())) === 1 ? 12 : Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", month: "2-digit" }).format(new Date())) - 1;
const salaryMonth = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", month: "2-digit" }).format(new Date()));
const salaryYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date()));
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const contexts = [];
let legacySalaryId;

async function login(role, email) {
  const context = await browser.newContext(); contexts.push(context);
  const csrf = await (await context.request.get(`${base}/api/auth/csrf`)).json();
  const response = await context.request.post(`${base}/api/auth/callback/credentials`, { form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: `${base}/admin/finance`, json: "true" } });
  assert.equal(response.status(), 200, `${role} sign-in request`);
  const session = await (await context.request.get(`${base}/api/auth/session`)).json();
  assert.equal(session.user?.role, role, `${role} session role`);
  return context;
}

try {
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.createMany({ data: [
    { id: adminId, email: adminEmail, name: "Fictional Salary Test Admin", role: "ADMIN", password: passwordHash, isActive: true },
    { id: teacherId, email: teacherEmail, name: `Fictional Salary Teacher ${suffix.slice(0, 8)}`, role: "TEACHER", password: passwordHash, isActive: true }
  ] });
  await prisma.teacherProfile.create({ data: { userId: teacherId, fullName: `Fictional Salary Teacher ${suffix.slice(0, 8)}`, status: "ACTIVE" } });
  const legacy = await prisma.teacherSalaryPayment.create({ data: { teacherId, month: legacyMonth, year: salaryYear, baseAmount: 500, bonusAmount: 0, deductionAmount: 0, finalAmount: 500, status: "PAID", paidAt: new Date(), createdById: adminId } });
  legacySalaryId = legacy.id;

  const unauthenticated = await browser.newContext(); contexts.push(unauthenticated);
  assert.equal((await unauthenticated.request.get(`${base}/api/admin/salaries`)).status(), 403);
  const teacher = await login("TEACHER", teacherEmail);
  assert.equal((await teacher.request.get(`${base}/api/admin/salaries`)).status(), 403);
  assert.equal((await teacher.request.get(`${base}/api/admin/finance`)).status(), 403);

  const admin = await login("ADMIN", adminEmail);
  const page = await admin.newPage(); await page.goto(`${base}/admin/finance`);
  await page.getByRole("heading", { name: "Financial operations" }).waitFor();
  await page.getByRole("main").getByText("Outstanding fees", { exact: true }).waitFor();
  assert.equal((await admin.request.get(`${base}/api/admin/finance?from=${today.slice(0, 7)}-01&to=${today}`)).status(), 200);

  await page.getByRole("button", { name: "Salaries", exact: true }).click();
  await page.getByRole("heading", { name: "Add salary obligation" }).waitFor();
  await page.locator("form").filter({ has: page.getByRole("heading", { name: "Add salary obligation" }) }).locator("select").first().selectOption(teacherId);
  await page.getByLabel("month", { exact: true }).fill(String(salaryMonth));
  await page.getByLabel("year", { exact: true }).fill(String(salaryYear));
  await page.getByLabel("baseAmount", { exact: true }).fill("1000");
  await page.getByLabel("bonusAmount", { exact: true }).fill("200");
  await page.getByLabel("deductionAmount", { exact: true }).fill("100");
  const [created] = await Promise.all([page.waitForResponse(response => response.url().endsWith("/api/admin/salaries") && response.request().method() === "POST"), page.getByRole("button", { name: "Save salary obligation" }).click()]);
  assert.equal(created.status(), 201, await created.text());
  const createdData = await created.json();
  const salaryId = createdData.salary.id;
  const salaryCard = page.locator("article.sba-panel").filter({ hasText: `${salaryMonth}/${salaryYear}` }).filter({ hasText: `Fictional Salary Teacher ${suffix.slice(0, 8)}` });
  await salaryCard.waitFor();
  await salaryCard.getByRole("button", { name: "Record payment" }).click();
  await page.getByLabel("Salary payment amount").fill("400");
  await page.getByLabel("Salary payment date").fill(today);
  await page.getByLabel("Salary payment account").selectOption("CASH");
  await page.getByLabel("Salary payment reference").fill(`Salary browser test ${suffix.slice(0, 8)}`);
  const [firstPaymentResponse] = await Promise.all([page.waitForResponse(response => response.url().endsWith(`/api/admin/salaries/${salaryId}/payments`) && response.request().method() === "POST"), page.getByRole("button", { name: "Record payment", exact: true }).last().click()]);
  assert.equal(firstPaymentResponse.status(), 201, await firstPaymentResponse.text());
  const firstPaymentBody = JSON.parse(firstPaymentResponse.request().postData());
  const retry = await admin.request.post(`${base}/api/admin/salaries/${salaryId}/payments`, { data: firstPaymentBody });
  assert.equal(retry.status(), 200); assert.equal((await retry.json()).alreadyCommitted, true);
  await salaryCard.getByText(/PARTIALLY_PAID · Paid: ₹400 · Balance: ₹700/).waitFor();

  const concurrent = await Promise.all([401, 402].map(amount => admin.request.post(`${base}/api/admin/salaries/${salaryId}/payments`, { data: { requestKey: randomUUID(), amount, paidOn: today, account: "BANK", reference: `Concurrent ${amount}` } })));
  assert.deepEqual(concurrent.map(response => response.status()).sort(), [201, 409]);
  await page.reload(); await page.getByRole("button", { name: "Salaries", exact: true }).click();
  const cardAfterConcurrent = page.locator("article.sba-panel").filter({ hasText: `${salaryMonth}/${salaryYear}` }).filter({ hasText: `Fictional Salary Teacher ${suffix.slice(0, 8)}` });
  await cardAfterConcurrent.getByText(/PARTIALLY_PAID · Paid: ₹801 · Balance: ₹299/).waitFor();

  const paymentHistoryRow = cardAfterConcurrent.locator("p").filter({ hasText: `Salary browser test ${suffix.slice(0, 8)}` });
  await paymentHistoryRow.getByRole("button", { name: "Reverse payment" }).click();
  await page.getByLabel("Salary reversal reason").fill("Fictional test reversal");
  await page.getByLabel("Salary reversal date").fill(today);
  const [reversed] = await Promise.all([page.waitForResponse(response => response.url().includes("/reverse") && response.request().method() === "POST"), page.getByRole("button", { name: "Confirm reversal" }).click()]);
  assert.equal(reversed.status(), 201, await reversed.text());
  await cardAfterConcurrent.getByText(/PARTIALLY_PAID · Paid: ₹401 · Balance: ₹699/).waitFor();

  const [statement] = await Promise.all([page.waitForEvent("download"), cardAfterConcurrent.getByRole("button", { name: "Download statement" }).click()]);
  assert.match(statement.suggestedFilename(), /\.csv$/);
  const statementPath = await statement.path();
  const statementBytes = await import("node:fs/promises").then(fs => fs.readFile(statementPath));
  const statementText = statementBytes.toString("utf8");
  assert.match(statementText, /Salary browser test/); assert.match(statementText, /Fictional test reversal/);

  const ledgerBeforeReconcile = await prisma.financeTransaction.count({ where: { relatedTeacherId: teacherId } });
  const legacyCard = page.locator("article.sba-panel").filter({ hasText: `${legacyMonth}/${salaryYear}` }).filter({ hasText: `Fictional Salary Teacher ${suffix.slice(0, 8)}` });
  await legacyCard.getByRole("button", { name: "Reconcile legacy record" }).click();
  await page.getByLabel("Reconciled amount").fill("500");
  await page.getByLabel("Reconciliation note").fill("Reviewed against the fictional historic payroll register.");
  const [reconcileResponse] = await Promise.all([page.waitForResponse(response => response.url().endsWith(`/api/admin/salaries/${legacySalaryId}/reconcile`) && response.request().method() === "POST"), page.getByRole("button", { name: "Record reconciliation" }).click()]);
  assert.equal(reconcileResponse.status(), 201, await reconcileResponse.text());
  assert.equal(await prisma.financeTransaction.count({ where: { relatedTeacherId: teacherId } }), ledgerBeforeReconcile, "historical reconciliation must not create a duplicate ledger transaction");
  assert.equal(await prisma.teacherSalaryReconciliation.count({ where: { salaryId: legacySalaryId } }), 1);

  console.log(JSON.stringify({ financeSalaryBrowser: "PASS", authorization: { unauthenticated: 403, teacher: 403 }, salary: ["created", "partial payment", "idempotent retry", "concurrent overpayment denied", "reversal", "statement download", "legacy reconciliation without ledger duplication"], ledgerEntriesForTestTeacher: await prisma.financeTransaction.count({ where: { relatedTeacherId: teacherId } }) }));
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
  if (legacySalaryId) {
    await prisma.centreAudit.deleteMany({ where: { actorId: adminId, entityType: "teacherSalary", entityId: { in: [legacySalaryId] } } });
    await prisma.teacherSalaryReversal.deleteMany({ where: { disbursement: { salary: { teacherId } } } });
    await prisma.teacherSalaryReconciliation.deleteMany({ where: { salaryId: legacySalaryId } });
  }
  await prisma.centreAudit.deleteMany({ where: { actorId: adminId, entityType: "teacherSalary" } });
  await prisma.teacherSalaryReversal.deleteMany({ where: { disbursement: { salary: { teacherId } } } });
  await prisma.teacherSalaryReconciliation.deleteMany({ where: { salary: { teacherId } } });
  await prisma.teacherSalaryDisbursement.deleteMany({ where: { salary: { teacherId } } });
  await prisma.financeTransaction.deleteMany({ where: { relatedTeacherId: teacherId, sourceKey: { startsWith: "salary-" } } });
  await prisma.teacherSalaryPayment.deleteMany({ where: { teacherId } });
  await prisma.teacherProfile.deleteMany({ where: { userId: teacherId } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, teacherId] } } });
  await prisma.$disconnect();
}
