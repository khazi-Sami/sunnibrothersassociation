import Link from "next/link";
import { requireRole } from "@/lib/roleAccess";
import { getPrisma } from "@/lib/prisma";

export default async function AdminAttendance() {
  await requireRole("ADMIN");
  const db = getPrisma();
  const classes = await db.class.findMany({
    select: { id: true, title: true, scheduledAt: true, sessionType: true, assignedStudentIds: true,
      teacher: { select: { name: true, email: true } },
      course: { select: { title: true, _count: { select: { enrollments: true } } } } },
    orderBy: { scheduledAt: "desc" }, take: 100,
  });
  const groups = classes.length ? await db.classAttendance.groupBy({
    by: ["classId", "status"], where: { classId: { in: classes.map(item => item.id) } }, _count: { _all: true },
  }) : [];
  const counts = new Map(groups.map(group => [group.classId + ":" + group.status, group._count._all]));
  return <main className="interior-page"><div className="interior-shell">
    <Link href="/admin" className="site-btn-secondary">Admin dashboard</Link>
    <header className="dashboard-intro"><div><div className="site-section-label">Learning operations</div><h1>Attendance</h1><p>Review attendance across all classes.</p></div></header>
    <section style={{display:"grid",gap:12}}>{classes.map(item => {
      const count = (status: string) => counts.get(item.id + ":" + status) || 0;
      return <article key={item.id} className="interior-panel"><h2>{item.title}</h2>
        <p>{item.course.title} · {item.teacher.name || item.teacher.email} · {item.scheduledAt.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",timeZoneName:"short"})}</p>
        <p>{item.sessionType === "COURSE" ? item.course._count.enrollments : item.assignedStudentIds.length} enrolled · Present {count("PRESENT")} · Absent {count("ABSENT")} · Late {count("LATE")} · Excused {count("EXCUSED")} · Unmarked {count("UNMARKED")}</p>
        <Link prefetch={false} href={"/teacher/attendance/" + item.id} className="site-btn-secondary">Open attendance</Link>
      </article>;
    })}</section>
  </div></main>;
}
