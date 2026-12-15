-- DropIndex
DROP INDEX "CentreOpeningBalance_effectiveOn_key";

-- AlterTable
ALTER TABLE "CentreOpeningBalance" ADD COLUMN     "account" TEXT NOT NULL DEFAULT 'TOTAL';

-- CreateIndex
CREATE UNIQUE INDEX "CentreOpeningBalance_effectiveOn_account_key" ON "CentreOpeningBalance"("effectiveOn", "account");

