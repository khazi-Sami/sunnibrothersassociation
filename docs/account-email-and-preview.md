# Account email and isolated preview setup

## Transactional email

The application supports Resend's transactional email API. Resend offers a free tier; confirm current limits and pricing before selecting a plan. A provider account, verified sending domain, and API key are required. Set `RESEND_API_KEY`, `EMAIL_FROM` (an address on the verified domain), and `ACCOUNT_EMAIL_BASE_URL` (the exact HTTPS origin of the intended deployment) in the corresponding Vercel environment. Do not place keys in Git or chat. Configure preview with a separate sender/test account if necessary. The application returns an unavailable message when delivery is unconfigured; it does not claim that mail was delivered.

Reset links expire in 30 minutes, verification links in 24 hours. Only token hashes are stored, tokens are single use and bound to the current account email, and password changes invalidate existing sessions. Delivery requests and consumption are rate limited. Users may request either link at `/forgot-password`. After verifying identity out of band, an administrator can request a reset email from Student Management; the link is sent only to the account email and is never displayed to the administrator. This also requires configured email delivery. No administrator can retrieve a user's existing password. Do not transmit passwords in chat.

## Preview isolation

The shared Vercel `DATABASE_URL` and `DIRECT_URL` entries still target both production and preview. The `feat/student-registration-approval` branch now has separate Preview-only overrides for those keys, `NEXTAUTH_SECRET`, and `NEXTAUTH_URL`. The application guard allows preview database access only when Vercel reports that exact branch and the database URL names the independently verified Neon endpoint. All other preview branches remain denied. Never edit the shared production/preview entries to point to Neon.

The user created independent Neon project `sunnibrothers-preview` (`nameless-bird-93133149`), PostgreSQL 16, database `neondb`, branch `preview`. This was empty before migrations and was not cloned from production. The agent used a project-scoped Neon CLI key in the macOS keyring to verify the project and apply all 20 Prisma migrations to that project only. A separate preview seed created 2 fictional admins, 2 teachers, 5 students, 2 courses, 10 enrollments, 2 tutorial fixtures, and 2 Google Meet workflow fixtures. `scripts/seed-neon-preview.cjs` refuses other hosts, branches, nonempty databases and existing access files. Random passwords are stored only in `/Users/sami/.codex/sunnibrothers-preview-demo-access.json` (mode 0600); do not commit or paste that file. The standard local seed remains restricted to localhost.

Verify the Vercel branch-specific overrides are present before testing each deployment. The generic preview environment still contains shared secrets, so the guard is a required defense for any other branch. Avoid creating another preview branch until it receives its own isolated database and guard policy. The Neon role can access only the preview project. Do not test with production account data.

## Production release

Keep the approval branch and its YouTube/Google Meet base unmerged until review. Review all pending migrations against production's migration history, take an encrypted backup and prove a restore into an isolated database, rehearse migration duration and rollback/recovery, and obtain explicit production approval. Apply reviewed migrations with `prisma migrate deploy`; never use reset or force-push commands. Password/session version deployment invalidates old sessions, so users must sign in again. See `docs/youtube-academy-release-plan.md` for the broader release sequence.
