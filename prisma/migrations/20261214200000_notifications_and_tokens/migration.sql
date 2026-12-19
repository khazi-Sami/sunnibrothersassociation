CREATE TYPE "AccountTokenType" AS ENUM ('PASSWORD_RESET', 'EMAIL_VERIFICATION');
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
CREATE TABLE "StudentNotification" ("id" TEXT NOT NULL, "studentId" TEXT NOT NULL, "type" TEXT NOT NULL, "title" TEXT NOT NULL, "message" TEXT NOT NULL, "isRead" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "StudentNotification_pkey" PRIMARY KEY ("id"));
CREATE INDEX "StudentNotification_studentId_isRead_createdAt_idx" ON "StudentNotification"("studentId", "isRead", "createdAt");
CREATE TABLE "EnrollmentHistory" ("id" TEXT NOT NULL, "studentId" TEXT NOT NULL, "courseId" TEXT NOT NULL, "actorId" TEXT NOT NULL, "action" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "EnrollmentHistory_pkey" PRIMARY KEY ("id"));
CREATE INDEX "EnrollmentHistory_studentId_createdAt_idx" ON "EnrollmentHistory"("studentId", "createdAt");
CREATE TABLE "AccountToken" ("id" TEXT NOT NULL, "userId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL, "type" "AccountTokenType" NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL, "usedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "AccountToken_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "AccountToken_tokenHash_key" ON "AccountToken"("tokenHash");
CREATE INDEX "AccountToken_userId_type_idx" ON "AccountToken"("userId", "type");
