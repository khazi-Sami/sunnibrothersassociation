# Academy performance, phase 2

## Measured preview results

Measurements used the isolated Neon preview branch with 100 fictional students, two existing demo teachers, four temporary courses, 400 enrollments and 320 historical classes, including 80 abandoned schedules. The benchmark data was removed afterward. The baseline was f08b2d0 and the optimized runtime measured was 86436e6. The final change removes a duplicate session read on the recording page.

HTTP timings below are client-to-preview elapsed milliseconds. Warm values are median / p95. Read endpoints used three warm samples per role and create/start used three baseline and five optimized samples. With these small samples p95 is the maximum, so results are directional.

| Operation | Baseline | Optimized |
| --- | ---: | ---: |
| Teacher dashboard | 1525 / 1668 | 196 / 551 |
| Student dashboard | 2511 / 2512 | 145 / 200 |
| Teacher class list | 2027 / 2032 | 138 / 157 |
| Student class list | 1328 / 1375 | 133 / 150 |
| Teacher courses | 1100 / 1115 | 132 / 142 |
| Student courses | 1377 / 1378 | 124 / 272 |
| Create and start, 100 notifications | 4508 / 4913 | 205 / 324 |
| Student Meet join | 2455 / 2485 | 167 / 189 |

First observed teacher dashboard HTTP request was 5206 ms before and 1439 ms after. Student dashboard was 5351 ms before and 175 ms after. These were first observed requests, with uncontrolled platform warm state.

Chromium click-to-course-paint measurements with a prefetched dashboard link were 4211, 717 and 786 ms before and 277, 33 and 32 ms after in separate runs. The browser waited for network idle before navigation. A subsequent optimized run measured 361, 32 and 32 ms. The first sample can exceed 300 ms. The class-dialog button reached the next animation frame in 14–23 ms in optimized runs. This does not establish a bound for every button or device.

## Infrastructure and database

- Baseline function logs showed `iad1` in Washington, D.C. The preview now runs in `sin1` in Singapore, matching the Neon `aws-ap-southeast-1` region. The Vercel region is configured in `vercel.json`. Vercel documents [single-region configuration](https://vercel.com/docs/functions/configuring-functions/region).
- The admin-only preview diagnostic measured fresh direct connections at 25–33 ms and pooled connections at 27–30 ms, with SQL round trips of 1.25–3.17 ms from the Singapore function. Prisma construction was 27.84 ms and a reused Prisma SELECT took 2.48 ms. The connection timings include network and authentication. A separate pre-change local test measured direct connections at 302–335 ms and SELECT at 47–56 ms from the developer machine. That is a different network path and is not an iad1-to-Neon RTT measurement.
- Platform cold-start duration and Neon wake time were not independently isolated. The first-module-invocation marker is not a measurement of total cold start. No claim of a controlled cold start is made.
- The original full scheduling transaction emitted 12 SQL statements and took 777 ms from the developer machine. The optimized transaction emitted seven statements. The original historical conflict read alone took 662 ms and three statements on the fixture. A simplified bounded PostgreSQL conflict probe executed in 0.075 ms in one EXPLAIN sample.
- Preview structured timings recorded course/enrollment reads at 3–5 ms, conflict queries at 4–8 ms and notification insertion at 19–31 ms in sampled starts. The notification write remains in the transaction. Resource locks are ordered and scoped to the teacher and participating students. Retry deduplication, conflict checks and authorization remain transactional.
- The status and schedule index migration was applied only to the verified preview database. No production migration or deployment was run. The region configuration would also apply to production if this branch is eventually merged and deployed.

## Verification

TypeScript, lint, production build, unit suites, PostgreSQL integration tests, and Chromium browser tests passed. Lint reported one existing image warning. Local browser coverage included registration and approval, Google Meet class creation, joining, attendance and completion at four viewport widths. Hosted tests verified teacher and student class lists, courses, dashboards, real application-level Meet joining, 100 notifications per class, concurrent conflict rejection and retry deduplication. The admin dashboard and admin-only diagnostic passed. Teacher and student diagnostic access was denied.

A real YouTube playback attempt in hosted Chromium did not establish advancing playback time for either role. No successful playback was simulated. Native Safari and external provider admission remain unverified. The player implementation was preserved.

The benchmark scripts are in `scripts/benchmark-academy-preview.mjs`, `scripts/verify-scheduling-preview.ts`, `scripts/measure-preview-database.cjs` and `scripts/measure-academy-browser.mjs`. The hosted benchmark requires a verified preview connection and private access files. Its cleanup deletes only IDs from its generated fixture.

## Changed areas

- `lib/education/tuition.ts` and the classes API use scoped locks, a bounded SQL conflict check and structured timings.
- `lib/auth.ts` combines session validation and teacher status into one query. `lib/prisma.ts` reuses a bounded pool and retains the preview database guard.
- Dashboard, admin attendance and teacher attendance queries are reduced or run concurrently. The recording page avoids duplicate session validation.
- Education class responses share enrollment data by course. The client reuses authorized, user-scoped data. Navigation feedback, loading placeholders and education prefetch preserve the existing interface.
- The preview-only performance endpoint is restricted to administrators. The Prisma schema and migration add a status/schedule index.
- Browser selector and preview database guard tests were updated.

Production release remains subject to explicit approval. Review the migration and backup before any future production deployment. The index migration uses a regular PostgreSQL index build, so assess write-lock duration on a production-sized copy first.

## Changed files

- `app/admin/attendance/page.tsx`
- `app/admin/loading.tsx`
- `app/admin/page.tsx`
- `app/api/education/classes/route.ts`
- `app/api/education/performance/route.ts`
- `app/components/NavigationFeedback.tsx`
- `app/components/WorkspaceLoading.tsx`
- `app/dashboard/loading.tsx`
- `app/dashboard/page.tsx`
- `app/education/EducationClient.tsx`
- `app/education/loading.tsx`
- `app/education/recordings/[id]/page.tsx`
- `app/globals.css`
- `app/layout.tsx`
- `app/teacher/attendance/page.tsx`
- `docs/academy-performance-phase2.md`
- `lib/auth.ts`
- `lib/education/clientCache.ts`
- `lib/education/tuition.ts`
- `lib/prisma.ts`
- `prisma/migrations/20261215120000_class_status_schedule_index/migration.sql`
- `prisma/schema.prisma`
- `scripts/benchmark-academy-preview.mjs`
- `scripts/measure-academy-browser.mjs`
- `scripts/measure-preview-database.cjs`
- `scripts/verify-scheduling-preview.ts`
- `tests/meet.browser.mjs`
- `tests/preview-database-guard.test.cjs`
- `vercel.json`
