import type { CSSProperties } from "react";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import TutorialProgress from "@/app/components/TutorialProgress";
import { extractYouTubeVideoId, isValidYouTubeVideoId } from "@/lib/education/videoLinks";

type PageProps = { params: Promise<{ id: string }> };

export default async function RecordingPage({ params }: PageProps) {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/login");
  }

  const user = await getCurrentDatabaseUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const prisma = getPrisma();
  const recording = await prisma.recording.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true, email: true } },
      class: {
        include: {
          teacher: { select: { id: true, name: true, email: true } },
          course: {
            select: {
              id: true,
              title: true,
              enrollments: {
                where: { studentId: session.user.id },
                select: { id: true },
              },
            },
          },
          questions: {
            orderBy: { createdAt: "asc" },
            include: { student: { select: { name: true, email: true } } },
          },
        },
      },
    },
  });

  if (!recording) {
    notFound();
  }

  const isAdmin = user.role === "ADMIN";
  const isAssignedTeacher = user.role === "TEACHER" && canTeach(user) && recording.class.teacherId === user.id;
  const isEnrolledStudent = user.role === "STUDENT" && recording.class.course.enrollments.length > 0 && (recording.class.sessionType === "COURSE" || recording.class.assignedStudentIds.includes(session.user.id));

  if (!isAdmin && !isAssignedTeacher && !isEnrolledStudent) {
    return <AccessDenied />;
  }

  const videoId = recording.youtubeVideoId && isValidYouTubeVideoId(recording.youtubeVideoId) ? recording.youtubeVideoId : extractYouTubeVideoId(recording.videoUrl);
  const progress = isEnrolledStudent ? await prisma.tutorialProgress.findUnique({ where: { studentId_recordingId: { studentId: user.id, recordingId: id } } }) : null;

  return (
    <main style={pageStyle} className="interior-page education-detail-page">
      <section style={shellStyle} className="interior-shell education-detail-shell">
        <Link href="/education" style={secondaryButtonStyle}>Back to Education</Link>
        <section style={panelStyle} className="interior-panel education-detail-hero">
          <div style={smallLabelStyle}>Recorded Session</div>
          <h1 style={titleStyle}>{recording.title}</h1>
          <p style={metaStyle}>Class: {recording.class.title}</p>
          <p style={metaStyle}>Course: {recording.class.course.title}</p>
          {recording.subject && <p style={metaStyle}>Subject: {recording.subject}</p>}
          {recording.chapter && <p style={metaStyle}>Chapter: {recording.chapter}</p>}
          <p style={metaStyle}>Teacher: {recording.class.teacher.name || recording.class.teacher.email}</p>
          {recording.description ? <p style={bodyStyle}>{recording.description}</p> : null}

          <div style={mediaWrapStyle}>
            {videoId ? (
              <iframe
                src={`https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0`}
                title={recording.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                style={iframeStyle}
              />
            ) : (
              <div style={externalWrapStyle}>
                <p style={bodyStyle}>This older recording is unavailable. Please contact the administrator.</p>
              </div>
            )}
          </div>
          {videoId && <p>If the player is unavailable, private, or embedding is disabled, <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`} target="_blank" rel="noopener noreferrer">open the video on YouTube</a> or contact your teacher.</p>}
          {isEnrolledStudent && <TutorialProgress recordingId={recording.id} initialCompleted={progress?.completed ?? false} />}
        </section>

        <section style={panelStyle} className="interior-panel">
          <div style={smallLabelStyle}>Class Q&A</div>
          <h2 style={sectionTitleStyle}>Questions</h2>
          <div style={questionListStyle}>
            {recording.class.questions.length === 0 ? (
              <p style={bodyStyle}>No questions were asked in this class.</p>
            ) : (
              recording.class.questions.map((question) => (
                <article key={question.id} style={questionStyle}>
                  <div style={questionHeaderStyle}>
                    <span style={studentStyle}>{question.student.name || question.student.email}</span>
                    <span style={question.answered ? answeredStyle : pendingStyle}>
                      {question.answered ? "Answered" : "Pending"}
                    </span>
                  </div>
                  <p style={questionTextStyle}>{question.question}</p>
                  <span style={questionTimeStyle}>{formatDateTime(question.createdAt)}</span>
                </article>
              ))
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

function AccessDenied() {
  return (
    <main style={pageStyle} className="interior-page education-detail-page">
      <section style={{ ...shellStyle, maxWidth: 760 }} className="interior-shell education-detail-shell">
        <section style={panelStyle} className="interior-panel education-detail-hero">
          <div style={smallLabelStyle}>Access denied</div>
          <h1 style={titleStyle}>You cannot view this recording.</h1>
          <p style={bodyStyle}>Only enrolled students, the assigned teacher, and admins can open this recording.</p>
          <Link href="/education" style={primaryButtonStyle}>Back to Education</Link>
        </section>
      </section>
    </main>
  );
}

function formatDateTime(value: Date): string {
  return value.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const pageStyle: CSSProperties = { minHeight: "100vh", padding: "24px 16px 84px", background: "linear-gradient(180deg, #f5f7f4 0%, #eef2ef 100%)" };
const shellStyle: CSSProperties = { maxWidth: 1080, margin: "0 auto", display: "grid", gap: 18 };
const panelStyle: CSSProperties = { borderRadius: 26, padding: "26px 24px", background: "rgba(255,255,255,0.9)", border: "1px solid rgba(20,42,31,0.08)", boxShadow: "0 22px 70px rgba(20,40,30,0.06)" };
const smallLabelStyle: CSSProperties = { color: "#1a6045", fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase" };
const titleStyle: CSSProperties = { margin: "10px 0 0", fontSize: "clamp(2rem, 5vw, 3.4rem)", lineHeight: 1.02, color: "#142a1f", fontFamily: "var(--font-playfair), Georgia, serif" };
const sectionTitleStyle: CSSProperties = { margin: "8px 0 0", fontSize: 24, color: "#173127" };
const metaStyle: CSSProperties = { margin: "10px 0 0", color: "#586a62", lineHeight: 1.7 };
const bodyStyle: CSSProperties = { margin: "14px 0 0", color: "#556860", lineHeight: 1.8 };
const mediaWrapStyle: CSSProperties = { position: "relative", width: "100%", aspectRatio: "16 / 9", marginTop: 22, borderRadius: 18, overflow: "hidden", background: "#0f172a" };
const iframeStyle: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 };
const externalWrapStyle: CSSProperties = { width: "100%", height: "100%", display: "grid", placeItems: "center", alignContent: "center", gap: 12, background: "#eef2ef", padding: 20 };
const primaryButtonStyle: CSSProperties = { width: "fit-content", border: "none", cursor: "pointer", textDecoration: "none", background: "linear-gradient(180deg, #174d37, #123b2c)", color: "white", borderRadius: 999, padding: "13px 18px", fontWeight: 800, fontSize: 15, display: "inline-flex" };
const secondaryButtonStyle: CSSProperties = { width: "fit-content", border: "1px solid rgba(20,42,31,0.14)", cursor: "pointer", textDecoration: "none", background: "rgba(255,255,255,0.9)", color: "#174d37", borderRadius: 999, padding: "12px 16px", fontWeight: 800, fontSize: 14 };
const questionListStyle: CSSProperties = { display: "grid", gap: 12, marginTop: 18 };
const questionStyle: CSSProperties = { border: "1px solid rgba(20,42,31,0.10)", borderRadius: 18, padding: "16px", background: "#fbfcfb", display: "grid", gap: 10 };
const questionHeaderStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" };
const studentStyle: CSSProperties = { fontWeight: 800, color: "#173127" };
const pendingStyle: CSSProperties = { borderRadius: 999, padding: "6px 9px", background: "rgba(180,83,9,0.10)", color: "#92400e", fontSize: 12, fontWeight: 800 };
const answeredStyle: CSSProperties = { borderRadius: 999, padding: "6px 9px", background: "rgba(22,101,52,0.10)", color: "#166534", fontSize: 12, fontWeight: 800 };
const questionTextStyle: CSSProperties = { margin: 0, color: "#33443c", lineHeight: 1.7, whiteSpace: "pre-wrap" };
const questionTimeStyle: CSSProperties = { color: "#66776f", fontSize: 13 };
