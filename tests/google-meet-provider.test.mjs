import assert from "node:assert/strict";
import test from "node:test";
import { createMeetSpaceWithToken, endMeetConferenceWithToken, GoogleMeetError } from "../lib/googleMeetProvider.ts";

test("creates a Google Meet space and accepts only a canonical Meet URL", async () => {
  let request;
  const space = await createMeetSpaceWithToken("test-access-token", async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ name: "spaces/aBc_123", meetingUri: "https://meet.google.com/abc-defg-hij" }), { status: 200 });
  });
  assert.deepEqual(space, { name: "spaces/aBc_123", meetingUri: "https://meet.google.com/abc-defg-hij" });
  assert.equal(request.url, "https://meet.googleapis.com/v2/spaces");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, "Bearer test-access-token");
  assert.equal(request.init.body, "{}");
});

test("retries an explicit rate limit with bounded backoff", async () => {
  let calls = 0;
  const waits = [];
  const space = await createMeetSpaceWithToken("token", async () => {
    calls += 1;
    return calls === 1 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify({ name: "spaces/one", meetingUri: "https://meet.google.com/abc-defg-hij" }), { status: 200 });
  }, async milliseconds => waits.push(milliseconds));
  assert.equal(calls, 2);
  assert.deepEqual(waits, [300]);
  assert.equal(space.name, "spaces/one");
});

test("marks interrupted and server-error creates as uncertain", async () => {
  await assert.rejects(() => createMeetSpaceWithToken("token", async () => { throw new Error("socket closed"); }), (error) => error instanceof GoogleMeetError && error.uncertain && error.code === "GOOGLE_CREATE_OUTCOME_UNKNOWN");
  await assert.rejects(() => createMeetSpaceWithToken("token", async () => new Response("{}", { status: 503 })), (error) => error instanceof GoogleMeetError && error.uncertain && error.httpStatus === 503);
});

test("does not accept an unexpected URL or silently retry a rejected request", async () => {
  let calls = 0;
  await assert.rejects(() => createMeetSpaceWithToken("token", async () => {
    calls += 1;
    return new Response(JSON.stringify({ name: "spaces/one", meetingUri: "https://attacker.example/abc-defg-hij" }), { status: 200 });
  }), (error) => error instanceof GoogleMeetError && error.code === "GOOGLE_SPACE_CREATE_REJECTED");
  assert.equal(calls, 1);
  await assert.rejects(() => createMeetSpaceWithToken("token", async () => new Response("{}", { status: 401 })), (error) => error instanceof GoogleMeetError && error.code === "GOOGLE_RECONNECT_REQUIRED");
});

test("ends only a validated conference resource and does not claim success on API errors", async () => {
  let request;
  await endMeetConferenceWithToken("access", "spaces/aBc_123", async (url, init) => {
    request = { url, init };
    return new Response("{}", { status: 200 });
  });
  assert.equal(request.url, "https://meet.googleapis.com/v2/spaces/aBc_123:endActiveConference");
  assert.equal(request.init.method, "POST");
  assert.equal("body" in request.init, false);
  await assert.rejects(() => endMeetConferenceWithToken("access", "https://meet.google.com/abc-defg-hij", async () => new Response("{}", { status: 200 })), (error) => error instanceof GoogleMeetError && error.code === "GOOGLE_SPACE_NAME_INVALID");
  await assert.rejects(() => endMeetConferenceWithToken("access", "spaces/aBc_123", async () => new Response("{}", { status: 409 })), (error) => error instanceof GoogleMeetError && error.code === "NO_ACTIVE_CONFERENCE");
});
