/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const { PrismaPg } = require('@prisma/adapter-pg');

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) throw new Error('Demo seed is disabled on Vercel and in production');
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated local demo database');
  const url = new URL(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname) || !url.pathname.endsWith('_demo')) throw new Error('Demo seed requires a local PostgreSQL database with a name ending in _demo');
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Set DEMO_PASSWORD to a local password of at least 12 characters');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const hash = await bcrypt.hash(password, 12);
    const users = {};
    for (const [role, count] of [['ADMIN', 2], ['TEACHER', 3], ['STUDENT', 5]]) {
      users[role] = [];
      for (let i = 1; i <= count; i++) {
        const email = `${role.toLowerCase()}${i}@example.test`;
        const existing = await prisma.user.findUnique({ where: { email } });
        if (existing && existing.role !== role) throw new Error(`Demo email ${email} already has a different role`);
        const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: `Demo ${role.toLowerCase()} ${i}`, role, password: hash } });
        if (role === 'TEACHER') await prisma.teacherProfile.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, fullName: user.name, status: 'ACTIVE' } });
        users[role].push(user);
      }
    }
    for (let i = 0; i < 4; i++) {
      const teacher = users.TEACHER[i % 3];
      const course = await prisma.course.upsert({ where: { id: `demo-course-${i}` }, update: {}, create: { id: `demo-course-${i}`, title: ['Algebra Basics', 'Mathematics Practice', 'Learning Foundations', 'Study Skills'][i], teacherId: teacher.id } });
      for (const student of users.STUDENT) await prisma.enrollment.upsert({ where: { studentId_courseId: { studentId: student.id, courseId: course.id } }, update: {}, create: { studentId: student.id, courseId: course.id } });
      for (const [kind, offset, status] of [['upcoming', 7, 'SCHEDULED'], ['completed', -7, 'ENDED']]) {
        const classId = `demo-${kind}-${i}`;
        await prisma.class.upsert({ where: { id: classId }, update: {}, create: { id: classId, title: `${course.title} ${kind}`, courseId: course.id, teacherId: teacher.id, scheduledAt: new Date(Date.now() + offset * 86400000), status, classType: 'YOUTUBE_LIVE', youtubeVideoId: 'vDqOoI-4Z6M' } });
        if (kind === 'completed') await prisma.recording.upsert({ where: { id: `demo-recording-${i}` }, update: {}, create: { id: `demo-recording-${i}`, classId, title: `${course.title} recording`, videoUrl: 'https://www.youtube.com/watch?v=vDqOoI-4Z6M', youtubeVideoId: 'vDqOoI-4Z6M', createdById: teacher.id } });
      }
    }
    for (const [index, type] of ['INDIVIDUAL', 'GROUP', 'DOUBT_CLEARING'].entries()) {
      await prisma.class.upsert({ where: { id: `demo-meet-${type.toLowerCase()}` }, update: {}, create: {
        id: `demo-meet-${type.toLowerCase()}`, title: `Demo ${type.toLowerCase().replaceAll('_', ' ')} tuition`,
        courseId: `demo-course-${index}`, teacherId: users.TEACHER[index].id,
        classType: 'GOOGLE_MEET', googleMeetUrl: 'https://meet.google.com/abc-defg-hij',
        scheduledAt: new Date(Date.now() + (10 + index) * 86400000), durationMinutes: 45,
        sessionType: type, subject: 'Mathematics', assignedStudentIds: users.STUDENT.slice(0, type === 'INDIVIDUAL' ? 1 : 2).map(s => s.id),
        description: 'Local workflow fixture only. This is not a real meeting.'
      } });
    }
    console.log('Demo accounts: admin1–2@example.test, teacher1–3@example.test, student1–5@example.test. Password: the DEMO_PASSWORD you supplied. Existing passwords are unchanged.');
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
