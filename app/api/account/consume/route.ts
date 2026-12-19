import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { hashToken } from "@/lib/account/email";
import { getPrisma } from "@/lib/prisma";
import { accountRateLimit } from "@/lib/account/rateLimit";

export async function POST(req: Request) {
  if (!await accountRateLimit(req, 'consume', 30)) return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === 'string' ? body.token : '';
  const type = body?.type;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !['PASSWORD_RESET','EMAIL_VERIFICATION'].includes(type)) return NextResponse.json({ error: 'Invalid or expired link.' }, { status: 400 });
  const password = typeof body?.password === 'string' ? body.password : '';
  if (type === 'PASSWORD_RESET' && (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72)) return NextResponse.json({ error: 'Password must be at least 8 characters and at most 72 bytes.' }, { status: 400 });
  const hash = type === 'PASSWORD_RESET' ? await bcrypt.hash(password, 12) : null;
  const prisma = getPrisma();
  const ok = await prisma.$transaction(async tx => {
    const record = await tx.accountToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.type !== type || record.usedAt || record.expiresAt <= new Date() || !record.email) return false;
    const account = await tx.user.findUnique({ where: { id: record.userId }, select: { email: true } });
    if (!account || account.email !== record.email) return false;
    const consumed = await tx.accountToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (consumed.count !== 1) return false;
    await tx.user.update({ where: { id: record.userId }, data: type === 'PASSWORD_RESET' ? { password: hash!, sessionVersion: { increment: 1 } } : { emailVerifiedAt: new Date() } });
    if (type === 'PASSWORD_RESET') await tx.accountToken.updateMany({ where: { userId: record.userId, type: 'PASSWORD_RESET', usedAt: null }, data: { usedAt: new Date() } });
    return true;
  });
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Invalid or expired link.' }, { status: 400 });
}
