# Google Meet tuition

SBA login remains the authority for teachers and students. Google authorization is an optional, separate connection used by the server to create a Meet space. Students join only after the SBA API checks that their account is active, enrolled, assigned when relevant, and the SBA classroom is open.

## Teacher workflow

- Select Google Meet and choose a course, class topic and duration (45 minutes by default).
- Start now creates one Google Meet space, saves its URI and Google space resource name, creates the SBA classroom in the existing transactional scheduling flow, and opens Meet in a new tab for the host.
- Scheduling a Google Meet class does not create a space. The teacher's connected account creates one when the class is started.
- Pasting an existing Google Meet URL remains supported. When a manual link is used, SBA cannot end the provider conference through the API.
- A created meeting space is not an active conference. The host must join in Meet to start the external call. SBA displays its classroom status separately from Google conference status.
- The host or an authorized SBA teacher can end the SBA classroom. Ending the actual Google conference is a separate explicit action, available for spaces created by the connected integration. Cancelling a class never ends an external conference.
- Students see their scheduled and open SBA classes, a countdown, teacher and class topic, cancellation notices, a Join Meeting action and a return link to Education. Clicking Join Meeting records application-level join evidence only; it does not prove entry or time spent in Meet.

## OAuth and token handling

The integration uses Google's OAuth authorization-code flow with `state`, PKCE S256, a short-lived HttpOnly/SameSite cookie bound to the SBA user, and the minimum Meet space scope. The identity scopes `openid email` are used only to display the connected account. Access and refresh tokens never go to the browser. SBA stores only an AES-256-GCM encrypted refresh token in PostgreSQL; access tokens are cached in server memory until shortly before expiry. A reconnect is required after revoked/expired access.

Create and end calls use the official Meet REST API. The create and end endpoints both accept `meetings.space.created`. The create body is empty; the response `meetingUri` and `name` are saved. The `meetingCode` is not stored. Google requests run outside the database transaction. A durable per-class operation record reuses a known link after a retry; a timeout or server error is marked as an uncertain outcome and requires recovery rather than an automatic second `spaces.create` call. Explicit 429 responses receive at most two short retries.

## Occurrence-based scheduling

One-time classes remain single class records. Daily and selected-weekday schedules are expanded into individual scheduled `Class` occurrences within one transaction. The transaction validates active course membership, teacher ownership and all occurrence conflicts, then inserts notifications with the occurrences. The series supports editing one occurrence or that occurrence and future scheduled occurrences, and cancelling one occurrence or future scheduled occurrences. Active occurrences are excluded from a future cancellation. Recurrence is limited to one year and 100 occurrences per request. All recurrence dates use Asia/Kolkata; stored timestamps are UTC instants.

## Google free-account constraints

The UI warns if a class has more than 100 total participants (teacher included), or if a meeting with three or more participants is longer than 60 minutes. Google documents a 100-person limit for personal accounts and a 60-minute limit for meetings with three or more participants when there is no Meet subscription. One-to-one calls may run longer. Recording is not enabled and SBA does not require a media server or paid hosting.

Google's current Meet API Node.js quickstart lists a Google Workspace account with Meet enabled as a prerequisite. The API's current public docs do not establish that every personal Google account can create API-managed spaces. Treat a personal account as unverified until a real preview account completes OAuth and a real `spaces.create` call. Manual Meet URL entry remains available if a specific account/API combination is unsupported.

## Google Cloud setup for the isolated preview

1. Create a dedicated Google Cloud project for testing. Do not reuse a production OAuth project.
2. Enable **Google Meet API** for that project.
3. Open **Google Auth Platform** and configure the consent screen. Use External audience for accounts outside a Workspace organization. Enter the real SBA app name and support contact, and add the required privacy/policy links before public release.
4. Under **Data Access**, add only `openid`, `email`, and `https://www.googleapis.com/auth/meetings.space.created`.
5. Keep the app in **Testing** and add each test teacher/admin Google account under **Test users**. Google documents that Testing refresh tokens for apps requesting a non-basic scope expire after seven days. Reconnect when the preview token expires.
6. Create an OAuth client with application type **Web application**. Add the exact isolated Vercel preview origin and callback URI `https://<stable-preview-host>/api/integrations/google/callback` as an authorized redirect URI. Do not use the production or main-branch origin.
7. In Vercel, set these values in the **Preview** environment only. Store the secret values directly in Vercel; never put them in chat, source control, a public environment variable, or the production environment:

   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_OAUTH_REDIRECT_URI` (the exact callback URI above)
   - `GOOGLE_TOKEN_ENCRYPTION_KEY` (generate a unique key with `openssl rand -base64 32`)

8. Confirm the Preview `NEXTAUTH_URL` and `NEXTAUTH_SECRET` are isolated from Production. The connect route rejects a callback origin that does not match the preview origin, so use the stable feature-branch preview host when testing OAuth.
9. Open `/education/settings/google` on that same Preview host and connect a listed test account. Start a fictional preview class, join from a separately enrolled test student, verify host admission and end the conference manually. Only then report real Google Meet as verified.

For a public production release, use a separate production Google Cloud project and OAuth client. The `meetings.space.created` scope is sensitive; submit Google's OAuth verification for public external users and verify the owned domain, app branding, privacy policy and production redirect URI. Do not switch the preview OAuth client to Production as a shortcut.

Until that approval is verified, Production automatic Meet creation stays disabled. The server requires `GOOGLE_MEET_AUTOMATIC_ENABLED=1` in the Production environment before it will use Google OAuth or create a space there. Leave this variable unset while verification is pending. Teachers must provide a valid existing Meet URL for a new class; they can also edit a scheduled class to add one before starting it. Preview can continue testing its separate OAuth client.

## Attendance and Google data policy

SBA keeps teacher-confirmed attendance and existing join-click evidence. Google Meet exposes participant and participant-session records, but its API documentation explicitly says the API is not intended for performance tracking or user evaluation and that Meet data should not be collected for that purpose. SBA therefore does not import participant sessions, calculate time-in-meeting, or infer attendance from Google identity. Anonymous and unmatched participation is never automatically classified. A teacher may review and correct SBA attendance through the existing attendance workflow.

## Environment and migration

The schema change is additive in `20261216170000_google_meet_integration`. It adds encrypted connection records, durable operation state, external conference fields, and class-series metadata. Apply it to Preview first. A Production migration requires positive verification of a separate Production database and explicit release authorization. Migration is not performed by this integration's request handlers.

Automated mocked Google API tests run with:

```sh
npm run test:google-meet
```

PostgreSQL-backed education and classroom checks still require the isolated Preview/test database. Automated mocks do not prove that a real Google account can authorize or create a real conference.

## Verification limits

No Google OAuth credentials or test-user authorization are present in source control. Until the Preview variables above are set and a real account authorizes the integration, OAuth consent, provider API calls, real host admission and real mobile handoff remain manual verification steps. The feature still offers the existing manual-link fallback.
