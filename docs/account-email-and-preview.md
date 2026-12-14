# Account email and isolated preview setup

## Transactional email

The application supports Resend's transactional email API. Resend offers a free tier; confirm current limits and pricing before selecting a plan. A provider account, verified sending domain, and API key are required. Set `RESEND_API_KEY`, `EMAIL_FROM` (an address on the verified domain), and `ACCOUNT_EMAIL_BASE_URL` (the exact HTTPS origin of the intended deployment) in the corresponding Vercel environment. Do not place keys in Git or chat. Configure preview with a separate sender/test account if necessary. The application returns an unavailable message when delivery is unconfigured; it does not claim that mail was delivered.

Reset links expire in 30 minutes, verification links in 24 hours. Only token hashes are stored, tokens are single use and bound to the current account email, and password changes invalidate existing sessions. Delivery requests and consumption are rate limited. Users may request either link at `/forgot-password`. After verifying identity out of band, an administrator can request a reset email from Student Management; the link is sent only to the account email and is never displayed to the administrator. This also requires configured email delivery. No administrator can retrieve a user's existing password. Do not transmit passwords in chat.

## Preview isolation

Current Vercel `DATABASE_URL` and `DIRECT_URL` variables target both production and preview. Application database access is intentionally denied in preview; do not remove the guard until isolation is proven.

Create a **new, empty** PostgreSQL project, not a branch cloned from the production database (a branch may copy production data). Use separate preview-only credentials and a separate `NEXTAUTH_SECRET` and `NEXTAUTH_URL`. Confirm the target database and credentials through the provider's console, ensure production credentials cannot connect to the preview and preview credentials cannot connect to production, and confirm no production data exists in the new project. Provisioning may require a provider account, agreement or billing approval.

After review, change the preview configuration so only the isolated database credentials are available to preview, revise the preview guard to explicitly require that verified isolated configuration, and use `prisma migrate deploy` only after independently verifying the target. Seed only fictional accounts into the isolated database. The current seed script deliberately refuses non-local databases and Vercel; do not bypass that protection or point it at production. Verify all of the above before running write-based preview tests.

## Production release

Keep the approval branch and its YouTube/Google Meet base unmerged until review. Review all pending migrations against production's migration history, take an encrypted backup and prove a restore into an isolated database, rehearse migration duration and rollback/recovery, and obtain explicit production approval. Apply reviewed migrations with `prisma migrate deploy`; never use reset or force-push commands. Password/session version deployment invalidates old sessions, so users must sign in again. See `docs/youtube-academy-release-plan.md` for the broader release sequence.
