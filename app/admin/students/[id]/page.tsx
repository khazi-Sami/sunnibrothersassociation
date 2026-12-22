import Link from "next/link";
import { notFound } from "next/navigation";
import { SbaPageHeader, SbaStatCard, SbaStatusBadge } from "@/app/components/sba/SbaUi";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/roleAccess";

const date = (value: Date | null | undefined) => value ? value.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "—";
const money = (value: number) => `₹${value.toLocaleString("en-IN")}`;

export default async function StudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("ADMIN");
  const { id } = await params;
  const db = getPrisma();
  const [student, statusHistory, enrollmentHistory] = await Promise.all([
    db.user.findFirst({
      where: { id, role: "STUDENT" },
      select: {
        id: true, name: true, email: true, isActive: true, studentStatus: true, studentNumber: true, createdAt: true, approvedAt: true,
        studentProfile: { select: { fullName: true, phone: true, address: true, state: true, country: true, postalCode: true, preferredLanguage: true, guardianRelationship: true, dateOfBirth: true, schoolOrCollege: true, gradeOrClass: true, guardianName: true, guardianPhone: true, city: true, learningInterests: true, learningGoal: true } },
        enrollments: {
          orderBy: { createdAt: "desc" }, take: 50,
          select: { createdAt: true, course: { select: { id: true, title: true, teacher: { select: { name: true } } } } },
        },
        centreEnrollments: {
          orderBy: [{ year: { startsOn: "desc" } }, { startsOn: "desc" }], take: 200,
          select: {
            id: true, startsOn: true, endsOn: true, isAdmission: true,
            year: { select: { id: true, name: true } }, grade: { select: { id: true, name: true } },
            attendance: { orderBy: { day: "desc" }, take: 12, select: { id: true, day: true, status: true, remarks: true } },
            fees: {
              select: {
                id: true, amount: true, concession: true, installment: { select: { label: true, dueOn: true } },
                payments: { orderBy: { paidOn: "desc" }, select: { amount: true, mode: true, receiptNo: true, paidOn: true, reversal: { select: { reversedOn: true, reason: true } } } },
                concessions: { orderBy: { createdAt: "desc" }, select: { amount: true, reason: true, createdAt: true } },
              },
            },
          },
        },
        classAttendances: {
          orderBy: { joinedAt: "desc" }, take: 25,
          select: { status: true, joinedAt: true, lastSeenAt: true, class: { select: { title: true, scheduledAt: true, status: true, course: { select: { title: true } } } } },
        },
        tutorialProgress: {
          orderBy: { updatedAt: "desc" }, take: 12,
          select: { completed: true, updatedAt: true, recording: { select: { title: true, chapter: true, subject: true } } },
        },
      },
    }),
    db.studentStatusHistory.findMany({ where: { studentId: id }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.enrollmentHistory.findMany({ where: { studentId: id }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  if (!student) notFound();

  const enrollmentIds = student.centreEnrollments.map(enrollment => enrollment.id);
  const attendanceIds = student.centreEnrollments.flatMap(enrollment => enrollment.attendance.map(record => record.id));
  const [physicalSummary, onlineSummary, attendanceAudits] = await Promise.all([
    enrollmentIds.length ? db.centreStudentAttendance.groupBy({ by: ["status"], where: { enrollmentId: { in: enrollmentIds } }, _count: { _all: true } }) : Promise.resolve([]),
    db.classAttendance.groupBy({ by: ["status"], where: { studentId: id }, _count: { _all: true } }),
    attendanceIds.length ? db.centreAudit.findMany({ where: { entityType: "studentAttendance", entityId: { in: attendanceIds } }, orderBy: { createdAt: "desc" }, take: 30, select: { entityId: true, action: true, reason: true, actorId: true, createdAt: true } }) : Promise.resolve([]),
  ]);
  const attendanceAuditById = new Map(attendanceAudits.map(audit => [audit.entityId, audit]));
  const physicalCount = Object.fromEntries(physicalSummary.map(group => [group.status, group._count._all]));
  const onlineCount = Object.fromEntries(onlineSummary.map(group => [group.status, group._count._all]));
  const feeRows = student.centreEnrollments.flatMap(enrollment => enrollment.fees.map(fee => {
    const paid = fee.payments.filter(payment => !payment.reversal).reduce((sum, payment) => sum + payment.amount, 0);
    return { ...fee, enrollment, paid, due: Math.max(0, fee.amount - fee.concession - paid) };
  })).sort((a, b) => a.installment.dueOn.getTime() - b.installment.dueOn.getTime());
  const outstanding = feeRows.reduce((sum, fee) => sum + fee.due, 0);
  const name = student.studentProfile?.fullName || student.name || "Student";

  return <main className="interior-page"><div className="interior-shell">
    <SbaPageHeader eyebrow="People / Students" title={name} description={`${student.studentNumber ? `${student.studentNumber} · ` : ""}${student.email}`} actions={<Link className="site-btn-secondary" href="/admin/students">Back to students</Link>} />
    <section className="sba-stats" aria-label="Student summary">
      <SbaStatCard label="Account" value={<SbaStatusBadge value={student.studentStatus} />} note={student.isActive ? "Sign-in enabled" : "Sign-in disabled"} />
      <SbaStatCard label="Centre enrollments" value={student.centreEnrollments.length} note="Academic year and grade history" />
      <SbaStatCard label="Online classes" value={Object.values(onlineCount).reduce((sum, count) => sum + count, 0)} note={`${onlineCount.PRESENT || 0} marked present`} />
      <SbaStatCard label="Fees outstanding" value={money(outstanding)} note="Reversed payments excluded" tone={outstanding ? "gold" : "green"} />
    </section>

    <section className="sba-panel" style={{ marginTop: 16 }} aria-labelledby="student-details-heading">
      <h2 id="student-details-heading">Student details</h2>
      <dl className="sba-student-details">
        <div><dt>Full name</dt><dd>{name}</dd></div><div><dt>Email</dt><dd>{student.email}</dd></div>
        <div><dt>Phone</dt><dd>{student.studentProfile?.phone || "Not provided"}</dd></div><div><dt>School / college</dt><dd>{student.studentProfile?.schoolOrCollege || "Not provided"}</dd></div>
        <div><dt>Preferred language</dt><dd>{student.studentProfile?.preferredLanguage || "Not provided"}</dd></div><div><dt>Registered</dt><dd>{date(student.createdAt)}</dd></div>
        <div><dt>Learning goal</dt><dd>{student.studentProfile?.learningGoal || "Not provided"}</dd></div><div><dt>Interests</dt><dd>{student.studentProfile?.learningInterests.join(", ") || "Not provided"}</dd></div>
      </dl>
      <details className="sba-student-private"><summary>Guardian and private contact details</summary>
        <dl className="sba-student-details"><div><dt>Guardian</dt><dd>{student.studentProfile?.guardianName || "Not provided"}</dd></div><div><dt>Relationship</dt><dd>{student.studentProfile?.guardianRelationship || "Not provided"}</dd></div><div><dt>Guardian phone</dt><dd>{student.studentProfile?.guardianPhone || "Not provided"}</dd></div><div><dt>Date of birth</dt><dd>{date(student.studentProfile?.dateOfBirth)}</dd></div><div className="is-wide"><dt>Address</dt><dd>{[student.studentProfile?.address, student.studentProfile?.city, student.studentProfile?.state, student.studentProfile?.postalCode, student.studentProfile?.country].filter(Boolean).join(", ") || "Not provided"}</dd></div></dl>
      </details>
    </section>

    <section className="sba-panel" style={{ marginTop: 16 }} aria-labelledby="centre-history-heading">
      <h2 id="centre-history-heading">Academic year and physical attendance history</h2>
      <p>Physical centre attendance is tracked separately from online classroom attendance.</p>
      <p className="sba-student-summary-line">Across recorded centre attendance: {physicalCount.PRESENT || 0} present · {physicalCount.ABSENT || 0} absent · {physicalCount.LATE || 0} late · {physicalCount.EXCUSED || 0} excused</p>
      {student.centreEnrollments.length ? <div className="sba-student-history-list">{student.centreEnrollments.map(enrollment => <article key={enrollment.id} className="sba-student-history-card">
      <div className="sba-student-history-heading"><div><h3>{enrollment.year.name} · {enrollment.grade.name}</h3><p>{date(enrollment.startsOn)} – {date(enrollment.endsOn)}{enrollment.isAdmission ? " · Admission" : ""}</p></div><Link className="site-btn-secondary" href={`/admin/centre?tab=attendance&yearId=${encodeURIComponent(enrollment.year.id)}&gradeId=${encodeURIComponent(enrollment.grade.id)}`}>Open attendance</Link></div>
        {enrollment.attendance.length ? <div className="sba-student-attendance-list">{enrollment.attendance.map(record => {
          const audit = attendanceAuditById.get(record.id);
          return <div key={record.id}><span>{date(record.day)}</span><SbaStatusBadge value={record.status} /><span>{record.remarks || ""}</span>{audit && <small>Corrected {date(audit.createdAt)} · {audit.reason || audit.action}</small>}</div>;
        })}</div> : <p>No centre attendance has been marked for this enrollment.</p>}
      </article>)}</div> : <p>No education-centre enrollment history.</p>}
    </section>

    <section className="sba-panel" style={{ marginTop: 16 }} aria-labelledby="course-history-heading">
      <h2 id="course-history-heading">Online course enrollment and learning progress</h2>
      {student.enrollments.length ? <div className="sba-student-course-list">{student.enrollments.map(enrollment => <article key={enrollment.course.id}><div><h3>{enrollment.course.title}</h3><p>Teacher: {enrollment.course.teacher.name || "Not listed"} · Joined {date(enrollment.createdAt)}</p></div></article>)}</div> : <p>No online courses enrolled.</p>}
      {student.tutorialProgress.length > 0 && <div className="sba-student-tutorials"><h3>Recent recorded tutorials</h3>{student.tutorialProgress.map((progress, index) => <p key={`${progress.recording.title}-${index}`}><span>{progress.recording.subject || progress.recording.chapter || progress.recording.title}</span><SbaStatusBadge value={progress.completed ? "COMPLETED" : "IN_PROGRESS"} /><small>Updated {date(progress.updatedAt)}</small></p>)}</div>}
    </section>

    <section className="sba-panel" style={{ marginTop: 16 }} aria-labelledby="fees-heading">
      <div className="sba-student-history-heading"><div><h2 id="fees-heading">Fee statement and receipts</h2><p>Recorded payments are shown net of reversals. This view does not create ledger entries.</p></div><Link className="site-btn-secondary" href="/admin/centre?tab=fees">Open fee collection</Link></div>
      {feeRows.length ? <div className="sba-table-wrap"><table className="sba-table"><thead><tr><th scope="col">Academic year / grade</th><th scope="col">Installment</th><th scope="col">Due date</th><th scope="col">Amount</th><th scope="col">Received</th><th scope="col">Outstanding</th></tr></thead><tbody>{feeRows.map(fee => <tr key={fee.id}><td data-label="Academic year / grade">{fee.enrollment.year.name} · {fee.enrollment.grade.name}</td><td data-label="Installment">{fee.installment.label}{fee.concession ? <small>Concession: {money(fee.concession)}</small> : null}{fee.payments.map(payment => <small key={payment.receiptNo}>Receipt {payment.receiptNo} · {money(payment.amount)} · {date(payment.paidOn)}{payment.reversal ? " · Reversed" : ""}</small>)}</td><td data-label="Due date">{date(fee.installment.dueOn)}</td><td data-label="Amount">{money(fee.amount)}</td><td data-label="Received">{money(fee.paid)}</td><td data-label="Outstanding"><strong>{money(fee.due)}</strong></td></tr>)}</tbody></table></div> : <p>No fee assignments are available for this student.</p>}
    </section>

    <section className="sba-student-history-grid" style={{ marginTop: 16 }}>
      <article className="sba-panel"><h2>Account status history</h2>{statusHistory.length ? <ol className="sba-audit-list">{statusHistory.map(item => <li key={item.id}><strong>{item.fromStatus || "Registered"} → {item.toStatus}</strong><span>{date(item.createdAt)} · Admin ID {item.actorId}</span>{item.reason && <small>{item.reason}</small>}</li>)}</ol> : <p>No status changes recorded.</p>}</article>
      <article className="sba-panel"><h2>Enrollment history</h2>{enrollmentHistory.length ? <ol className="sba-audit-list">{enrollmentHistory.map(item => <li key={item.id}><strong>{item.action}</strong><span>Course ID {item.courseId} · {date(item.createdAt)}</span><small>Admin ID {item.actorId}</small></li>)}</ol> : <p>No enrollment changes recorded.</p>}</article>
    </section>

    <section className="sba-panel" style={{ marginTop: 16 }} aria-labelledby="online-attendance-heading"><h2 id="online-attendance-heading">Recent online classroom attendance</h2><p>Online activity records are engagement evidence and do not claim verified Google Meet attendance.</p>{student.classAttendances.length ? <div className="sba-student-attendance-list">{student.classAttendances.map((record, index) => <div key={`${record.class.title}-${record.joinedAt.toISOString()}-${index}`}><span>{record.class.title} · {record.class.course.title}</span><SbaStatusBadge value={record.status} /><span>{date(record.class.scheduledAt)}</span><small>Last activity {date(record.lastSeenAt)}</small></div>)}</div> : <p>No online classroom attendance records.</p>}</section>
  </div></main>;
}
