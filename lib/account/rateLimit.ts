import { createHash } from 'node:crypto';
import { getPrisma } from '@/lib/prisma';

export async function accountRateLimit(req: Request, scope: string, limit: number): Promise<boolean> {
  const ip = process.env.VERCEL ? req.headers.get('x-real-ip') : null;
  if (process.env.NODE_ENV === 'production' && (!process.env.VERCEL || !ip)) return false;
  const key = createHash('sha256').update(`account:${scope}:${ip || 'local'}`).digest('hex');
  const [row] = await getPrisma().$queryRaw<{ attempts: number }[]>`INSERT INTO "SignupRateLimit" ("key", "attempts", "expiresAt") VALUES (${key}, 1, NOW() + INTERVAL '15 minutes') ON CONFLICT ("key") DO UPDATE SET "attempts" = CASE WHEN "SignupRateLimit"."expiresAt" <= NOW() THEN 1 ELSE "SignupRateLimit"."attempts" + 1 END, "expiresAt" = CASE WHEN "SignupRateLimit"."expiresAt" <= NOW() THEN NOW() + INTERVAL '15 minutes' ELSE "SignupRateLimit"."expiresAt" END RETURNING "attempts"`;
  return row.attempts <= limit;
}
