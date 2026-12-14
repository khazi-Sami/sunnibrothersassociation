import { NextResponse } from 'next/server';
import { getCurrentDatabaseUser } from '@/lib/databaseAuth';
import { getPrisma } from '@/lib/prisma';
import { accountRateLimit } from '@/lib/account/rateLimit';
import { emailConfigured, sendAccountEmail } from '@/lib/account/email';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor || actor.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (!emailConfigured()) return NextResponse.json({ error: 'Email delivery is not configured.' }, { status: 503 });
  if (!await accountRateLimit(req, 'admin-recovery', 10)) return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429 });
  const { id } = await params;
  const prisma = getPrisma();
  const student = await prisma.user.findFirst({ where: { id, role: 'STUDENT' }, select: { id: true, email: true } });
  if (!student) return NextResponse.json({ error: 'Student not found.' }, { status: 404 });
  try { await sendAccountEmail(student, 'PASSWORD_RESET'); } catch { return NextResponse.json({ error: 'Email delivery failed. No reset link was issued.' }, { status: 503 }); }
  await prisma.adminNotification.create({ data: { actorUserId: actor.id, type: 'STUDENT_RECOVERY_REQUESTED', title: 'Student recovery requested', message: 'An administrator requested a password reset email after verifying the student.', entityType: 'user', entityId: student.id } });
  return NextResponse.json({ ok: true });
}
