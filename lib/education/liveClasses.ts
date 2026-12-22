import type { ClassStatus } from "@prisma/client";

export function computeClassStatus(
  scheduledAt: Date,
  durationMinutes: number,
  storedStatus: ClassStatus
): ClassStatus {
  // Classroom completion is teacher-controlled; scheduled duration is advisory.
  void scheduledAt;
  void durationMinutes;
  return storedStatus;
}

export async function autoExpireClassIfNeeded(classId: string): Promise<void> {
  // Kept for existing callers. Reading a class must never change its status.
  void classId;
}
