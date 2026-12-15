-- CreateTable
CREATE TABLE "CentreConcession" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreConcession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CentreConcession_assignmentId_effectiveOn_revision_idx" ON "CentreConcession"("assignmentId", "effectiveOn", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "CentreConcession_assignmentId_revision_key" ON "CentreConcession"("assignmentId", "revision");

-- AddForeignKey
ALTER TABLE "CentreConcession" ADD CONSTRAINT "CentreConcession_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CentreFeeAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

