import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
let pool: Pool | undefined;

export function getPrisma() {
  // Generic preview variables still include production credentials. Only this
  // release branch may reach the verified, independent Neon preview endpoint.
  if (process.env.VERCEL_ENV === "preview") {
    let previewHost: string | undefined;
    try { previewHost = new URL(process.env.DATABASE_URL || "").hostname; } catch { /* deny below */ }
    if (process.env.VERCEL_GIT_COMMIT_REF !== "feat/student-registration-approval" ||
        previewHost !== "ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech") {
      throw new Error("Database access is disabled in preview without the verified isolated database.");
    }
  }
  if (globalForPrisma.prisma) return globalForPrisma.prisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  pool ??= new Pool({ connectionString });
  const adapter = new PrismaPg(pool);

  const prisma = new PrismaClient({
    adapter,
    log: ["error", "warn"],
  });

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
  }

  return prisma;
}
