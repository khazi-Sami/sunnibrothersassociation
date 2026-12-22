ALTER TABLE "CentreEnrollment" ADD COLUMN "endReason" TEXT;

CREATE TABLE "AdminImportBatch" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEWED',
    "totalRows" INTEGER NOT NULL,
    "validRows" INTEGER NOT NULL,
    "errorRows" INTEGER NOT NULL,
    "committedRows" INTEGER NOT NULL DEFAULT 0,
    "rowErrors" JSONB NOT NULL DEFAULT '[]',
  "plan" JSONB,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),

    CONSTRAINT "AdminImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminImportBatch_kind_sourceHash_key" ON "AdminImportBatch"("kind", "sourceHash");
CREATE INDEX "AdminImportBatch_createdAt_idx" ON "AdminImportBatch"("createdAt");
CREATE INDEX "AdminImportBatch_createdById_createdAt_idx" ON "AdminImportBatch"("createdById", "createdAt");
