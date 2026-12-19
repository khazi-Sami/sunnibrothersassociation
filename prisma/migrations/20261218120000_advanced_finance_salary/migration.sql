ALTER TABLE "FinanceTransaction"
ADD COLUMN "correctionOfId" TEXT,
ADD COLUMN "correctionReason" TEXT;

ALTER TABLE "FinanceTransaction"
ADD CONSTRAINT "FinanceTransaction_correctionOfId_fkey"
FOREIGN KEY ("correctionOfId") REFERENCES "FinanceTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "FinanceTransaction_correctionOfId_idx" ON "FinanceTransaction"("correctionOfId");

CREATE TABLE "TeacherSalaryDisbursement" (
  "id" TEXT NOT NULL,
  "salaryId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "account" TEXT NOT NULL,
  "paidOn" DATE NOT NULL,
  "reference" TEXT,
  "ledgerTransactionId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeacherSalaryDisbursement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeacherSalaryDisbursement_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "TeacherSalaryDisbursement_account_check" CHECK ("account" IN ('CASH', 'BANK', 'OTHER'))
);

CREATE TABLE "TeacherSalaryReconciliation" (
  "id" TEXT NOT NULL,
  "salaryId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "ledgerTransactionId" TEXT,
  "requestKey" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeacherSalaryReconciliation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeacherSalaryReconciliation_amount_check" CHECK ("amount" > 0)
);

CREATE TABLE "TeacherSalaryReversal" (
  "id" TEXT NOT NULL,
  "disbursementId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "ledgerTransactionId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "reversedOn" DATE NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeacherSalaryReversal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeacherSalaryDisbursement_requestKey_key" ON "TeacherSalaryDisbursement"("requestKey");
CREATE UNIQUE INDEX "TeacherSalaryDisbursement_ledgerTransactionId_key" ON "TeacherSalaryDisbursement"("ledgerTransactionId");
CREATE INDEX "TeacherSalaryDisbursement_salaryId_paidOn_idx" ON "TeacherSalaryDisbursement"("salaryId", "paidOn");
CREATE UNIQUE INDEX "TeacherSalaryReconciliation_requestKey_key" ON "TeacherSalaryReconciliation"("requestKey");
CREATE INDEX "TeacherSalaryReconciliation_salaryId_createdAt_idx" ON "TeacherSalaryReconciliation"("salaryId", "createdAt");
CREATE INDEX "TeacherSalaryReconciliation_ledgerTransactionId_idx" ON "TeacherSalaryReconciliation"("ledgerTransactionId");
CREATE UNIQUE INDEX "TeacherSalaryReversal_disbursementId_key" ON "TeacherSalaryReversal"("disbursementId");
CREATE UNIQUE INDEX "TeacherSalaryReversal_requestKey_key" ON "TeacherSalaryReversal"("requestKey");
CREATE UNIQUE INDEX "TeacherSalaryReversal_ledgerTransactionId_key" ON "TeacherSalaryReversal"("ledgerTransactionId");

ALTER TABLE "TeacherSalaryDisbursement"
ADD CONSTRAINT "TeacherSalaryDisbursement_salaryId_fkey"
FOREIGN KEY ("salaryId") REFERENCES "TeacherSalaryPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "TeacherSalaryDisbursement_ledgerTransactionId_fkey"
FOREIGN KEY ("ledgerTransactionId") REFERENCES "FinanceTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TeacherSalaryReconciliation"
ADD CONSTRAINT "TeacherSalaryReconciliation_salaryId_fkey"
FOREIGN KEY ("salaryId") REFERENCES "TeacherSalaryPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "TeacherSalaryReconciliation_ledgerTransactionId_fkey"
FOREIGN KEY ("ledgerTransactionId") REFERENCES "FinanceTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TeacherSalaryReversal"
ADD CONSTRAINT "TeacherSalaryReversal_disbursementId_fkey"
FOREIGN KEY ("disbursementId") REFERENCES "TeacherSalaryDisbursement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "TeacherSalaryReversal_ledgerTransactionId_fkey"
FOREIGN KEY ("ledgerTransactionId") REFERENCES "FinanceTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
