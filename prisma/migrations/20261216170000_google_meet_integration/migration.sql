CREATE TYPE "GoogleMeetConnectionStatus" AS ENUM ('CONNECTED', 'REAUTH_REQUIRED');
CREATE TYPE "GoogleMeetOperationStatus" AS ENUM ('CREATING', 'SPACE_READY', 'COMPLETED', 'FAILED', 'UNKNOWN');
CREATE TYPE "RecurrenceFrequency" AS ENUM ('NONE', 'DAILY', 'WEEKLY');

CREATE TABLE "ClassSeries" (
    "id" TEXT NOT NULL,
    "requestKey" TEXT,
    "inputHash" TEXT,
    "teacherId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "frequency" "RecurrenceFrequency" NOT NULL DEFAULT 'NONE',
    "weekdays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClassSeries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GoogleMeetConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "googleEmail" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT NOT NULL,
    "status" "GoogleMeetConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleMeetConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GoogleMeetOperation" (
    "id" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "status" "GoogleMeetOperationStatus" NOT NULL DEFAULT 'CREATING',
    "googleSpaceName" TEXT,
    "meetingUri" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleMeetOperation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Class"
    ADD COLUMN "googleSpaceName" TEXT,
    ADD COLUMN "googleConferenceEndedAt" TIMESTAMP(3),
    ADD COLUMN "seriesId" TEXT,
    ADD COLUMN "seriesIndex" INTEGER;

CREATE UNIQUE INDEX "ClassSeries_requestKey_key" ON "ClassSeries"("requestKey");
CREATE INDEX "ClassSeries_teacherId_startsAt_idx" ON "ClassSeries"("teacherId", "startsAt");
CREATE INDEX "ClassSeries_courseId_startsAt_idx" ON "ClassSeries"("courseId", "startsAt");
CREATE UNIQUE INDEX "GoogleMeetConnection_userId_key" ON "GoogleMeetConnection"("userId");
CREATE UNIQUE INDEX "GoogleMeetOperation_classId_key" ON "GoogleMeetOperation"("classId");
CREATE INDEX "GoogleMeetOperation_teacherId_status_updatedAt_idx" ON "GoogleMeetOperation"("teacherId", "status", "updatedAt");
CREATE INDEX "Class_seriesId_scheduledAt_idx" ON "Class"("seriesId", "scheduledAt");
CREATE UNIQUE INDEX "Class_seriesId_seriesIndex_key" ON "Class"("seriesId", "seriesIndex");

ALTER TABLE "ClassSeries" ADD CONSTRAINT "ClassSeries_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClassSeries" ADD CONSTRAINT "ClassSeries_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoogleMeetConnection" ADD CONSTRAINT "GoogleMeetConnection_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Class" ADD CONSTRAINT "Class_seriesId_fkey"
    FOREIGN KEY ("seriesId") REFERENCES "ClassSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
