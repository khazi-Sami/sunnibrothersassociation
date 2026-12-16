# Administration workspace

The administrator workspace reuses the existing people, education-centre, attendance, finance, assistance, analytics and notification modules. Keep one source of truth for each workflow; do not create a second fee ledger, class registry or student identity store.

## Navigation and overview

`app/components/sba/AdminShell.tsx` provides grouped navigation, breadcrumbs, unread notification count and global search. All entries point to existing routes. Search is limited to students, teachers, families, courses and classes and is served by `GET /api/admin/search`; the route requires the current database-backed `ADMIN` role and returns at most four results per record type.

The overview at `/admin` keeps its people, course, class and attention counts server-rendered. Its daily operations panel loads centre data on demand from `GET /api/centre?view=adminOverview`. That view is administrator-only and returns the selected academic years plus attendance, admissions, fee balances, receipts and verified funds for a date within the selected year. Centre dates use the `Asia/Kolkata` day boundary. An unverified opening balance is shown as unverified.

Common overview actions link directly to working tabs in `/admin/centre` for attendance, fee collection and EOD reporting, or to existing student and education workflows. The centre workspace accepts `tab`, `day` and `yearId` query parameters for these links.

## Existing management routes

| Area | Route | Existing responsibility |
| --- | --- | --- |
| Students and admissions | `/admin/students` | Student approval, account status, profile edits, enrollment controls and status/enrollment history |
| Student 360 profile | `/admin/students/[id]` | Admin-only identity, guardian details, academic-year/grade history, physical and online attendance, course/tutoring progress, fee statements, receipts and audit history |
| Teachers and staff | `/admin/teachers` | Teacher identity, teaching profile and activation status |
| Families | `/admin/families` | Household records and assistance context |
| Education centre | `/admin/centre` | Academic years, grades, student/staff attendance, fees, finance reconciliation and EOD reports |
| Courses and classes | `/education`, `/courses`, `/classes` | Course, classroom and recording workflows |
| Online attendance | `/admin/attendance` | Classroom attendance records |
| Finance and salaries | `/admin/finance` | Ledger transactions, salary records and assistance overview |
| Assistance | `/admin/assistance` | Financial assistance review |
| Analytics | `/admin/analytics` | Existing product and learning analytics |
| Notifications | `/admin/notifications` | Administrator activity notifications |

## Student list behavior

`GET /api/admin/students` retains its existing response fields and supports additive `limit`, `offset` and `sort` parameters. The UI requests 25 rows at a time, supports status filters and name/date sorting, and keeps prior results visible while a new page or filter is loading. `limit` is capped at 100 and `offset` at 100,000. The response includes `pagination` metadata for next/previous controls.

Student list responses include enrolled course identifiers and titles only; they do not fetch the full class history for every course. The admin-only student profile page uses bounded history queries and separates physical centre attendance from online classroom activity. Guardian contact fields are collapsed behind an explicit disclosure. Fee statements read the existing fee assignments and receipts, calculate net paid amounts after reversals, and never write financial records.

## Security and data integrity

- Global search and student list endpoints require an administrator role and disable shared caching.
- Search results contain only the label and limited context needed for navigation; they do not include guardian phone numbers, financial records, tokens or credentials.
- Student status and enrollment history remain auditable; course permissions and teacher ownership checks stay on their existing server routes.
- Fee payments, reversals, opening balances and finance transactions remain in the existing centre actions and ledger. Unknown balances remain unverified.
- Google Meet OAuth settings and provider operations are outside this admin UI work and must not be changed here.

## Verification

Run lint, typecheck, authorization/admin CRUD checks, centre integration tests against an explicitly verified isolated database, and the existing education/Meet regression suite. Preview-only browser checks must use fictional accounts and data.
