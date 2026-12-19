import Link from "next/link";
import { ArrowUpRight, BookOpen, CalendarCheck, CalendarClock, ClipboardList, GraduationCap, HandHeart, Plus, Users, WalletCards } from "lucide-react";
import { SbaPageHeader, SbaStatCard, SbaStatusBadge } from "@/app/components/sba/SbaUi";
import AdminOperationsSnapshot from "@/app/admin/AdminOperationsSnapshot";
import { indiaBounds, indiaDay } from "@/lib/centre/dates";
import { getPrisma } from "@/lib/prisma";

export default async function AdminPage() {
  const prisma = getPrisma(); const now = new Date(); const selectedDay = indiaDay(); const { start, end } = indiaBounds(selectedDay);
  const [counts,recentClasses] = await Promise.all([
    prisma.$queryRaw<{ students: bigint; activeTeachers: bigint; courses: bigint; upcoming: bigint; today: bigint; pending: bigint; unread: bigint; pendingStudents: bigint }[]>`
      SELECT
        (SELECT count(*) FROM "User" WHERE role = 'STUDENT' AND "isActive") AS students,
        (SELECT count(*) FROM "TeacherProfile" WHERE status = 'ACTIVE') AS "activeTeachers",
        (SELECT count(*) FROM "Course") AS courses,
        (SELECT count(*) FROM "Class" WHERE status = 'SCHEDULED' AND "scheduledAt" >= ${now}) AS upcoming,
        (SELECT count(*) FROM "Class" WHERE "scheduledAt" >= ${start} AND "scheduledAt" < ${end}) AS today,
        (SELECT count(*) FROM "FinancialAssistanceRequest" WHERE status IN ('PENDING', 'UNDER_REVIEW')) AS pending,
        (SELECT count(*) FROM "AdminNotification" WHERE NOT "isRead") AS unread,
        (SELECT count(*) FROM "User" WHERE role = 'STUDENT' AND "studentStatus" = 'PENDING_APPROVAL') AS "pendingStudents"
    `,
    prisma.class.findMany({where:{scheduledAt:{gte:now}},orderBy:{scheduledAt:"asc"},take:5,include:{course:{select:{title:true}},teacher:{select:{name:true,email:true}},_count:{select:{attendances:true}}}}),
  ]);
  const { students, activeTeachers, courses, upcoming, today, pending, unread, pendingStudents } =
    Object.fromEntries(Object.entries(counts[0]).map(([key, value]) => [key, Number(value)])) as Record<keyof typeof counts[0], number>;
  return <main className="interior-page"><div className="interior-shell">
    <SbaPageHeader eyebrow="SBA operations" title="Community command centre" description="People, learning, support, and stewardship—organized around what needs attention today." actions={<><Link href="/admin/students" className="site-btn-secondary"><Plus size={15}/> Add student</Link><Link href="/education?action=start" className="site-btn-primary"><CalendarClock size={15}/> Start Live Class</Link></>} />
    <section className="sba-stats"><SbaStatCard label="Students" value={students} note={`${pendingStudents} pending approval`} tone="green"/><SbaStatCard label="Active teachers" value={activeTeachers} note="Approved to teach"/><SbaStatCard label="Courses" value={courses} note={`${upcoming} upcoming classes`}/><SbaStatCard label="Needs attention" value={pending+unread} note={`${pending} assistance · ${unread} notifications`} tone="gold"/></section>
    <AdminOperationsSnapshot initialDay={selectedDay}/>
    <section className="sba-section-grid" style={{marginTop:18}}><article className="sba-panel"><div className="sba-page-header" style={{margin:0,padding:0}}><div><span className="sba-eyebrow">Today</span><h2 style={{marginTop:6}}>Upcoming classes</h2></div><SbaStatusBadge value={`${today} today`}/></div><div style={{display:"grid",gap:8,marginTop:18}}>{recentClasses.length?recentClasses.map(item=><Link href={`/classes/${item.id}`} key={item.id} className="dashboard-card" style={{minHeight:0,padding:16}}><div><strong>{item.title}</strong><p>{item.course.title} · {item.teacher.name||item.teacher.email}</p><small>{item.scheduledAt.toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} · {item._count.attendances} attendance records</small></div><ArrowUpRight size={16}/></Link>):<p>No upcoming classes.</p>}</div></article>
    <article className="sba-panel"><span className="sba-eyebrow">Quick actions</span><h2 style={{marginTop:6}}>Run the community</h2><div className="dashboard-grid" style={{marginTop:18}}>{[["Review admissions","/admin/students?status=PENDING_APPROVAL",GraduationCap],["Teachers","/admin/teachers",Users],["Mark attendance","/admin/centre?tab=attendance",CalendarCheck],["Collect fees","/admin/centre?tab=fees",WalletCards],["Start a live class","/education?action=start",BookOpen],["Prepare EOD report","/admin/centre?tab=reports",ClipboardList],["Assistance","/admin/assistance",HandHeart]].map(([label,href,Icon])=><Link href={href as string} key={label as string} className="dashboard-card" style={{minHeight:88,padding:14}}><Icon size={18}/><strong>{label as string}</strong></Link>)}</div></article></section>
  </div></main>;
}
