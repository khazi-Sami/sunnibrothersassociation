/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const students = read("app/api/admin/students/route.ts");
assert.match(students, /getCurrentDatabaseUser/);
assert.match(students, /user\?\.role === "ADMIN"/);
assert.match(students, /bcrypt\.hash/);
assert.match(students, /role:"STUDENT"/);
assert.match(students, /classAttendances:true/);
assert.match(students, /assistanceRequests:true/);
assert.doesNotMatch(students, /classes:\s*\{\s*select:\s*\{\s*id:\s*true,\s*title:\s*true,\s*scheduledAt/);
assert.match(read("app/admin/students/page.tsx"), /sba-student-link/);
const studentProfile = read("app/admin/students/[id]/page.tsx");
assert.match(studentProfile, /await requireRole\("ADMIN"\)/);
assert.match(studentProfile, /where: \{ id, role: "STUDENT" \}/);
assert.match(studentProfile, /Guardian and private contact details/);
assert.match(studentProfile, /centreStudentAttendance\.groupBy/);
assert.match(studentProfile, /classAttendance\.groupBy/);
assert.match(studentProfile, /payment\.reversal/);
assert.match(studentProfile, /studentStatusHistory\.findMany/);
assert.match(studentProfile, /enrollmentHistory\.findMany/);

const teachers = read("app/api/admin/teachers/[id]/route.ts");
assert.match(teachers, /role:"TEACHER"/);
assert.match(teachers, /status:"INACTIVE"/);
assert.match(teachers, /Historical records were preserved/);

const courses = read("app/api/education/courses/route.ts");
assert.match(courses, /existing\.teacherId!==user\.id/);
assert.match(courses, /Assigned user must be a teacher/);
assert.match(courses, /Preserve class history instead of deleting it/);

const classes = read("app/api/education/classes/[id]/route.ts");
assert.match(classes, /user\.role!=="ADMIN"/);
assert.match(classes, /status:"CANCELLED"/);

const enrollments = read("app/api/education/enrollments/route.ts");
assert.match(enrollments, /course\.teacherId !== user\.id/);
assert.match(enrollments, /studentId_courseId/);

const notifications = read("app/api/admin/notifications/route.ts");
assert.match(notifications, /user\?\.role\s*===\s*"ADMIN"/);
assert.match(notifications, /adminNotification\.delete/);

const assistance = read("app/api/assistance/route.ts");
assert.match(assistance, /user\.role\s*!==\s*"ADMIN"/);
assert.match(assistance, /approvedAmount/);

const families = read("app/api/admin/families/[id]/route.ts");
assert.match(families, /familyMember\.findFirst/);
assert.match(families, /familyId:id/);
assert.match(families, /Only empty families without assistance history/);

const salaries = read("app/api/admin/salaries/route.ts");
assert.match(salaries, /PAID/);
assert.match(salaries, /retained for financial audit/);

const adminSearch = read("app/api/admin/search/route.ts");
assert.match(adminSearch, /actor\.role !== "ADMIN"/);
assert.match(adminSearch, /take: 4/);
assert.match(adminSearch, /Cache-Control.*private, no-store/);
assert.match(adminSearch, /href: `\/admin\/students\/\$\{item\.id\}`/);
assert.doesNotMatch(adminSearch, /primaryGuardianPhone/);

assert.match(students, /skip: offset, take: limit/);
assert.match(students, /hasMore: offset \+ students\.length < total/);
assert.match(read("app/api/centre/route.ts"), /view==="adminOverview"/);
assert.match(read("app/admin/AdminOperationsSnapshot.tsx"), /Verified funds/);
assert.match(read("app/components/sba/AdminShell.tsx"), /sba-admin-breadcrumbs/);

console.log("admin CRUD authorization and retention tests passed");
