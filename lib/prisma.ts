import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
let pool: Pool | undefined;

export function getPrisma() {
  // Preview and production currently share Vercel database variables. Deny
  // preview connections until a separate database is provisioned and reviewed.
  if (process.env.VERCEL_ENV === "preview") {
    throw new Error("Database access is disabled in preview until an isolated preview database is configured and reviewed.");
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
