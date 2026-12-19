/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const fs = require('node:fs');

async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  if (process.env.PREVIEW_NEON_PROJECT_ID !== 'nameless-bird-93133149' ||
      process.env.PREVIEW_NEON_BRANCH !== 'preview' ||
      url.hostname !== 'ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech' ||
      url.pathname !== '/neondb' || url.searchParams.get('sslmode') !== 'require') {
    throw new Error('Refusing seed outside the verified isolated Neon preview database');
  }
  const accessFile = process.env.PREVIEW_ACCESS_FILE;
  if (!accessFile || fs.existsSync(accessFile)) throw new Error('Set a new private PREVIEW_ACCESS_FILE path');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    if (await prisma.user.count() !== 0 || await prisma.course.count() !== 0) throw new Error('Preview seed requires an empty application database');
    const credentials = [];
    await prisma.$transaction(async tx => {
      const users = { ADMIN: [], TEACHER: [], STUDENT: [] };
      for (const [role, count] of [['ADMIN', 2], ['TEACHER', 2], ['STUDENT', 5]]) {
        for (let i = 1; i <= count; i++) {
          const email = `${role.toLowerCase()}${i}@example.test`;
          const password = crypto.randomBytes(24).toString('base64url');
          const user = await tx.user.create({ data: { email, name: `Demo ${role.toLowerCase()} ${i}`, role, password: await bcrypt.hash(password, 12), emailVerifiedAt: new Date() } });
          if (role === 'TEACHER') await tx.teacherProfile.create({ data: { userId: user.id, fullName: user.name, status: 'ACTIVE' } });
          if (role === 'STUDENT') await tx.studentStatusHistory.create({ data: { studentId: user.id, actorId: 'preview-seed', toStatus: 'ACTIVE', reason: 'Fictional preview account' } });
          users[role].push(user);
          credentials.push({ role, email, password });
        }
      }
      for (let i = 0; i < 2; i++) {
        const teacher = users.TEACHER[i];
        const course = await tx.course.create({ data: { title: ['Algebra Basics', 'Study Skills'][i], description: 'Fictional preview course', teacherId: teacher.id } });
        for (const student of users.STUDENT) {
          await tx.enrollment.create({ data: { studentId: student.id, courseId: course.id } });
          await tx.enrollmentHistory.create({ data: { studentId: student.id, courseId: course.id, actorId: 'preview-seed', action: 'ENROLLED' } });
        }
        const completed = await tx.class.create({ data: { title: `${course.title} recorded tutorial`, courseId: course.id, teacherId: teacher.id, scheduledAt: new Date(Date.now() - 86400000), status: 'ENDED', classType: 'YOUTUBE_LIVE', youtubeVideoId: 'vDqOoI-4Z6M' } });
        await tx.recording.create({ data: { classId: completed.id, title: `${course.title} recording`, videoUrl: 'https://www.youtube.com/watch?v=vDqOoI-4Z6M', youtubeVideoId: 'vDqOoI-4Z6M', createdById: teacher.id } });
        await tx.class.create({ data: { title: `${course.title} Google Meet demo`, courseId: course.id, teacherId: teacher.id, scheduledAt: new Date(Date.now() + (i + 8) * 86400000), classType: 'GOOGLE_MEET', googleMeetUrl: 'https://meet.google.com/abc-defg-hij', description: 'Fictional preview fixture. The meeting link is not a real meeting.' } });
      }
    });
    const fd = fs.openSync(accessFile, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ database: 'Neon preview only', createdAt: new Date().toISOString(), credentials }, null, 2)); }
    finally { fs.closeSync(fd); }
    console.log(`Created 2 admins, 2 teachers, 5 students, 2 courses, 10 enrollments, 2 recorded tutorials and 2 Meet fixtures. Private access file: ${accessFile}`);
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
