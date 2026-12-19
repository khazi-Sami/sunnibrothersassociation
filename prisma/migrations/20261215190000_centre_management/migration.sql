-- CreateEnum
CREATE TYPE "CentreStaffStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'LEAVE', 'HOLIDAY', 'UNMARKED');

-- AlterTable
ALTER TABLE "FinanceTransaction" ADD COLUMN     "paymentAccount" TEXT,
ADD COLUMN     "sourceKey" TEXT;

-- CreateTable
CREATE TABLE "CentreAcademicYear" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,

    CONSTRAINT "CentreAcademicYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreGrade" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CentreGrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreEnrollment" (
    "isAdmission" BOOLEAN NOT NULL DEFAULT true,
    "id" TEXT NOT NULL,
    "yearId" TEXT NOT NULL,
    "gradeId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,

    CONSTRAINT "CentreEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreStaffAssignment" (
    "id" TEXT NOT NULL,
    "yearId" TEXT NOT NULL,
    "gradeId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,

    CONSTRAINT "CentreStaffAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreStudentAttendance" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'UNMARKED',
    "remarks" TEXT,
    "markedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CentreStudentAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreStaffAttendance" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "status" "CentreStaffStatus" NOT NULL DEFAULT 'UNMARKED',
    "checkIn" TIMESTAMP(3),
    "checkOut" TIMESTAMP(3),
    "remarks" TEXT,
    "markedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CentreStaffAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreFeePlan" (
    "id" TEXT NOT NULL,
    "yearId" TEXT NOT NULL,
    "gradeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "CentreFeePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreInstallment" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "CentreInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreFeeAssignment" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "installmentId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "concession" INTEGER NOT NULL DEFAULT 0,
    "concessionReason" TEXT,

    CONSTRAINT "CentreFeeAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentrePayment" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "receiptNo" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "reference" TEXT,
    "paidOn" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentrePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentrePaymentReversal" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedOn" DATE NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentrePaymentReversal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreOpeningBalance" (
    "id" TEXT NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "evidence" TEXT NOT NULL,
    "verifiedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreOpeningBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreReport" (
    "id" TEXT NOT NULL,
    "yearId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CentreReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreReportVersion" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "preparedById" TEXT NOT NULL,
    "correctionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,

    CONSTRAINT "CentreReportVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CentreAcademicYear_name_key" ON "CentreAcademicYear"("name");

-- CreateIndex
CREATE UNIQUE INDEX "CentreGrade_name_key" ON "CentreGrade"("name");

-- CreateIndex
CREATE INDEX "CentreEnrollment_yearId_gradeId_startsOn_endsOn_idx" ON "CentreEnrollment"("yearId", "gradeId", "startsOn", "endsOn");

-- CreateIndex
CREATE UNIQUE INDEX "CentreEnrollment_studentId_yearId_startsOn_key" ON "CentreEnrollment"("studentId", "yearId", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "CentreStaffAssignment_yearId_gradeId_teacherId_key" ON "CentreStaffAssignment"("yearId", "gradeId", "teacherId");

-- CreateIndex
CREATE INDEX "CentreStudentAttendance_day_status_idx" ON "CentreStudentAttendance"("day", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CentreStudentAttendance_enrollmentId_day_key" ON "CentreStudentAttendance"("enrollmentId", "day");

-- CreateIndex
CREATE INDEX "CentreStaffAttendance_day_status_idx" ON "CentreStaffAttendance"("day", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CentreStaffAttendance_staffId_day_key" ON "CentreStaffAttendance"("staffId", "day");

-- CreateIndex
CREATE INDEX "CentreAudit_entityType_entityId_createdAt_idx" ON "CentreAudit"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CentreFeePlan_yearId_gradeId_key" ON "CentreFeePlan"("yearId", "gradeId");

-- CreateIndex
CREATE UNIQUE INDEX "CentreInstallment_planId_sortOrder_key" ON "CentreInstallment"("planId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CentreFeeAssignment_enrollmentId_installmentId_key" ON "CentreFeeAssignment"("enrollmentId", "installmentId");

-- CreateIndex
CREATE UNIQUE INDEX "CentrePayment_requestKey_key" ON "CentrePayment"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "CentrePayment_receiptNo_key" ON "CentrePayment"("receiptNo");

-- CreateIndex
CREATE INDEX "CentrePayment_assignmentId_paidOn_idx" ON "CentrePayment"("assignmentId", "paidOn");

-- CreateIndex
CREATE INDEX "CentrePayment_paidOn_idx" ON "CentrePayment"("paidOn");

-- CreateIndex
CREATE UNIQUE INDEX "CentrePaymentReversal_paymentId_key" ON "CentrePaymentReversal"("paymentId");

-- CreateIndex
CREATE INDEX "CentrePaymentReversal_reversedOn_idx" ON "CentrePaymentReversal"("reversedOn");

-- CreateIndex
CREATE UNIQUE INDEX "CentreOpeningBalance_effectiveOn_key" ON "CentreOpeningBalance"("effectiveOn");

-- CreateIndex
CREATE UNIQUE INDEX "CentreReport_yearId_day_key" ON "CentreReport"("yearId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "CentreReportVersion_reportId_version_key" ON "CentreReportVersion"("reportId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransaction_sourceKey_key" ON "FinanceTransaction"("sourceKey");

-- AddForeignKey
ALTER TABLE "CentreEnrollment" ADD CONSTRAINT "CentreEnrollment_yearId_fkey" FOREIGN KEY ("yearId") REFERENCES "CentreAcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreEnrollment" ADD CONSTRAINT "CentreEnrollment_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "CentreGrade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreEnrollment" ADD CONSTRAINT "CentreEnrollment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreStaffAssignment" ADD CONSTRAINT "CentreStaffAssignment_yearId_fkey" FOREIGN KEY ("yearId") REFERENCES "CentreAcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreStaffAssignment" ADD CONSTRAINT "CentreStaffAssignment_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "CentreGrade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreStaffAssignment" ADD CONSTRAINT "CentreStaffAssignment_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreStudentAttendance" ADD CONSTRAINT "CentreStudentAttendance_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "CentreEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreStaffAttendance" ADD CONSTRAINT "CentreStaffAttendance_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreFeePlan" ADD CONSTRAINT "CentreFeePlan_yearId_fkey" FOREIGN KEY ("yearId") REFERENCES "CentreAcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreFeePlan" ADD CONSTRAINT "CentreFeePlan_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "CentreGrade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreInstallment" ADD CONSTRAINT "CentreInstallment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CentreFeePlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreFeeAssignment" ADD CONSTRAINT "CentreFeeAssignment_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "CentreEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreFeeAssignment" ADD CONSTRAINT "CentreFeeAssignment_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "CentreInstallment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentrePayment" ADD CONSTRAINT "CentrePayment_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CentreFeeAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentrePaymentReversal" ADD CONSTRAINT "CentrePaymentReversal_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "CentrePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreReport" ADD CONSTRAINT "CentreReport_yearId_fkey" FOREIGN KEY ("yearId") REFERENCES "CentreAcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreReportVersion" ADD CONSTRAINT "CentreReportVersion_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "CentreReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

