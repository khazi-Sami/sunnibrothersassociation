import { studentSessionScope } from "@/lib/education/tuition";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, BookOpenText, GraduationCap, HeartHandshake, LayoutDashboard } from "lucide-react";
import { getPrisma } from "@/lib/prisma";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);

  if (!session) redirect("/login");
  if (session.user.role === "STUDENT" && session.user.studentStatus !== "ACTIVE") redirect("/account-status");
  if (session.user.role === "ADMIN") redirect("/admin");
  const prisma = getPrisma();
  const teacher = session.user.role === "TEACHER";
  const [summary, liveClass, recentTutorial, interactiveSessions, unreadNotifications, studentAccount] = await Promise.all([
    teacher ? Promise.all([
    prisma.course.count({ where: { teacherId: session.user.id } }),
    prisma.class.count({ where: { teacherId: session.user.id } }),
    prisma.enrollment.count({ where: { course: { teacherId: session.user.id } } }),
    prisma.class.findFirst({ where: { teacherId: session.user.id, status: "SCHEDULED", scheduledAt: { gte: new Date() } }, orderBy: { scheduledAt: "asc" }, select: { id: true, title: true, scheduledAt: true, classType: true } }),
    prisma.teacherProfile.findUnique({ where: { userId: session.user.id }, select: { fullName: true } }),
    ]) : Promise.all([
    prisma.enrollment.count({ where: { studentId: session.user.id } }),
    prisma.class.count({ where: { ...studentSessionScope(session.user.id), status: "SCHEDULED", scheduledAt: { gte: new Date() } } }),
    Promise.resolve(0),
    prisma.class.findFirst({ where: { status: "SCHEDULED", scheduledAt: { gte: new Date() }, ...studentSessionScope(session.user.id) }, orderBy: { scheduledAt: "asc" }, select: { id: true, title: true, scheduledAt: true, classType: true } }),
      Promise.resolve(null),
    ]),
    prisma.class.findFirst({ where: { status: "LIVE", ...(teacher ? { teacherId: session.user.id } : studentSessionScope(session.user.id)) }, orderBy: { scheduledAt: "asc" }, select: { id: true, title: true, classType: true } }),
    teacher ? null : prisma.tutorialProgress.findFirst({ where: { studentId: session.user.id, completed: false, recording: { class: { ...studentSessionScope(session.user.id) } } }, orderBy: { updatedAt: "desc" }, select: { recording: { select: { id: true, title: true } } } }),
    prisma.class.findMany({ where: { classType: "GOOGLE_MEET", status: { in: ["SCHEDULED", "LIVE"] }, ...(teacher ? { teacherId: session.user.id } : studentSessionScope(session.user.id)) }, orderBy: { scheduledAt: "asc" }, take: 6, select: { id: true, title: true, subject: true, scheduledAt: true, durationMinutes: true, status: true, sessionType: true } }),
    teacher ? 0 : prisma.studentNotification.count({ where: { studentId: session.user.id, isRead: false } }),
    teacher ? null : prisma.user.findUnique({ where: { id: session.user.id }, select: { studentNumber: true, studentProfile: { select: { fullName: true, phone: true, city: true, schoolOrCollege: true, gradeOrClass: true, learningGoal: true } } } }),
  ]);
  const [courseCount, classCount, studentCount, nextClass, teacherProfile] = summary;
  const displayName = teacherProfile?.fullName || studentAccount?.studentProfile?.fullName || session.user.name || "there";
  const fields = studentAccount?.studentProfile ? Object.values(studentAccount.studentProfile) : [];
  const completion = Math.round(fields.filter(Boolean).length / 6 * 100);

  return (
    <main className="interior-page dashboard-page">
      <div className="interior-shell dashboard-shell">
        <header className="dashboard-intro">
          <div className="dashboard-intro__icon"><LayoutDashboard size={21} /></div>
          <div><div className="site-section-label">{teacher ? "Teaching workspace" : "Learning workspace"}</div><h1>Hello, {displayName}.</h1><p>{teacher ? "Keep your courses and live classes moving." : "Continue your learning journey with SBA."}</p></div>
          <span className="dashboard-role">{teacher ? "Teacher" : `Student · ${studentAccount?.studentNumber || "ID not assigned"}`}</span>
        </header>

        <section className="interior-panel" style={{ marginBottom: 20 }}>
          <div className="site-section-label">{liveClass ? "Live now" : teacher ? "Teaching tools" : "Continue learning"}</div>
          <h2>{liveClass ? liveClass.title : teacher ? "Ready to teach?" : "Your learning, all in one place"}</h2>
          <p>{liveClass ? "Your classroom is open." : teacher ? "Schedule a class or open your teaching workspace." : "Explore your courses and upcoming classes."}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Link className="site-btn-primary" prefetch={liveClass ? false : true} href={liveClass ? `/education/live/${liveClass.id}` : "/education"}>{liveClass ? teacher ? "Open classroom" : liveClass.classType === "GOOGLE_MEET" ? "Join Meeting" : "Join class" : teacher ? "Go to classes" : "Continue learning"}</Link>
            {teacher && nextClass && !liveClass && <Link className="site-btn-primary" href={`/education/live/${nextClass.id}`}>Go live</Link>}
            {teacher && <><Link className="site-btn-primary" href="/education?action=start">Start Live Class</Link><Link className="site-btn-secondary" href="/education?action=schedule">Schedule class</Link></>}
          </div>
        </section>
        {recentTutorial && <section className="interior-panel" style={{ marginBottom: 20 }}><div className="site-section-label">Continue learning</div><h2>{recentTutorial.recording.title}</h2><Link className="site-btn-secondary" href={`/education/recordings/${recentTutorial.recording.id}`}>Continue tutorial</Link></section>}
        <section className="interior-panel" style={{marginBottom:20}}><div className="site-section-label">Google Meet interactive tuition</div><h2>{teacher ? "Your tuition sessions" : "Upcoming interactive sessions"}</h2>{interactiveSessions.length ? interactiveSessions.map(item=><article key={item.id} style={{padding:"12px 0",borderBottom:"1px solid #dce4dd"}}><strong>{item.title}</strong><p>{item.subject || "General"} · {item.sessionType.replaceAll("_"," ")} · {item.durationMinutes} minutes</p><p>{item.scheduledAt.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",timeZoneName:"short"})} · {item.status}</p><Link className={item.status==="LIVE"?"site-btn-primary":"site-btn-secondary"} href={`/education/live/${item.id}`}>{item.status==="LIVE" ? teacher ? "Open classroom" : "Join Meeting" : "View session"}</Link></article>) : <p>No interactive sessions scheduled.</p>}</section>
        <section className="dashboard-grid" aria-label="Dashboard destinations">
          {!teacher && <Link href="/notifications" className="dashboard-card"><span><LayoutDashboard size={20} /></span><div><h2>Notifications</h2><p>{unreadNotifications} unread</p></div><ArrowUpRight size={18} /></Link>}
          <Link href="/education" prefetch={true} className="dashboard-card"><span><GraduationCap size={20} /></span><div><h2>{teacher ? "My courses & classes" : "My courses"}</h2><p>{courseCount} course(s) · {classCount} upcoming/managed class(es).</p></div><ArrowUpRight size={18} /></Link>
          <Link href="/quran" className="dashboard-card"><span><BookOpenText size={20} /></span><div><h2>Quran</h2><p>Return to the Surah reader.</p></div><ArrowUpRight size={18} /></Link>
          <Link href="/calendar" className="dashboard-card"><span><LayoutDashboard size={20} /></span><div><h2>Calendar</h2><p>{teacher ? "View your teaching schedule." : "View classes from your enrolled courses."}</p></div><ArrowUpRight size={18} /></Link>
          <Link href={teacher ? "/teacher/attendance" : "/attendance"} className="dashboard-card"><span><HeartHandshake size={20} /></span><div><h2>Attendance</h2><p>{teacher ? "Manage attendance for your classes." : "View your attendance history."}</p></div><ArrowUpRight size={18} /></Link>
          <Link href="/education" className="dashboard-card"><span><BookOpenText size={20} /></span><div><h2>Recorded tutorials</h2><p>Find recordings for your courses.</p></div><ArrowUpRight size={18} /></Link>
          <Link href="/profile" className="dashboard-card"><span><LayoutDashboard size={20} /></span><div><h2>My profile</h2><p>{teacher ? "Keep your teaching details current." : `Profile ${completion}% complete · optional details`}</p></div><ArrowUpRight size={18} /></Link>
        </section>

        <section className="interior-panel" style={{ marginTop: 22 }}><div className="site-section-label">Next step</div>{nextClass ? <><h2>{nextClass.title}</h2><p>{new Date(nextClass.scheduledAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", timeZoneName: "short" })} · {nextClass.classType === "GOOGLE_MEET" ? "Google Meet" : "YouTube Live"}</p><Link href={`/education/live/${nextClass.id}`} className="site-btn-primary">{teacher ? "View class" : "Join class"}</Link></> : <><h2>{teacher ? "Create your first class" : "Explore education"}</h2><p>{teacher ? "Schedule a YouTube or Google Meet class for one of your courses." : "Your upcoming classes will appear here."}</p><Link href="/education" className="site-btn-primary">Open education</Link></>}</section>

        <section className="interior-panel dashboard-account"><div><div className="site-section-label">{teacher ? "My students" : "My learning"}</div><h2>{teacher ? `${studentCount} enrolled student(s)` : `${courseCount} enrolled course(s)`}</h2></div><Link href="/profile" className="site-btn-primary">My profile <ArrowUpRight size={16} /></Link></section>
      </div>
    </main>
  );
}
