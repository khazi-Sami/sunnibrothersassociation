import assert from "node:assert/strict";
import { chromium } from "playwright";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { sheetsBlob } from "../lib/centre/export.ts";
import { IMPORT_CATALOG } from "../lib/admin/importCatalog.ts";

const base = process.env.TEST_BASE_URL || "http://localhost:3001";
const dbUrl = new URL(process.env.DATABASE_URL || "");
if (!new URL(base).hostname.match(/^(localhost|127\.0\.0\.1)$/) || !["localhost", "127.0.0.1"].includes(dbUrl.hostname) || !dbUrl.pathname.endsWith("_demo")) {
  throw new Error("Admin import browser tests require the local isolated *_demo database. Preview runs require the explicit preview test mode.");
}
const password = process.env.DEMO_PASSWORD;
assert.ok(password, "DEMO_PASSWORD is required for the isolated test fixture");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const browser = await chromium.launch();
const contexts = [];
const stamp = `Import${Date.now()}`;
const files = [];
const createdUsers = [];
const testAuditEntityIds = [];
const sourceYearName = `Bulk Import Test Source ${stamp}`;
const targetYearName = `Bulk Import Test Target ${stamp}`;
let testGradeId = null;
let sourceYearId = null;
let targetYearId = null;
let testEnrollmentIds = [];
let testPlanIds = [];
let importedCourseIds = [];
let teacherAssignmentId = null;
let screenshotPage = null;
const rolloverBatchIds = [];

async function login(role) {
  const email = `${role.toLowerCase()}1@example.test`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  contexts.push(context);
  const csrf = await (await context.request.get(`${base}/api/auth/csrf`)).json();
  const result = await context.request.post(`${base}/api/auth/callback/credentials`, { form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: `${base}/admin/imports`, json: "true" } });
  assert.equal(result.status(), 200, `${role} login`);
  const session = await (await context.request.get(`${base}/api/auth/session`)).json();
  assert.equal(session.user?.role, role);
  return context;
}

async function makeFile(type, objects, filename) {
  files.push(filename);
  const headers = IMPORT_CATALOG[type].headers;
  const rows = objects.map(object => headers.map(header => object[header] ?? ""));
  const blob = await sheetsBlob([{ name: IMPORT_CATALOG[type].worksheet, rows: [headers, ...rows] }]);
  return Buffer.from(await blob.arrayBuffer());
}

async function requestImport(context, mode, type, filename, buffer, batchId) {
  const multipart = { mode, type, file: { name: filename, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer } };
  if (batchId) multipart.batchId = batchId;
  return context.request.post(`${base}/api/admin/imports`, { multipart });
}

const studentRow = (index, email, number = `LOAD-${stamp}-${String(index).padStart(3, "0")}`) => ({
  "Student Number": number, "Full Name": `Fictional Import Student ${String(index).padStart(3, "0")}`, Email: email,
  Phone: "", "School / College": "", "Grade / Class": "", City: "", "Guardian Name": "Fictional Guardian",
  "Guardian Phone": "", "Guardian Relationship": "Parent", Address: "", State: "", Country: "India", "Postal Code": "",
  "Date of Birth": "", "Preferred Language": "English",
});

