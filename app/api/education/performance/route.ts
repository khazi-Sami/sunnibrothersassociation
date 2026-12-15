import { NextResponse } from "next/server";
import { Client } from "pg";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma, prismaInitializationMs } from "@/lib/prisma";

let firstInvocation = true;
const directHost = "ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech";

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "feat/student-registration-approval")
    return new NextResponse(null, { status: 404 });
  const user = await getCurrentDatabaseUser();
  if (user?.role !== "ADMIN") return new NextResponse(null, { status: 403 });
  const direct = process.env.DIRECT_URL;
  const pooled = process.env.DATABASE_URL;
  function verified(value: string | undefined, host: string) {
    try { const url = new URL(value || ""); return url.hostname === host && url.pathname === "/neondb"; }
    catch { return false; }
  }
  if (!verified(direct, directHost) || !verified(pooled, pooledHost))
    return new NextResponse(null, { status: 503 });

  const first = firstInvocation;
  firstInvocation = false;
  async function measure<T>(operation: () => Promise<T>) {
    const start = performance.now();
    await operation();
    return Math.round((performance.now() - start) * 100) / 100;
  }
  async function connections(connectionString: string) {
    const samples = [];
    for (let i = 0; i < 2; i++) {
      const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
      try {
        const connectMs = await measure(() => client.connect());
        const queryMs = await measure(() => client.query("SELECT 1"));
        samples.push({ connectMs, queryMs });
      } finally { await client.end().catch(() => undefined); }
    }
    return samples;
  }
  const prisma = getPrisma();
  const prismaQueryMs = await measure(() => prisma.$queryRaw`SELECT 1`);
  const [directSamples, pooledSamples] = await Promise.all([connections(direct!), connections(pooled!)]);
  return NextResponse.json({
    region: process.env.VERCEL_REGION || "unknown",
    firstModuleInvocation: first,
    prismaInitializationMs: prismaInitializationMs(),
    prismaQueryMs,
    direct: directSamples,
    pooled: pooledSamples,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
