import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";

const base = process.env.TEST_BASE_URL || "http://localhost:3001";
const baseUrl = new URL(base);
const databaseUrl = process.env.DATABASE_URL || "";
assert.ok(databaseUrl, "DATABASE_URL must target an isolated test database");
const database = new URL(databaseUrl);
const localIsolated = ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) && database.pathname.endsWith("_demo");
const previewIsolated = process.env.SBA_EXPORT_BROWSER_PREVIEW === "1" && baseUrl.hostname === "sunnibrothersassociation-git-fe-19700c-khazisami-3435s-projects.vercel.app" && ["ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech", "ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech"].includes(database.hostname) && database.pathname === "/neondb";
assert.ok(localIsolated || previewIsolated, "Admin export browser tests require the isolated local demo DB or explicitly authorized Preview DB");
if (!localIsolated) assert.notEqual(process.env.VERCEL_ENV, "production", "Remote export browser tests must not target Production");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 4 }) });
const browser = await chromium.launch();
const suffix = randomUUID();
const password = `SbaExport-${randomUUID()}!`;
const adminId = `export-admin-${suffix}`;
const teacherId = `export-teacher-${suffix}`;
const studentId = `export-student-${suffix}`;
const adminEmail = `${adminId}@example.test`;
const teacherEmail = `${teacherId}@example.test`;
const studentEmail = `${studentId}@example.test`;
const contexts = [];

async function login(role, email) {
  const context = await browser.newContext();
  contexts.push(context);
  const csrf = await (await context.request.get(`${base}/api/auth/csrf`)).json();
  const response = await context.request.post(`${base}/api/auth/callback/credentials`, {
    form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: `${base}/admin/exports`, json: "true" }
  });
  assert.equal(response.status(), 200, `${role} sign-in request`);
  const session = await (await context.request.get(`${base}/api/auth/session`)).json();
  assert.equal(session.user?.role, role, `${role} session role`);
  return context;
}

try {
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.createMany({ data: [
    { id: adminId, email: adminEmail, name: "Fictional Export Admin", role: "ADMIN", password: passwordHash, isActive: true },
    { id: teacherId, email: teacherEmail, name: "Fictional Export Teacher", role: "TEACHER", password: passwordHash, isActive: true },
    { id: studentId, email: studentEmail, name: "=HYPERLINK(\"https://formula-injection.invalid\")", role: "STUDENT", password: passwordHash, isActive: true, studentStatus: "ACTIVE", studentNumber: `SBA-${suffix.slice(0, 8)}` }
  ] });

  const unauthenticated = await browser.newContext(); contexts.push(unauthenticated);
  assert.equal((await unauthenticated.request.get(`${base}/api/admin/exports?dataset=students`)).status(), 401);
  const teacher = await login("TEACHER", teacherEmail);
  const student = await login("STUDENT", studentEmail);
  assert.equal((await teacher.request.get(`${base}/api/admin/exports?dataset=students`)).status(), 403);
  assert.equal((await student.request.get(`${base}/api/admin/exports?dataset=students`)).status(), 403);

  const admin = await login("ADMIN", adminEmail);
  const page = await admin.newPage();
  await page.goto(`${base}/admin/exports`);
  await page.getByRole("heading", { name: "Exports", exact: true }).waitFor();
  await page.getByRole("checkbox", { name: "Student profiles and guardian details", exact: true }).check();
  const previewResponse = await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/admin/exports?") && response.request().method() === "GET"),
    page.getByRole("button", { name: "Preview records" }).click()
  ]).then(([response]) => response);
  assert.equal(previewResponse.status(), 200, await previewResponse.text());
  await page.getByRole("heading", { name: "Export preview" }).waitFor();
  await page.locator("section[aria-live='polite'] table tbody tr").first().waitFor();

  for (const [label, extension, expectedEntry] of [["Multi-sheet .xlsx", ".xlsx", "xl/workbook.xml"], ["ZIP of CSV files", ".zip", "students.csv"]]) {
    await page.getByRole("radio", { name: label, exact: true }).check();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download export" }).click()]);
    assert.ok(download.suggestedFilename().endsWith(extension));
    const archive = unzipSync(new Uint8Array(await readFile(await download.path())));
    assert.ok(archive[expectedEntry], `Expected ${expectedEntry} in download`);
    if (extension === ".xlsx") {
      const workbook = strFromU8(archive[expectedEntry]);
      assert.match(workbook, /Students/);
      const worksheet = strFromU8(archive["xl/worksheets/sheet2.xml"]);
      assert.match(worksheet, /SBA-/);
      assert.match(worksheet, /'=HYPERLINK/);
    } else {
      const csv = strFromU8(archive[expectedEntry]);
      assert.match(csv, /studentId,stableStudentId,name,email/);
      assert.match(csv, /'=HYPERLINK/);
    }
  }
  const auditCount = await prisma.centreAudit.count({ where: { actorId: adminId, entityType: "adminExport", action: "GENERATED" } });
  assert.equal(auditCount, 2, "each authenticated export is audited");
  console.log(JSON.stringify({ adminExportBrowser: "PASS", authorization: { unauthenticated: 401, teacher: 403, student: 403, admin: 200 }, formats: ["xlsx", "csv zip"], formulaEscaping: "PASS", auditEvents: auditCount }));
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
  await prisma.centreAudit.deleteMany({ where: { actorId: adminId, entityType: "adminExport" } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, teacherId, studentId] } } });
  await prisma.$disconnect();
}
