/** The join destination is available to enrolled students only during a live class. */
export function mayRevealMeetUrl(isManager: boolean, isEnrolled: boolean, status: string): boolean {
  return isManager || (isEnrolled && status === "LIVE");
}
