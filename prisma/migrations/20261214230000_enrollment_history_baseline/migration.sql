-- Existing active enrollments are the only historical evidence available.
-- The original actor and any previous removals are unknown.
INSERT INTO "EnrollmentHistory" ("id", "studentId", "courseId", "actorId", "action", "createdAt")
SELECT 'baseline-' || "id", "studentId", "courseId", 'system', 'EXISTING_ENROLLMENT', "createdAt"
FROM "Enrollment"
ON CONFLICT ("id") DO NOTHING;
