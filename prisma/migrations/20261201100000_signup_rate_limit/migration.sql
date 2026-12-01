CREATE TABLE "SignupRateLimit" (
  "key" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SignupRateLimit_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "SignupRateLimit_expiresAt_idx" ON "SignupRateLimit"("expiresAt");
