import { createHash, randomBytes } from "node:crypto";
import type { AccountTokenType } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

export function hashToken(token: string) { return createHash("sha256").update(token).digest("hex"); }
export function emailConfigured() { return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.ACCOUNT_EMAIL_BASE_URL); }
export async function sendAccountEmail(user: { id: string; email: string }, type: AccountTokenType) {
  if (!emailConfigured()) throw new Error("Email delivery is not configured");
  const origin = new URL(process.env.ACCOUNT_EMAIL_BASE_URL!);
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) throw new Error("Invalid account email base URL");
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Invalid account email base URL");
  const token = randomBytes(32).toString("base64url");
  const prisma = getPrisma();
  const stored = await prisma.accountToken.create({ data: { userId: user.id, tokenHash: hashToken(token), email: user.email, type, expiresAt: new Date(Date.now() + (type === "PASSWORD_RESET" ? 30 : 1440) * 60_000) } });
  const link = new URL('/account-action', origin); link.hash = new URLSearchParams({ token, type }).toString();
  try {
    const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [user.email], subject: type === 'PASSWORD_RESET' ? 'Reset your academy password' : 'Verify your academy email', text: `Use this link to ${type === 'PASSWORD_RESET' ? 'reset your password' : 'verify your email'}: ${link.toString()}\nIf you did not request this, ignore this email.` }) });
    if (!response.ok) throw new Error('Email provider rejected the request');
  } catch (error) { await prisma.accountToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }); throw error; }
}
