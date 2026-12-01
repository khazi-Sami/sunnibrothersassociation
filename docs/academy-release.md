# Academy: teacher and release notes

## Going live

1. In YouTube Studio, enable live streaming for your channel and create a broadcast. Check its visibility and allow embedding.
2. Copy the YouTube watch, live, or short link into the SBA class form. Check the preview and schedule the class.
3. Start the broadcast in YouTube Studio. Separately, open the SBA classroom and select Start Class. Ending the classroom does not stop the YouTube broadcast.
4. After class, end the broadcast in YouTube Studio and add its replay link in SBA when YouTube makes it available.

Unlisted YouTube links can be shared outside SBA and are not private access control. Classroom attendance records entry evidence, not verified watch time. Tutorial completion is self-reported.

## Deployment checklist

- Confirm the deployed commit, run automated and responsive browser checks, and verify sign-in and classroom access with authorized test users.
- Back up the production PostgreSQL database using the provider's backup or a verified `pg_dump`; test restoration separately. Confirm the target before using any migration command.
- Configure production `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET`, and `NEXTAUTH_URL` in the hosting environment. Keep secrets server-side and do not copy the local `.env.local` or use demo credentials.
- Review `prisma migrate status` against the production database and check migration history. After backup and explicit release approval, run `npx prisma migrate deploy` against the verified production target, then check migration status again.
- This branch adds `20261201100000_signup_rate_limit`, `20261201110000_tutorial_progress`, `20261201120000_tutorial_organization`, and `20261201130000_student_account_status`, in that order. Existing migrations must already be applied in order.
- Deploy the approved build and smoke-test signup, all role logins, enrollments, scheduled/live/ended classes, attendance, tutorial access and progress.
- For rollback, redeploy the previous known-good application. The migrations are additive; retain new tables/columns for rollback compatibility. Restore from the verified backup only if data recovery is required and its consequences are understood. Never use `prisma migrate reset` on production.

## Local security verification

The local demo database passed migration validation, role sign-in, a teacher deactivation/session revocation check, student and teacher management requests, course assignment, enrollment, and concurrent signup throttling. Production has not been tested. Student activation and deactivation was tested locally: existing sessions and login were denied while inactive, reactivation restored login, and enrollments remained intact.

The local production dependency audit reports zero advisories after upgrading Prisma, Prisma Client and the PostgreSQL adapter to 7.10.1 and applying the effect override. The Prisma 7 configuration uses DIRECT_URL for migrations when present and DATABASE_URL otherwise. Verify both production variables and the Vercel Node version before deployment. The full dependency audit also reported zero findings after updating compatible development dependencies.

Automated Chromium played the public Khan Academy embed after selecting YouTube’s Play video control: currentTime advanced past six seconds and the player reported readyState 4. Before release, use a normal browser to open a published tutorial, press play and verify video and audio advance, repeat playback and fullscreen on a phone and test an actual private/unavailable video. A simulated unavailable iframe and its fallback link passed locally; fullscreen was verified in Chromium. A real live broadcast requires a teacher-authorized channel and has not been tested.

## Other outstanding production concerns

This academy pass did not verify or resolve the previously identified donation/payment reconciliation gap, legacy public recording storage exposure outside the application, or production deployment and migration state. Scheduled and ended Meet URLs are hidden from enrolled students by the updated class detail API; production deployment has not been verified. Assess those independently before a production release. An authorized YouTube live broadcast has not been tested.

## Remaining release checks

- The new academy migrations are additive. Historical migrations are not all additive: `20260407090000_live_classes_jitsi` drops `Class.meetLink` and `20260810130000_replace_jitsi_with_youtube_googlemeet` drops `Class.roomName`. Before migration, compare the production history and schema and preserve a tested backup. Do not rerun or rewrite already-applied migrations.
- `DIRECT_URL` is used by Prisma CLI for migrations when set; `DATABASE_URL` is used by the application PostgreSQL adapter. Confirm both targets, TLS, pooling and a Vercel Node version supported by Prisma 7. The local build and demo database were tested; the linked Vercel environment was not.
- The application blocks `/uploads` and does not present legacy non-YouTube recording URLs. Inventory old recording rows and all storage/CDN endpoints; move protected files to private storage before restoring access. Existing external public URLs and previously deployed assets are not secured until their storage and deployment are remediated.
- Donation verification checks a Razorpay signature but does not persist a donation ledger or reconcile provider payment status and amount. Review independently; this release does not modify or test payment transactions.

## Manual video checks before release

1. With a teacher-authorized YouTube channel, create an embeddable test livestream in YouTube Studio. Paste its link into an assigned course class and verify the preview.
2. Start the broadcast in YouTube Studio, then start the SBA classroom. As an enrolled test student, join, play, test audio and fullscreen, and verify attendance evidence; confirm an unenrolled account is denied.
3. End the SBA classroom and YouTube broadcast separately. Publish the replay when available and verify a student can play it and save tutorial completion.
4. Test an actually unavailable or private video with an enrolled test account. Confirm the message and YouTube fallback link, and check on mobile. Unlisted YouTube links are shareable outside SBA.