try {
  const admin = await login("ADMIN");
  const teacher = await login("TEACHER");
  const student = await login("STUDENT");
  const page = await admin.newPage(); screenshotPage = page;
  await page.goto(`${base}/admin/imports`);
  await page.getByRole("heading", { name: "Imports & bulk operations" }).waitFor();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, `imports workspace horizontal overflow at ${width}px`);
    if (process.env.CENTRE_SCREENSHOTS === "1" && width === 1440) {
      const { mkdir } = await import("node:fs/promises"); await mkdir("docs/screenshots", { recursive: true });
      await page.screenshot({ path: "docs/screenshots/admin-imports-desktop.png", fullPage: true });
    }
    if (process.env.CENTRE_SCREENSHOTS === "1" && width === 390) {
      const { mkdir } = await import("node:fs/promises"); await mkdir("docs/screenshots", { recursive: true });
      await page.screenshot({ path: "docs/screenshots/admin-imports-mobile.png", fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const unauthorizedTeacher = await teacher.request.get(`${base}/api/admin/imports`);
  const unauthorizedStudent = await student.request.get(`${base}/api/admin/imports`);
  assert.equal(unauthorizedTeacher.status(), 403);
  assert.equal(unauthorizedStudent.status(), 403);
  const template = await admin.request.get(`${base}/api/admin/imports/template?type=STUDENT_DETAILS`);
  assert.equal(template.status(), 200);
  assert.match(template.headers()["content-type"], /spreadsheetml/);

  const demoYear = await prisma.centreAcademicYear.findFirst({ where: { name: { startsWith: "SunniBrothers Centre Demo " } }, orderBy: { startsOn: "desc" }, select: { id: true } });
  assert.ok(demoYear, "49-student centre scenario should be seeded");
  const scenarioBefore = await prisma.centreEnrollment.count({ where: { yearId: demoYear.id } });
  assert.equal(scenarioBefore, 49, "fixture begins with the existing 49-student scenario");
  const paymentsBefore = await prisma.centrePayment.count();
  const ledgerBefore = await prisma.financeTransaction.count();

  const bulkFilename = `fictional-students-100-${stamp}.xlsx`;
  const bulkRows = Array.from({ length: 100 }, (_, index) => studentRow(index + 1, `bulk-${stamp.toLowerCase()}-${index + 1}@example.test`));
  const bulk = await makeFile("STUDENT_DETAILS", bulkRows, bulkFilename);
  const previewStarted = performance.now();
  const previewResponse = await requestImport(admin, "preview", "STUDENT_DETAILS", bulkFilename, bulk);
  const preview = await previewResponse.json();
  assert.equal(previewResponse.status(), 200, JSON.stringify(preview));
  assert.equal(preview.totalRows, 100); assert.equal(preview.validRows, 100); assert.equal(preview.errorRows, 0);
  const previewMs = Math.round(performance.now() - previewStarted);
  const commitStarted = performance.now();
  const concurrentCommits = await Promise.all([0, 1].map(() => requestImport(admin, "commit", "STUDENT_DETAILS", bulkFilename, bulk, preview.batchId)));
  const concurrentBodies = await Promise.all(concurrentCommits.map(response => response.json()));
  assert.ok(concurrentCommits.every(response => response.status() === 200), JSON.stringify(concurrentBodies));
  assert.ok(concurrentBodies.every(body => body.importedRows === 100), "both requests return the committed batch result");
  assert.equal(concurrentBodies.filter(body => body.alreadyCommitted !== true).length, 1, "concurrent retries apply the batch once");
  assert.equal(concurrentBodies.filter(body => body.alreadyCommitted === true).length, 1, "the retry sees committed state");
  const commitMs = Math.round(performance.now() - commitStarted);
  const bulkEmails = bulkRows.map(row => row.Email);
  const importedUsers = await prisma.user.findMany({ where: { email: { in: bulkEmails } }, orderBy: { studentNumber: "asc" }, select: { id: true, email: true, name: true, studentNumber: true, role: true, studentStatus: true, isActive: true, studentProfile: true } });
  createdUsers.push(...importedUsers.map(user => user.id));
  assert.equal(importedUsers.length, 100);
  assert.ok(importedUsers.every(user => user.role === "STUDENT" && user.studentStatus === "PENDING_APPROVAL" && user.isActive));
  assert.equal(importedUsers.find(user => user.email === bulkRows[0].Email)?.studentProfile?.guardianName, "Fictional Guardian");
  assert.equal(await prisma.centreEnrollment.count({ where: { yearId: demoYear.id } }), 49, "student imports do not alter the seeded centre records");

  const duplicateUpload = await requestImport(admin, "preview", "STUDENT_DETAILS", bulkFilename, bulk);
  assert.equal(duplicateUpload.status(), 409, "a previously committed identical file cannot be previewed and repeated");
  const invalidFilename = `fictional-partial-${stamp}.xlsx`;
  const partialBuffer = await makeFile("STUDENT_DETAILS", [studentRow(201, `partial-${stamp.toLowerCase()}@example.test`), studentRow(202, "invalid-email")], invalidFilename);
  const partialPreview = await (await requestImport(admin, "preview", "STUDENT_DETAILS", invalidFilename, partialBuffer)).json();
  assert.equal(partialPreview.validRows, 1); assert.equal(partialPreview.errorRows, 1);
  const csv = await admin.request.get(`${base}/api/admin/imports/${partialPreview.batchId}/errors`);
  assert.equal(csv.status(), 200); assert.match(await csv.text(), /^Row,Field,Error\n"3","Email",/);
  const partialCommit = await requestImport(admin, "commit", "STUDENT_DETAILS", invalidFilename, partialBuffer, partialPreview.batchId);
  assert.equal(partialCommit.status(), 200);
  const partialResult = await partialCommit.json(); assert.equal(partialResult.status, "COMMITTED_WITH_ERRORS"); assert.equal(partialResult.importedRows, 1); assert.equal(partialResult.skippedRows, 1);
  const partialRetry = await (await requestImport(admin, "commit", "STUDENT_DETAILS", invalidFilename, partialBuffer, partialPreview.batchId)).json();
  assert.equal(partialRetry.alreadyCommitted, true); assert.equal(partialRetry.importedRows, 1); assert.equal(partialRetry.skippedRows, 1);
  const partialUser = await prisma.user.findUniqueOrThrow({ where: { email: `partial-${stamp.toLowerCase()}@example.test` }, select: { id: true, studentStatus: true } });
  createdUsers.push(partialUser.id); assert.equal(partialUser.studentStatus, "PENDING_APPROVAL");
  assert.equal(await prisma.user.count({ where: { email: `partial-${stamp.toLowerCase()}@example.test` } }), 1, "retrying a partially valid batch does not duplicate its valid rows");
  assert.equal(await admin.request.get(`${base}/api/admin/imports/${partialPreview.batchId}/errors`).then(response => response.status()), 200, "row errors remain downloadable after partial commit");

  const changedFilename = `fictional-changed-after-preview-${stamp}.xlsx`;
  const changedEmail = `changed-${stamp.toLowerCase()}@example.test`;
  const changedBuffer = await makeFile("STUDENT_DETAILS", [studentRow(204, changedEmail)], changedFilename);
  const changedPreview = await (await requestImport(admin, "preview", "STUDENT_DETAILS", changedFilename, changedBuffer)).json();
  assert.equal(changedPreview.validRows, 1);
  const competingAccount = await prisma.user.create({ data: { name: "Fictional Competing Account", email: changedEmail, password: "fixture-only-password", role: "STUDENT", studentNumber: `RACE-${stamp}`, studentStatus: "PENDING_APPROVAL", isActive: true }, select: { id: true } });
  createdUsers.push(competingAccount.id);
  const changedCommit = await requestImport(admin, "commit", "STUDENT_DETAILS", changedFilename, changedBuffer, changedPreview.batchId);
  assert.equal(changedCommit.status(), 409, "rows changed after preview require a new explicit review");
  assert.equal(await prisma.user.count({ where: { email: changedEmail } }), 1, "changed rows are not applied during stale-preview recovery");

  const collisionFilename = `fictional-duplicate-student-id-${stamp}.xlsx`;
  const collisionBuffer = await makeFile("STUDENT_DETAILS", [studentRow(203, `collision-${stamp.toLowerCase()}@example.test`, importedUsers[0].studentNumber)], collisionFilename);
  const collisionPreview = await (await requestImport(admin, "preview", "STUDENT_DETAILS", collisionFilename, collisionBuffer)).json();
  assert.equal(collisionPreview.validRows, 0); assert.ok(collisionPreview.errorRows > 0, "stable identifiers cannot create a second identity");

  for (const record of importedUsers.slice(0, 3)) {
    const response = await admin.request.patch(`${base}/api/admin/students/${record.id}/status`, { data: { status: "ACTIVE" } });
    assert.equal(response.status(), 200, await response.text());
  }
  const activeUsers = await prisma.user.findMany({ where: { id: { in: importedUsers.slice(0, 3).map(user => user.id) } }, orderBy: { studentNumber: "asc" }, select: { id: true, studentNumber: true } });
  const [grade8, grade9, grade10] = await Promise.all(["8th Standard (Demo)", "9th Standard (Demo)", "10th Standard (Demo)"].map(name => prisma.centreGrade.findUnique({ where: { name }, select: { id: true, name: true, sortOrder: true } })));
  assert.ok(grade8 && grade9 && grade10, "demo grades available");
  const maxGrade = await prisma.centreGrade.findFirst({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  testGradeId = (await prisma.centreGrade.create({ data: { name: `Bulk Import Senior ${stamp}`, sortOrder: (maxGrade?.sortOrder || 10) + 1 }, select: { id: true } })).id;
  sourceYearId = (await prisma.centreAcademicYear.create({ data: { name: sourceYearName, startsOn: new Date("2024-01-01T00:00:00.000Z"), endsOn: new Date("2024-12-31T00:00:00.000Z") }, select: { id: true } })).id;
  targetYearId = (await prisma.centreAcademicYear.create({ data: { name: targetYearName, startsOn: new Date("2025-01-01T00:00:00.000Z"), endsOn: new Date("2025-12-31T00:00:00.000Z") }, select: { id: true } })).id;

  const teacherFilename = `fictional-teacher-${stamp}.xlsx`;
  const teacherBuffer = await makeFile("TEACHER_DETAILS", [{ Email: `bulk-teacher-${stamp.toLowerCase()}@example.test`, "Full Name": "Fictional Bulk Teacher", Subjects: "Mathematics; Science", Languages: "English; Urdu" }], teacherFilename);
  const teacherPreview = await (await requestImport(admin, "preview", "TEACHER_DETAILS", teacherFilename, teacherBuffer)).json();
  assert.equal(teacherPreview.validRows, 1);
  const teacherCommit = await requestImport(admin, "commit", "TEACHER_DETAILS", teacherFilename, teacherBuffer, teacherPreview.batchId);
  assert.equal(teacherCommit.status(), 200);
  const importedTeacher = await prisma.user.findUniqueOrThrow({ where: { email: `bulk-teacher-${stamp.toLowerCase()}@example.test` }, select: { id: true, teacherProfile: true } });
  createdUsers.push(importedTeacher.id); assert.equal(importedTeacher.teacherProfile?.status, "PENDING");
  await prisma.teacherProfile.update({ where: { userId: importedTeacher.id }, data: { status: "ACTIVE" } });
  teacherAssignmentId = importedTeacher.id;
  const transferStart = "2024-05-01";
  const enrollmentRows = activeUsers.map((user, index) => ({
    "Student Number": importedUsers[index].studentNumber, "Academic Year": sourceYearName, Grade: index === 2 ? `Bulk Import Senior ${stamp}` : grade8.name,
    "Starts On": "2024-01-01", "Ends On": "", Action: "ENROLL", Admission: "FALSE", "End Reason": "",
  }));
  const enrollFile = `fictional-enrollments-${stamp}.xlsx`;
  const enrollBuffer = await makeFile("CENTRE_ENROLLMENTS", enrollmentRows, enrollFile);
  const enrollPreview = await (await requestImport(admin, "preview", "CENTRE_ENROLLMENTS", enrollFile, enrollBuffer)).json();
  assert.equal(enrollPreview.validRows, 3, JSON.stringify(enrollPreview.issues));
  const enrollCommit = await requestImport(admin, "commit", "CENTRE_ENROLLMENTS", enrollFile, enrollBuffer, enrollPreview.batchId);
  assert.equal(enrollCommit.status(), 200, await enrollCommit.text());
  const initialEnrollments = await prisma.centreEnrollment.findMany({ where: { yearId: sourceYearId }, select: { id: true, studentId: true, gradeId: true } });
  testEnrollmentIds.push(...initialEnrollments.map(item => item.id));

  const transferFile = `fictional-grade-transfer-${stamp}.xlsx`;
  const transferBuffer = await makeFile("CENTRE_ENROLLMENTS", [{ "Student Number": importedUsers[0].studentNumber, "Academic Year": sourceYearName, Grade: grade9.name, "Starts On": transferStart, "Ends On": "", Action: "TRANSFER", Admission: "FALSE", "End Reason": "" }], transferFile);
  const transferPreview = await (await requestImport(admin, "preview", "CENTRE_ENROLLMENTS", transferFile, transferBuffer)).json();
  assert.equal(transferPreview.validRows, 1, JSON.stringify(transferPreview.issues));
  const transferCommit = await requestImport(admin, "commit", "CENTRE_ENROLLMENTS", transferFile, transferBuffer, transferPreview.batchId);
  assert.equal(transferCommit.status(), 200, await transferCommit.text());
  const newTransferEnrollment = await prisma.centreEnrollment.findFirstOrThrow({ where: { studentId: importedUsers[0].id, yearId: sourceYearId, gradeId: grade9.id }, select: { id: true } });
  testEnrollmentIds.push(newTransferEnrollment.id);
  const closedEnrollment = await prisma.centreEnrollment.findUniqueOrThrow({ where: { id: initialEnrollments.find(item => item.studentId === importedUsers[0].id).id }, select: { endsOn: true, endReason: true } });
  assert.equal(closedEnrollment.endsOn?.toISOString().slice(0, 10), "2024-04-30"); assert.equal(closedEnrollment.endReason, "TRANSFERRED");

  const attendanceFile = `fictional-attendance-${stamp}.xlsx`;
  const attendanceRows = activeUsers.map((user, index) => ({ "Student Number": importedUsers[index].studentNumber, "Academic Year": sourceYearName, Grade: index === 0 ? grade9.name : index === 1 ? grade8.name : `Bulk Import Senior ${stamp}`, Date: "2024-05-01", Status: index === 1 ? "ABSENT" : "PRESENT", Remarks: "Fictional historical test record" }));
  const attendanceBuffer = await makeFile("PHYSICAL_ATTENDANCE", attendanceRows, attendanceFile);
  const attendancePreview = await (await requestImport(admin, "preview", "PHYSICAL_ATTENDANCE", attendanceFile, attendanceBuffer)).json();
  assert.equal(attendancePreview.validRows, 3, JSON.stringify(attendancePreview.issues));
  const attendanceCommit = await requestImport(admin, "commit", "PHYSICAL_ATTENDANCE", attendanceFile, attendanceBuffer, attendancePreview.batchId);
  assert.equal(attendanceCommit.status(), 200, await attendanceCommit.text());
  const duplicateAttendance = await requestImport(admin, "preview", "PHYSICAL_ATTENDANCE", attendanceFile, attendanceBuffer);
  assert.equal(duplicateAttendance.status(), 409, "historical attendance is not imported twice");

  const structureRows = [
    { "Academic Year": sourceYearName, Grade: grade8.name, "Plan Name": "Fictional annual plan", Installment: "First", "Sort Order": 1, "Due Date": "2024-03-01", "Amount (INR)": 1200 },
    { "Academic Year": sourceYearName, Grade: grade9.name, "Plan Name": "Fictional annual plan", Installment: "First", "Sort Order": 1, "Due Date": "2024-03-01", "Amount (INR)": 1300 },
    { "Academic Year": sourceYearName, Grade: `Bulk Import Senior ${stamp}`, "Plan Name": "Fictional annual plan", Installment: "First", "Sort Order": 1, "Due Date": "2024-03-01", "Amount (INR)": 1400 },
  ];
  const feeStructureFile = `fictional-fee-structures-${stamp}.xlsx`;
  const feeStructureBuffer = await makeFile("FEE_STRUCTURES", structureRows, feeStructureFile);
  const feeStructurePreview = await (await requestImport(admin, "preview", "FEE_STRUCTURES", feeStructureFile, feeStructureBuffer)).json();
  assert.equal(feeStructurePreview.validRows, 3, JSON.stringify(feeStructurePreview.issues));
  const feeStructureCommit = await requestImport(admin, "commit", "FEE_STRUCTURES", feeStructureFile, feeStructureBuffer, feeStructurePreview.batchId);
  assert.equal(feeStructureCommit.status(), 200, await feeStructureCommit.text());
  const feePlans = await prisma.centreFeePlan.findMany({ where: { yearId: sourceYearId }, select: { id: true, gradeId: true, installments: { select: { id: true, label: true } } } });
  testPlanIds.push(...feePlans.map(plan => plan.id));
  const assignmentRows = activeUsers.map((user, index) => ({ "Student Number": importedUsers[index].studentNumber, "Academic Year": sourceYearName, Grade: index === 0 ? grade9.name : index === 1 ? grade8.name : `Bulk Import Senior ${stamp}`, Installment: "First" }));
  const assignmentFile = `fictional-fee-assignments-${stamp}.xlsx`;
  const assignmentBuffer = await makeFile("FEE_ASSIGNMENTS", assignmentRows, assignmentFile);
  const assignmentPreview = await (await requestImport(admin, "preview", "FEE_ASSIGNMENTS", assignmentFile, assignmentBuffer)).json();
  assert.equal(assignmentPreview.validRows, 3, JSON.stringify(assignmentPreview.issues));
  const assignmentCommit = await requestImport(admin, "commit", "FEE_ASSIGNMENTS", assignmentFile, assignmentBuffer, assignmentPreview.batchId);
  assert.equal(assignmentCommit.status(), 200, await assignmentCommit.text());
  const historicalAssignments = await prisma.centreFeeAssignment.findMany({ where: { enrollmentId: { in: testEnrollmentIds } }, select: { id: true, enrollmentId: true } });
  assert.equal(historicalAssignments.length, 3);
  testAuditEntityIds.push(...historicalAssignments.map(item => item.id));
  for (const enrollmentId of testEnrollmentIds) testAuditEntityIds.push(`${enrollmentId}:2024-05-01`);
  const historicalAttendance = await prisma.centreStudentAttendance.count({ where: { enrollmentId: { in: testEnrollmentIds }, day: new Date(`${transferStart}T00:00:00.000Z`) } });
  assert.equal(historicalAttendance, 3);

  const teacherAssignmentFile = `fictional-teacher-assignment-${stamp}.xlsx`;
  const teacherAssignmentBuffer = await makeFile("TEACHER_ASSIGNMENTS", [{ "Teacher Email": `bulk-teacher-${stamp.toLowerCase()}@example.test`, "Academic Year": sourceYearName, Grade: grade8.name }], teacherAssignmentFile);
  const teacherAssignmentPreview = await (await requestImport(admin, "preview", "TEACHER_ASSIGNMENTS", teacherAssignmentFile, teacherAssignmentBuffer)).json();
  assert.equal(teacherAssignmentPreview.validRows, 1, JSON.stringify(teacherAssignmentPreview.issues));
  const teacherAssignmentCommit = await requestImport(admin, "commit", "TEACHER_ASSIGNMENTS", teacherAssignmentFile, teacherAssignmentBuffer, teacherAssignmentPreview.batchId);
  assert.equal(teacherAssignmentCommit.status(), 200, await teacherAssignmentCommit.text());
  assert.equal(await prisma.centreStaffAssignment.count({ where: { teacherId: importedTeacher.id, yearId: sourceYearId } }), 1);
  testAuditEntityIds.push(`${sourceYearId}:${grade8.id}:${teacherAssignmentId}`);

  const courseId = "demo-course-0";
  const courseRows = activeUsers.map((user, index) => ({ "Student Number": importedUsers[index].studentNumber, "Course ID": courseId }));
  const courseFile = `fictional-course-assignments-${stamp}.xlsx`;
  const courseBuffer = await makeFile("COURSE_ASSIGNMENTS", courseRows, courseFile);
  const coursePreview = await (await requestImport(admin, "preview", "COURSE_ASSIGNMENTS", courseFile, courseBuffer)).json();
  assert.equal(coursePreview.validRows, 3, JSON.stringify(coursePreview.issues));
  const courseCommit = await requestImport(admin, "commit", "COURSE_ASSIGNMENTS", courseFile, courseBuffer, coursePreview.batchId);
  assert.equal(courseCommit.status(), 200, await courseCommit.text());
  importedCourseIds.push(courseId);
  assert.equal(await prisma.enrollmentHistory.count({ where: { studentId: { in: activeUsers.map(user => user.id) }, action: "BULK_ENROLL" } }), 3);

  const roster = await (await admin.request.get(`${base}/api/admin/rollover?sourceYearId=${sourceYearId}`)).json();
  assert.equal(roster.candidates.length, 3);
  const decisions = roster.candidates.map(candidate => {
    if (candidate.currentGrade === grade9.name) return { enrollmentId: candidate.enrollmentId, action: "PROMOTE", targetGradeId: grade10.id };
    if (candidate.currentGrade === grade8.name) return { enrollmentId: candidate.enrollmentId, action: "REPEAT", targetGradeId: grade8.id };
    return { enrollmentId: candidate.enrollmentId, action: "GRADUATE", targetGradeId: null };
  });
  const rollPreviewResponse = await admin.request.post(`${base}/api/admin/rollover`, { data: { mode: "preview", sourceYearId, targetYearId, decisions } });
  assert.equal(rollPreviewResponse.status(), 200, await rollPreviewResponse.text());
  const rollPreview = await rollPreviewResponse.json();
  rolloverBatchIds.push(rollPreview.batchId);
  const rollCommit = await admin.request.post(`${base}/api/admin/rollover`, { data: { mode: "commit", batchId: rollPreview.batchId } });
  assert.equal(rollCommit.status(), 200, await rollCommit.text());
  const rollResult = await rollCommit.json(); assert.equal(rollResult.applied, 3);
  const rollRetry = await (await admin.request.post(`${base}/api/admin/rollover`, { data: { mode: "commit", batchId: rollPreview.batchId } })).json();
  assert.equal(rollRetry.alreadyCommitted, true);
  assert.equal(await prisma.centreEnrollment.count({ where: { yearId: targetYearId } }), 2);
  assert.equal(await prisma.centreFeeAssignment.count({ where: { enrollmentId: { in: testEnrollmentIds } } }), 3, "existing fees remain on their historical enrollments");
  assert.equal(await prisma.centreFeeAssignment.count({ where: { enrollment: { yearId: targetYearId } } }), 0, "rollover never creates duplicate future fee assignments");
  const rolledAttendance = await prisma.centreStudentAttendance.count({ where: { enrollmentId: { in: testEnrollmentIds } } });
  assert.equal(rolledAttendance, 3, "historical attendance remains attached to original enrollments");

  assert.equal(await prisma.centrePayment.count(), paymentsBefore, "imports never create or duplicate historical payments");
  assert.equal(await prisma.financeTransaction.count(), ledgerBefore, "imports never create ledger transactions");
  assert.equal(await prisma.centreEnrollment.count({ where: { yearId: demoYear.id } }), 49, "the original 49-student centre scenario remains untouched");

  await page.goto(`${base}/admin/imports#history`);
  await page.getByRole("heading", { name: "Import history" }).waitFor();
  if (process.env.CENTRE_SCREENSHOTS === "1") await page.screenshot({ path: "docs/screenshots/admin-import-history.png", fullPage: true });
  console.log(JSON.stringify({ adminImports: "PASS", studentRows: 100, concurrentCommits: concurrentBodies.length, partialImport: "PASS", identityDeduplication: "PASS", transfer: "PASS", historicalAttendance: 3, feeAssignments: 3, rollover: "PASS", unauthorized: [403, 403], paymentsAdded: 0, ledgerTransactionsAdded: 0, preservedCentreScenario: 49, previewMs, commitMs, viewports: [390, 768, 1440], screenshots: process.env.CENTRE_SCREENSHOTS === "1" }));
} finally {
  try {
    const batchWhere = files.length ? { filename: { in: files } } : undefined;
    const batchIds = batchWhere ? await prisma.adminImportBatch.findMany({ where: batchWhere, select: { id: true } }) : [];
    const ids = [...new Set([...createdUsers, ...createdUsers])];
    const fees = testEnrollmentIds.length ? await prisma.centreFeeAssignment.findMany({ where: { enrollmentId: { in: testEnrollmentIds } }, select: { id: true, payments: { select: { id: true } } } }) : [];
    const testEnrollments = await prisma.centreEnrollment.findMany({ where: { yearId: { in: [sourceYearId, targetYearId].filter(Boolean) } }, select: { id: true } });
    const enrollmentIds = [...new Set([...testEnrollmentIds, ...testEnrollments.map(row => row.id)])];
    testAuditEntityIds.push(...enrollmentIds);
    await prisma.$transaction(async tx => {
      if (fees.length) await tx.centrePayment.deleteMany({ where: { id: { in: fees.flatMap(item => item.payments.map(payment => payment.id)) } } });
      if (enrollmentIds.length) {
        await tx.centreStudentAttendance.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
        await tx.centreFeeAssignment.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
        await tx.centreEnrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
      }
      if (teacherAssignmentId && sourceYearId) await tx.centreStaffAssignment.deleteMany({ where: { teacherId: teacherAssignmentId, yearId: sourceYearId } });
      if (createdUsers.length) {
        await tx.enrollmentHistory.deleteMany({ where: { studentId: { in: ids } } });
        await tx.enrollment.deleteMany({ where: { studentId: { in: ids } } });
        await tx.studentNotification.deleteMany({ where: { studentId: { in: ids } } });
        await tx.studentStatusHistory.deleteMany({ where: { studentId: { in: ids } } });
        await tx.adminNotification.deleteMany({ where: { entityId: { in: ids } } });
        await tx.user.deleteMany({ where: { id: { in: ids } } });
      }
      if (testPlanIds.length) {
        await tx.centreInstallment.deleteMany({ where: { planId: { in: testPlanIds } } });
        await tx.centreFeePlan.deleteMany({ where: { id: { in: testPlanIds } } });
      }
      if (testAuditEntityIds.length || enrollmentIds.length || testPlanIds.length) await tx.centreAudit.deleteMany({ where: { entityId: { in: [...new Set([...enrollmentIds, ...testPlanIds, ...testAuditEntityIds])] } } });
      const allBatchIds = [...new Set([...batchIds.map(item => item.id), ...rolloverBatchIds])];
      if (allBatchIds.length) await tx.adminImportBatch.deleteMany({ where: { id: { in: allBatchIds } } });
      const yearIds = [sourceYearId, targetYearId].filter(id => typeof id === "string");
      if (targetYearId) await tx.adminNotification.deleteMany({ where: { entityId: targetYearId, type: "ACADEMIC_ROLLOVER" } });
      if (yearIds.length) await tx.centreAcademicYear.deleteMany({ where: { id: { in: yearIds } } });
      if (testGradeId) await tx.centreGrade.deleteMany({ where: { id: testGradeId } });
    });
  } finally {
    if (screenshotPage) await screenshotPage.context().close().catch(() => undefined);
    for (const context of contexts) await context.close().catch(() => undefined);
    await browser.close();
    await prisma.$disconnect();
  }
}
