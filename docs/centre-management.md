# Education centre management

The centre workspace is available from the admin sidebar. Active teachers can open Centre attendance from the account menu and see their assigned grades. Students can view their own physical attendance. Online class attendance remains separate.

## Data and security

Academic years, grades, dated enrollments and teacher assignments establish the register. Enrollment end dates are exclusive. Daily attendance is unique per enrollment and date. Corrections retain an audit record. Unmarked students remain unmarked.

Fee structures and assignments use whole INR amounts, matching the existing finance ledger. Payments use request keys and transactional ledger entries. Reversals create compensating ledger entries. Concessions are dated revisions. Opening balances require evidence and can be verified for the total or individual accounts. Account balances remain unverified when ledger entries lack an account.

A daily Vercel cron is configured for 00:05 Asia/Kolkata to draft the previous day’s report for each academic year with enrolled students. It preserves existing reports and never publishes automatically. The endpoint requires both `CENTRE_AUTO_REPORTS_ENABLED=1` and a strong `CRON_SECRET`. Preview cron scheduling is unavailable on Vercel. Administrators can generate missed drafts manually.

Report drafts capture a snapshot. Publishing and reopening preserve earlier versions. Excel exports contain authorized private records and should be handled accordingly. WhatsApp and device sharing use aggregate summaries.

The demo seed requires an explicit flag and a local database ending in `_demo` or the allowlisted Neon preview endpoint. It creates fictional records only. It is never run by the application or by production deployment.

## Verification

CI uses an isolated PostgreSQL 16 service. Run the following with the local demo database and demo accounts configured.

```sh
npx prisma migrate deploy
node prisma/seed.js
CENTRE_SEED=1 npx tsx scripts/seed-centre-demo.ts
npm run test:centre
npm run lint
npx tsc --noEmit
npm run build
npm run test:centre-browser
```

The integration test checks the 49-student scenario, 100-student scale, authorization, duplicate payments, reversals, historical enrollment, report versions and Excel/PDF output. It deletes only its own uniquely named fixtures. Browser checks cover admin, teacher and student sessions and 390, 768 and 1440 pixel layouts.

The isolated Neon run returned 25 present, 24 absent, 49 first installments paid and 19 second installments paid, 2 partial and 28 pending. The 100-student test retained 51 unmarked students. Fifteen warm summary samples measured 178 ms median and 182 ms p95 from the local client to Neon, with 11 SQL queries per summary. These are database-client timings and exclude Vercel HTTP and browser rendering.

Screenshots use fictional local data.

- [Daily overview](screenshots/centre-overview.png)
- [Student attendance](screenshots/centre-attendance.png)
- [Fee register](screenshots/centre-fees.png)
- [EOD report](screenshots/centre-report.png)
- [Mobile overview](screenshots/centre-mobile.png)

## Production migration and rollback plan

Production requires explicit approval. No production migration, data import, merge or deployment is part of this work.

1. Confirm the release commit, review the three centre migration SQL files, and confirm the production database identity in a separate authorized session. Check migration status and available backup/restore capability.
2. Take and verify a restorable production backup using the existing provider's supported backup or `pg_dump` procedure. Record its timestamp and restore location securely. Rehearse restoration into an isolated database and confirm row counts and ledger integrity.
3. Schedule a maintenance window. After approval, run `prisma migrate deploy` against the verified production connection. The migrations add centre tables and nullable finance fields. The final migration replaces the opening-date unique index with a date-and-account unique index.
4. Verify migration status and smoke-test authorization, existing online classes, approval, physical attendance, fee collection, ledger reconciliation and report export using approved test records. Do not seed demo data in production.
5. Deploy the reviewed application only after approval. Configure a strong `CRON_SECRET` and set `CENTRE_AUTO_REPORTS_ENABLED=1` for the approved environment when daily generation should begin. Monitor cron runs, application errors and ledger reconciliation. Vercel cron failures require manual recovery.

For application rollback, restore the previous deployment and retain the additive database objects and posted financial records. Stop new centre writes during investigation. Correct financial mistakes with reversals and compensating entries. Do not drop tables or restore over live data without a separately approved recovery plan. If a database restore is necessary, restore to an isolated target first, reconcile changes since the backup, and obtain approval for cutover.
