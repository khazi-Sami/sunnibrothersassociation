export class GoogleMeetError extends Error {
  constructor(public readonly code: string, message: string, public readonly uncertain = false, public readonly httpStatus?: number) {
    super(message);
    this.name = "GoogleMeetError";
  }
}

export type MeetSpace = { name: string; meetingUri: string };
type Fetcher = typeof fetch;
type Sleeper = (milliseconds: number) => Promise<void>;

function validMeetingUri(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try { const url = new URL(value); return url.protocol === "https:" && url.hostname === "meet.google.com" && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(url.pathname); } catch { return false; }
}

export async function createMeetSpaceWithToken(accessToken: string, fetcher: Fetcher = fetch, sleep: Sleeper = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))): Promise<MeetSpace> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response: Response;
    try {
      response = await fetcher("https://meet.googleapis.com/v2/spaces", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(12000) });
    } catch {
      throw new GoogleMeetError("GOOGLE_CREATE_OUTCOME_UNKNOWN", "Google’s response was interrupted. Retry the same class request to recover its saved meeting link.", true);
    }
    const result = await response.json().catch(() => ({})) as { name?: unknown; meetingUri?: unknown };
    if (response.ok && typeof result.name === "string" && /^spaces\/[A-Za-z0-9_-]+$/.test(result.name) && validMeetingUri(result.meetingUri)) {
      return { name: result.name, meetingUri: result.meetingUri };
    }
    if (response.status === 429 && attempt < 2) {
      await sleep(300 * (attempt + 1));
      continue;
    }
    const uncertain = response.status >= 500;
    if (uncertain) throw new GoogleMeetError("GOOGLE_CREATE_OUTCOME_UNKNOWN", "Google’s response was interrupted. Retry the same class request to recover its saved meeting link.", true, response.status);
    const code = response.status === 401 ? "GOOGLE_RECONNECT_REQUIRED" : response.status === 403 ? "GOOGLE_API_ACCESS_DENIED" : response.status === 429 ? "GOOGLE_RATE_LIMITED" : "GOOGLE_SPACE_CREATE_REJECTED";
    const message = response.status === 401 ? "Reconnect the Google account before creating a meeting." : response.status === 403 ? "Google Meet API access was denied. Check the project API and OAuth scope configuration." : response.status === 429 ? "Google Meet is receiving too many requests. Wait briefly, then retry." : "Google could not create the meeting space.";
    throw new GoogleMeetError(code, message, false, response.status);
  }
  throw new GoogleMeetError("GOOGLE_RATE_LIMITED", "Google Meet is receiving too many requests. Wait briefly, then retry.", false, 429);
}

export async function endMeetConferenceWithToken(accessToken: string, spaceName: string, fetcher: Fetcher = fetch) {
  const match = /^spaces\/([A-Za-z0-9_-]+)$/.exec(spaceName);
  if (!match) throw new GoogleMeetError("GOOGLE_SPACE_NAME_INVALID", "The saved Google Meet space cannot be ended through the API.");
  let response: Response;
  try {
    response = await fetcher(`https://meet.googleapis.com/v2/spaces/${encodeURIComponent(match[1])}:endActiveConference`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new GoogleMeetError("GOOGLE_END_OUTCOME_UNKNOWN", "Google’s response was interrupted. Check the Meet conference status before retrying.", true);
  }
  if (response.status === 401) throw new GoogleMeetError("GOOGLE_RECONNECT_REQUIRED", "Reconnect the Google account before ending the meeting.", false, 401);
  if (!response.ok) {
    const status = response.status === 404 || response.status === 409 ? "NO_ACTIVE_CONFERENCE" : response.status === 403 ? "GOOGLE_API_ACCESS_DENIED" : "GOOGLE_END_FAILED";
    const message = response.status === 404 || response.status === 409 ? "Google reports that this meeting has no active conference to end." : response.status === 403 ? "Google Meet did not authorize ending this conference." : "Google could not end the conference. The SBA classroom is still open.";
    throw new GoogleMeetError(status, message, false, response.status);
  }
}
