import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
const db = new URL(process.env.DATABASE_URL || '');
assert.equal(db.hostname, '127.0.0.1'); assert.equal(db.pathname, '/sunnibrothers_demo');
assert.ok(process.env.DEMO_PASSWORD);
const base = process.env.TEST_BASE_URL || 'http://localhost:3000';
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const created = [];
async function login(browser, email, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.waitForLoadState('networkidle');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(process.env.DEMO_PASSWORD);
  await Promise.all([page.waitForURL(/dashboard|admin/), page.locator('button[type=submit]').click()]);
  return { context, page };
}
async function playback(page, label) {
  const player = page.locator('[data-youtube-state]').first();
  await player.getByRole('status').waitFor({ state: 'hidden', timeout: 20000 });
  for (let attempt = 0; attempt < 3; attempt++) {
    await player.locator('iframe').click({ timeout: 20000 });
    try { await page.waitForFunction(() => document.querySelector('[data-youtube-state]')?.getAttribute('data-youtube-state') === '1', null, { timeout: 7000 }); break; } catch (error) { if (attempt === 2) throw error; }
  }
  const start = Number(await player.getAttribute('data-youtube-time'));
  await page.waitForFunction(value => Number(document.querySelector('[data-youtube-time]')?.getAttribute('data-youtube-time')) > value + 1, start, { timeout: 20000 });
  const end = Number(await player.getAttribute('data-youtube-time'));
  console.log(`${label}: PLAYING, time advanced ${start.toFixed(1)} -> ${end.toFixed(1)} seconds`);
}
try {
  const browser = await chromium.launch({ headless: true });
  try {
    const teacher = await login(browser, 'teacher1@example.test', { width: 1440, height: 900 });
    const student = await login(browser, 'student1@example.test', { width: 390, height: 844 });
    const other = await login(browser, 'student2@example.test', { width: 1000, height: 800 });
    const learner = await prisma.user.findUniqueOrThrow({ where: { email: 'student1@example.test' } });
    const response = await teacher.context.request.post(`${base}/api/education/classes`, { data: { title: 'YouTube playback verification', courseId: 'demo-course-0', subject: 'QA', sessionType: 'INDIVIDUAL', assignedStudentIds: [learner.id], classType: 'YOUTUBE_LIVE', youtubeUrl: 'https://www.youtube.com/watch?v=vDqOoI-4Z6M', scheduledAt: new Date(Date.now() + 40 * 86400000).toISOString(), durationMinutes: 45 } });
    assert.equal(response.status(), 201, await response.text());
    const id = (await response.json()).class.id; created.push(id);
    assert.equal((await other.context.request.get(`${base}/api/education/classes/${id}`)).status(), 403);
    await student.page.goto(`${base}/education/live/${id}`);
    await student.page.getByText('Class has not started yet.').waitFor();
    assert.equal((await teacher.context.request.post(`${base}/api/education/classes/${id}/start`)).status(), 200);
    await student.page.getByText('Watch class.', { exact: false }).waitFor({ timeout: 25000 });
    console.log('scheduled -> live automatic refresh and unauthorized student: PASS');
    await student.page.locator('#class-question').fill('How can I ask a question?');
    await student.page.getByRole('button', { name: 'Ask Question' }).click();
    await student.page.getByText('How can I ask a question?').waitFor();
    await teacher.page.goto(`${base}/education/live/${id}`);
    const submittedQuestionCount = await prisma.classQuestion.count({ where: { classId: id, question: 'How can I ask a question?' } });
    assert.equal(submittedQuestionCount, 1, 'A single student submission should create one question');
    await teacher.page.getByRole('article').getByText('How can I ask a question?').waitFor();
    console.log('teacher creation/start and student question: PASS');
    for (const [page, label] of [[teacher.page, 'teacher live Chromium'], [student.page, 'student live Chromium mobile']]) {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
      try { await playback(page, label); } catch (error) { console.error(`${label}: playback FAILED: ${error.message}`); process.exitCode = 1; }
    }
    assert.equal((await teacher.context.request.post(`${base}/api/education/classes/${id}/end`)).status(), 200);
    const rec = await teacher.context.request.post(`${base}/api/education/recordings`, { data: { classId: id, title: 'QA replay', subject: 'QA', chapter: 'Playback', videoUrl: 'https://youtu.be/vDqOoI-4Z6M' } });
    assert.equal(rec.status(), 201, await rec.text());
    const recording = (await rec.json()).recording;
    await student.page.goto(`${base}/education/recordings/${recording.id}`);
    await student.page.getByText('Chapter: Playback').waitFor();
    await student.page.getByRole('button', { name: 'Mark tutorial complete' }).click();
    await student.page.reload();
    await student.page.getByRole('main').getByText('Manually marked complete').first().waitFor();
    try { await playback(student.page, 'student recorded Chromium mobile'); } catch (error) { console.error(`recording playback FAILED: ${error.message}`); process.exitCode = 1; }
    const videoFrame = student.page.locator('[data-youtube-state] iframe').first();
    await videoFrame.focus();
    await student.page.keyboard.press('f');
    try {
      await student.page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 5000 });
      console.log('Chromium fullscreen entered: PASS');
      await student.page.keyboard.press('Escape');
    } catch { console.error('Chromium fullscreen: could not verify'); process.exitCode = 1; }
    const badRec = await teacher.context.request.post(`${base}/api/education/recordings`, { data: { classId: id, title: 'Unavailable QA replay', videoUrl: 'https://youtu.be/abcdefghijk' } });
    assert.equal(badRec.status(), 201, await badRec.text());
    await student.page.goto(`${base}/education/recordings/${(await badRec.json()).recording.id}`);
    const alert = student.page.locator('[data-youtube-state] [role=alert]');
    await alert.waitFor({ timeout: 30000 });
    console.log(`YouTube error: ${await alert.innerText()}`);
    await student.page.getByRole('button', { name: 'Retry playback' }).click();
    await alert.waitFor({ timeout: 30000 });
    assert.ok(await student.page.getByRole('link', { name: 'Open on YouTube' }).count());
    console.log('YouTube error, retry and fallback: PASS');
    console.log('end classroom, publish replay, organization and completion persistence: PASS');
    await Promise.all([teacher.context.close(), student.context.close(), other.context.close()]);
  } finally { await browser.close(); }
  const safari = await webkit.launch({ headless: true });
  try {
    const user = await login(safari, 'student1@example.test', { width: 390, height: 844 });
    await user.page.goto(`${base}/education/recordings/demo-recording-0`);
    try { await playback(user.page, 'student recorded WebKit mobile'); } catch (error) { console.error(`WebKit playback FAILED: ${error.message}`); process.exitCode = 1; }
    await user.context.close();
  } finally { await safari.close(); }
} finally {
  await prisma.class.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
}
