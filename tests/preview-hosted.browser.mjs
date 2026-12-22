import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const shareUrl = readFileSync(process.env.PREVIEW_SHARE_URL_FILE, 'utf8').trim();
const host = new URL(shareUrl).hostname;
assert.match(host, /^sunnibrothersassociation-[a-z0-9]+-khazisami-3435s-projects\.vercel\.app$/);
const base = `https://${host}`;
const db = new URL(process.env.DATABASE_URL || '');
assert.equal(db.hostname, 'ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech');
assert.equal(db.pathname, '/neondb');
const credentials = JSON.parse(readFileSync(process.env.PREVIEW_ACCESS_FILE, 'utf8')).credentials;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const browser = await chromium.launch({ headless: true });
let registeredId;
let classId;
async function navigate(page, url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); return; }
    catch (error) { if (attempt === 1) throw error; }
  }
}
async function login(role, index = 1, width = 1440) {
  const credential = credentials.find(c => c.role === role && c.email.startsWith(`${role.toLowerCase()}${index}@`));
  assert.ok(credential);
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  const authStatuses = [];
  page.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/auth/')) authStatuses.push(`${new URL(response.url()).pathname}:${response.status()}`); });
  await page.goto(shareUrl, { waitUntil: 'domcontentloaded' });
  await page.goto(`${base}/login`);
  await page.waitForLoadState('networkidle');
  await page.locator('#login-email').fill(credential.email);
  await page.locator('#login-password').fill(credential.password);
  try {
    await Promise.all([page.waitForURL(/dashboard|admin/, { timeout: 30000, waitUntil: 'domcontentloaded' }), page.locator('button[type=submit]').click()]);
  } catch (error) {
    console.error(`Hosted ${role} sign-in stopped at ${new URL(page.url()).pathname}: ${(await page.locator('body').innerText()).slice(0, 380)}; auth ${authStatuses.join(', ')}`);
    throw error;
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  return { context, page };
}
try {
  const student = await login('STUDENT', 1, 390);
  assert.equal(new URL(student.page.url()).pathname, '/dashboard');
  const studentNotices = await student.context.request.get(`${base}/api/notifications`);
  assert.equal(studentNotices.status(), 200);
  await navigate(student.page, `${base}/education`);
  await student.page.getByText('Algebra Basics', { exact: false }).first().waitFor();
  for (const width of [390, 768, 1024, 1440]) {
    await student.page.setViewportSize({ width, height: 900 });
    assert.equal(await student.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, `education overflow ${width}`);
  }
  const recording = await prisma.recording.findFirstOrThrow({ where: { title: 'Algebra Basics recording' } });
  await navigate(student.page, `${base}/education/recordings/${recording.id}`);
  const player = student.page.locator('[data-youtube-state]');
  await player.waitFor();
  await player.getByRole('status').waitFor({ state: 'hidden', timeout: 20000 });
  for (let attempt = 0; attempt < 3; attempt++) {
    await player.locator('iframe').click({ timeout: 20000 });
    try { await student.page.waitForFunction(() => document.querySelector('[data-youtube-state]')?.getAttribute('data-youtube-state') === '1', null, { timeout: 7000 }); break; }
    catch (error) { if (attempt === 2) throw error; }
  }
  const start = Number(await player.getAttribute('data-youtube-time'));
  await student.page.waitForFunction(value => Number(document.querySelector('[data-youtube-time]')?.getAttribute('data-youtube-time')) > value + 1, start, { timeout: 20000 });
  const end = Number(await player.getAttribute('data-youtube-time'));
  console.log(`Hosted recorded YouTube PLAYING, time ${start.toFixed(1)} to ${end.toFixed(1)} seconds: PASS`);
  console.log('Hosted student login, dashboard, notifications, courses, recording page and four layouts: PASS');

  const teacher = await login('TEACHER', 1, 1024);
  await navigate(teacher.page, `${base}/education?action=schedule`);
  await teacher.page.locator('#create-live-class').getByLabel('Course', { exact: true }).waitFor();
  assert.equal(await teacher.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  console.log('Hosted teacher login and scheduling form: PASS');

  const teacherUser = await prisma.user.findUniqueOrThrow({ where: { email: 'teacher1@example.test' } });
  const studentUser = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@example.test' } });
  const course = await prisma.course.findFirstOrThrow({ where: { teacherId: teacherUser.id } });
  const scheduled = await teacher.context.request.post(`${base}/api/education/classes`, { data: {
    title: 'Hosted Meet regression fixture', courseId: course.id, subject: 'Mathematics', sessionType: 'INDIVIDUAL',
    assignedStudentIds: [studentUser.id], classType: 'GOOGLE_MEET', googleMeetUrl: 'https://meet.google.com/abc-defg-hij',
    scheduledAt: new Date(Date.now() + 30 * 86400000).toISOString(), durationMinutes: 45,
  } });
  assert.equal(scheduled.status(), 201, await scheduled.text());
  classId = (await scheduled.json()).class.id;
  await navigate(student.page, `${base}/education/live/${classId}`);
  await student.page.getByText('Class has not started yet.').waitFor();
  assert.equal((await teacher.context.request.post(`${base}/api/education/classes/${classId}/start`)).status(), 200);
  try { await student.page.getByRole('button', { name: 'Join Meeting' }).waitFor({ timeout: 60000 }); }
  catch (error) {
    const observed = await student.context.request.get(`${base}/api/education/classes/${classId}`);
    console.error(`Hosted class refresh: API ${observed.status()}, page ${(await student.page.locator('body').innerText()).slice(-500)}`);
    throw error;
  }
  const joined = await student.context.request.post(`${base}/api/education/classes/${classId}/join`, { maxRedirects: 0, headers: { origin: base } });
  assert.equal(joined.status(), 303);
  assert.equal(joined.headers().location, 'https://meet.google.com/abc-defg-hij');
  assert.ok((await prisma.classAttendance.findUnique({ where: { classId_studentId: { classId, studentId: studentUser.id } } })).joinClickedAt);
  assert.equal((await teacher.context.request.post(`${base}/api/education/classes/${classId}/end`)).status(), 200);
  assert.equal((await prisma.class.findUniqueOrThrow({ where: { id: classId } })).status, 'ENDED');
  console.log('Hosted Meet creation, automatic classroom refresh, join redirect/evidence and completion: PASS');

  const admin = await login('ADMIN', 1, 768);
  await navigate(admin.page, `${base}/admin/students`);
  await admin.page.getByPlaceholder('Search by name, email or student ID').waitFor();
  assert.equal(await admin.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  console.log('Hosted admin login and student management: PASS');

  const signup = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await signup.newPage();
  await page.goto(shareUrl, { waitUntil: 'domcontentloaded' });
  await page.goto(`${base}/signup`);
  await page.waitForLoadState('networkidle');
  const email = `preview-approval-${Date.now()}@example.test`;
  const password = 'Preview-approval-fixture-123!';
  await page.locator('#signup-name').fill('Fictional Approval Student');
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill(password);
  const response = page.waitForResponse(r => r.url().endsWith('/api/auth/signup') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create account' }).click();
  assert.equal((await response).status(), 201);
  const newStudent = await prisma.user.findUniqueOrThrow({ where: { email } });
  registeredId = newStudent.id;
  assert.equal(newStudent.studentStatus, 'PENDING_APPROVAL');
  assert.equal(newStudent.isActive, false);
  const approved = await admin.context.request.patch(`${base}/api/admin/students/${registeredId}/status`, { data: { status: 'ACTIVE' } });
  assert.equal(approved.status(), 200, await approved.text());
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: registeredId } })).studentStatus, 'ACTIVE');
  console.log('Hosted three-field registration, pending state, admin approval and same-account activation: PASS');
} finally {
  await browser.close();
  if (classId) await prisma.class.delete({ where: { id: classId } });
  if (registeredId) {
    await prisma.studentNotification.deleteMany({ where: { studentId: registeredId } });
    await prisma.studentStatusHistory.deleteMany({ where: { studentId: registeredId } });
    await prisma.user.delete({ where: { id: registeredId } });
  }
  await prisma.$disconnect();
}
