CREATE TABLE "TutorialProgress" (
  "studentId" TEXT NOT NULL,
  "recordingId" TEXT NOT NULL,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TutorialProgress_pkey" PRIMARY KEY ("studentId", "recordingId"),
  CONSTRAINT "TutorialProgress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TutorialProgress_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "Recording"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TutorialProgress_studentId_updatedAt_idx" ON "TutorialProgress"("studentId", "updatedAt");
