import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaInitializationMs?: number };
let pool: Pool | undefined;

export function prismaInitializationMs() {
  return globalForPrisma.prismaInitializationMs ?? null;
}

export function getPrisma() {
  // Generic preview variables still include production credentials. Only this
  // release branch may reach the verified, independent Neon preview endpoint.
  if (process.env.VERCEL_ENV === "preview") {
    let previewUrl: URL | undefined;
    try { previewUrl = new URL(process.env.DATABASE_URL || ""); } catch { /* deny below */ }
    const verifiedHosts = [
      "ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech",
      "ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech",
    ];
    if (process.env.VERCEL_GIT_COMMIT_REF !== "feat/student-registration-approval" ||
        !previewUrl || !verifiedHosts.includes(previewUrl.hostname) || previewUrl.pathname !== "/neondb") {
      throw new Error("Database access is disabled in preview without the verified isolated database.");
    }
  }
  if (globalForPrisma.prisma) return globalForPrisma.prisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const started = performance.now();
  pool ??= new Pool({ connectionString, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
  const adapter = new PrismaPg(pool);

  const prisma = new PrismaClient({
    adapter,
    log: ["error", "warn"],
  });

  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaInitializationMs = Math.round((performance.now() - started) * 100) / 100;

  return prisma;
}
