export function automaticMeetAllowed(environment: { VERCEL_ENV?: string; GOOGLE_MEET_AUTOMATIC_ENABLED?: string }) {
  return environment.VERCEL_ENV !== "production" || environment.GOOGLE_MEET_AUTOMATIC_ENABLED === "1";
}
