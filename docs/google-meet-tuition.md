# Interactive tuition

Teachers select an assigned course, subject and session type. Whole-course sessions preserve existing course access. Individual sessions require exactly one active enrolled student; groups require at least two; doubt-clearing sessions require at least one. Specific assignments live in Class.assignedStudentIds and are validated against the course on every schedule or reschedule. Admins use the same editor for any course. The workspace filters by teacher, student, subject, course, provider, type and status.

Schedule in IST; the form sends UTC ISO timestamps, and APIs reject dates without an explicit timezone. A shared PostgreSQL transaction advisory lock serializes schedule checks and writes across server instances. Overlapping scheduled/live sessions are rejected for either the teacher or participating students. Adjacent sessions are allowed. Cancelled and ended sessions do not reserve time. Course-wide sessions reserve the currently enrolled students; enrolling a new student later does not itself revalidate all historical schedules.

Use Create Google Meet to open Google's creation interface, then paste the generated link. Start the SBA classroom and open Meet as host. Students see only enrolled sessions for which they are assigned. Meeting URLs are absent from student list and detail responses. A same-origin authenticated POST to the join endpoint verifies live status and assignment, records joinClickedAt once, updates lastSeenAt and redirects to Meet. Neither this evidence nor the classroom status verifies participation, watch time or Meet duration. The host controls admission. End the SBA class separately from the Google call.

Attendance rosters derive from course enrollments filtered by session assignments. Teachers manually confirm statuses. Automatic evidence preserves manual statuses. Assignments also restrict classroom pages, questions, recordings, progress, dashboards and calendar events.

## Local verification

- `DEMO_PASSWORD=<local demo password> node tests/meet.integration.mjs` tests real PostgreSQL-backed creation, assignment, concurrent scheduling/rescheduling, ownership, account activation, joins, evidence idempotency, manual marks and completion.
- `DEMO_PASSWORD=<local demo password> node tests/meet.browser.mjs` tests scheduling, four viewport widths, a simulated Meet redirect after the real join endpoint, and manual attendance.
- Both scripts refuse a database other than the isolated loopback sunnibrothers_demo database. Temporary test classes are cleaned up; existing demo data is preserved.
- Seed fixtures demo-meet-individual, demo-meet-group and demo-meet-doubt_clearing use a dummy Meet URL. Do not use them for a real call.

## Deployment

Apply 20261201140000_interactive_tuition after the existing migrations only after production target/history verification and backup. It adds fields and preserves existing classes as COURSE sessions. No existing migration is rewritten. Actual Google Meet call, host admission and mobile app handoff require an authorized host and manual testing. OAuth and automatic meeting provisioning are not included.

## Validation result

Local PostgreSQL integration tests passed for all session types, concurrent creation and rescheduling, adjacent slots, eligibility and assignment enforcement, admin assignment edits, unauthorized calendar/class/recording access, inactive accounts, early links, idempotent join evidence, manual attendance and completion. Playwright passed individual/group creation, all seven admin filters, 1440/1024/768/390px overflow checks, simulated external handoff and teacher marking/end actions. Actual Google Meet calls and admission/app handoff are unverified external tests.
