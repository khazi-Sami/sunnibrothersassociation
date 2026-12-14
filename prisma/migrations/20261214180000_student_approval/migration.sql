CREATE TYPE "StudentAccountStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'SUSPENDED');
ALTER TABLE "User" ADD COLUMN "studentStatus" "StudentAccountStatus" NOT NULL DEFAULT 'ACTIVE', ADD COLUMN "studentNumber" TEXT, ADD COLUMN "approvedById" TEXT, ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "rejectionReason" TEXT;
UPDATE "User" SET "studentStatus" = 'SUSPENDED' WHERE "role" = 'STUDENT' AND "isActive" = false;
CREATE UNIQUE INDEX "User_studentNumber_key" ON "User"("studentNumber");
CREATE TABLE "StudentStatusHistory" ("id" TEXT NOT NULL, "studentId" TEXT NOT NULL, "actorId" TEXT NOT NULL, "fromStatus" "StudentAccountStatus" NOT NULL, "toStatus" "StudentAccountStatus" NOT NULL, "reason" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "StudentStatusHistory_pkey" PRIMARY KEY ("id"));
CREATE INDEX "StudentStatusHistory_studentId_createdAt_idx" ON "StudentStatusHistory"("studentId", "createdAt");
