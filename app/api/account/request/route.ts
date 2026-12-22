import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { emailConfigured, sendAccountEmail } from "@/lib/account/email";
import { accountRateLimit } from "@/lib/account/rateLimit";

export async function POST(req: Request) {
  if (!emailConfigured()) return NextResponse.json({ error: "Email delivery is not configured. Contact the academy administrator." }, { status: 503 });
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const type = body?.type;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !['PASSWORD_RESET','EMAIL_VERIFICATION'].includes(type)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  if (!await accountRateLimit(req, 'email-request', 20)) return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429 });
  const emailScope = createHash('sha256').update(email).digest('hex');
  if (!await accountRateLimit(req, `email-${emailScope}`, 3)) return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429 });
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, emailVerifiedAt: true } });
  if (user && (type !== 'EMAIL_VERIFICATION' || !user.emailVerifiedAt)) {
    try { await sendAccountEmail(user, type); } catch { console.error('Account email delivery failed'); }
  }
  return NextResponse.json({ message: 'If an eligible account exists, delivery will be attempted. Contact the academy if no email arrives.' });
}
