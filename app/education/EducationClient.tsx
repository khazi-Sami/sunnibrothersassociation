"use client";

import { cachedSection, fetchSection, fetchMoreSection } from "@/lib/education/clientCache";
import QuickClassDialog from "./QuickClassDialog";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpenCheck, CalendarDays, CirclePlay, Pencil, Radio, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAnalytics } from "@/app/components/AnalyticsProvider";
import { extractYouTubeVideoId } from "@/lib/education/videoLinks";
import { SbaConfirmDialog } from "@/app/components/sba/SbaUi";

type Role = "ADMIN" | "TEACHER" | "STUDENT";
type ClassStatus = "SCHEDULED" | "LIVE" | "ENDED" | "CANCELLED";
type ClassType = "YOUTUBE_LIVE" | "GOOGLE_MEET";
type ClassLifecycleAction = "start" | "end" | "cancel";
type CourseItem = { id: string; title: string; description: string | null; teacher: { id: string; name: string | null; email: string }; isEnrolled?: boolean };
type TeacherItem = { id: string; name: string | null; email: string };
type ClassItem = { sessionType: string; subject: string | null; assignedStudentIds?: string[]; id: string; seriesId?: string | null; seriesIndex?: number | null; title: string; description: string | null; scheduledAt: string; durationMinutes: number; status: ClassStatus; classType: ClassType; youtubeVideoId: string | null; googleMeetUrl: string | null; teacher: { name: string | null; email: string }; course: { id: string; title: string; enrollments?: { studentId: string; student: { name: string | null } }[] } };
type RecordingItem = { completed?: boolean; subject: string | null; chapter: string | null; id: string; title: string; description: string | null; videoUrl: string; youtubeVideoId: string | null; thumbnailUrl: string | null; createdAt: string; class: { id: string; title: string; scheduledAt: string; course: { id: string; title: string } }; createdBy: { name: string | null; email: string } };

const classTypeLabels: Record<ClassType, { title: string; platform: string; description: string }> = {
  YOUTUBE_LIVE: {
    title: "Live Lecture",
    platform: "YouTube Live",
    description: "Best for large classes and lectures.",
  },
  GOOGLE_MEET: {
    title: "Google Meet Interactive Class",
    platform: "Google Meet",
    description: "Best for smaller classes where students need to speak.",
  },
};

export default function EducationClient({ role, userId, initialAction }: { role: Role; userId: string; initialAction?: string }) {
  const router = useRouter();
  const { track } = useAnalytics();
  const canManageClasses = role === "TEACHER" || role === "ADMIN";
  const [courses, setCourses] = useState<CourseItem[]>(() => (cachedSection(userId, "courses") as { courses: CourseItem[] } | undefined)?.courses || []);
  const [classes, setClasses] = useState<ClassItem[]>(() => (cachedSection(userId, "classes") as { classes: ClassItem[] } | undefined)?.classes || []);
  const [recordings, setRecordings] = useState<RecordingItem[]>(() => (cachedSection(userId, "recordings") as { recordings: RecordingItem[] } | undefined)?.recordings || []);
  const [loading, setLoading] = useState(() => !cachedSection(userId, "courses") || !cachedSection(userId, "classes"));
  const [error, setError] = useState<string | null>(null);
  const [courseTitle, setCourseTitle] = useState("");
  const [courseDescription, setCourseDescription] = useState("");
  const [courseTeacherId, setCourseTeacherId] = useState("");
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editingSeriesId, setEditingSeriesId] = useState<string | null>(null);
  const [applyToFuture, setApplyToFuture] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [classDate, setClassDate] = useState("");
  const [classTime, setClassTime] = useState("");
  const [sessionType, setSessionType] = useState("COURSE");
  const [subject, setSubject] = useState("");
  const [assignedStudentIds, setAssignedStudentIds] = useState<string[]>([]);
  const [eligible, setEligible] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [classType, setClassType] = useState<ClassType>("YOUTUBE_LIVE");
  const [youtubeLiveUrl, setYoutubeLiveUrl] = useState("");
  const [googleMeetUrl, setGoogleMeetUrl] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [googleConnection, setGoogleConnection] = useState<{ configured: boolean; connected: boolean; googleEmail: string | null } | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<"DAILY" | "WEEKLY">("WEEKLY");
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<number[]>([]);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState("");
  const scheduleKey = useRef("");
  const [scheduling, setScheduling] = useState(false);
  const [classActionBusy, setClassActionBusy] = useState<string | null>(null);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [recordingSubject, setRecordingSubject] = useState("");
  const [recordingChapter, setRecordingChapter] = useState("");
  const [recordingTitle, setRecordingTitle] = useState("");
  const [recordingDescription, setRecordingDescription] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [uploadingRecording, setUploadingRecording] = useState(false);
  const [managerPanel, setManagerPanel] = useState<"course" | "class" | "recording" | null>(role !== "STUDENT" && initialAction === "schedule" ? "class" : null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: "course" | "class"; id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [quickOpen, setQuickOpen] = useState(initialAction === "start" && role !== "STUDENT");
  const [tab, setTab] = useState("Overview");
  const [search, setSearch] = useState("");
  const [libraryCourse, setLibraryCourse] = useState("");
  const [librarySubject, setLibrarySubject] = useState("");
  const [libraryChapter, setLibraryChapter] = useState("");
  const [classPage, setClassPage] = useState(0);
  const [recordingPage, setRecordingPage] = useState(0);
  const [exhausted, setExhausted] = useState({ classes: false, recordings: false });
  const [pagingBusy, setPagingBusy] = useState(false);
  const [clockNow, setClockNow] = useState(0);
  const library = recordings.filter(r => (!libraryCourse || r.class.course.id === libraryCourse) &&
    (!librarySubject || r.subject === librarySubject) && (!libraryChapter || r.chapter === libraryChapter) &&
    (r.title + " " + (r.subject || "") + " " + (r.chapter || "")).toLowerCase().includes(search.toLowerCase()));
  async function loadMore(section: "classes" | "recordings") {
    if (pagingBusy) return;
    setPagingBusy(true);
    try {
      const count = section === "classes" ? classes.length : recordings.length;
      const data = await fetchMoreSection(userId, section, count) as Record<string, unknown>;
      if (section === "classes") {
        const items = data.classes as ClassItem[];
        setClasses(items);
        if (items.length <= count) setExhausted(old => ({ ...old, classes: true }));
      } else {
        const items = data.recordings as RecordingItem[];
        setRecordings(items);
        if (items.length <= count) setExhausted(old => ({ ...old, recordings: true }));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load more"); }
    finally { setPagingBusy(false); }
  }
  const loadData = useCallback(async (refresh = false, sections: ("courses" | "classes" | "recordings")[] = ["courses", "classes", "recordings"]) => {
    await Promise.all(sections.map(async section => {
      try {
        const data = await fetchSection(userId, section, refresh) as Record<string, unknown>;
        if (section === "courses") {
          const list = data.courses as CourseItem[];
          setCourses(list);
          if (list.length) setSelectedCourseId(old => old || list[0].id);
        } else if (section === "classes") setClasses(data.classes as ClassItem[]);
        else setRecordings(data.recordings as RecordingItem[]);
      } catch (e) { setError(e instanceof Error ? e.message : "Unable to load education"); }
    }));
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadData(false, ["courses", "classes"]); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    if (tab === "Recorded Tutorials") {
      const timer = window.setTimeout(() => { void loadData(false, ["recordings"]); }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [tab, loadData]);

  useEffect(() => {
    const initial = window.setTimeout(() => setClockNow(Date.now()), 0);
    const interval = window.setInterval(() => setClockNow(Date.now()), 30000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (role === "ADMIN") fetch("/api/admin/teachers").then(response => response.json()).then(data => setTeachers(data.teachers ?? [])).catch(() => undefined);
  }, [role]);

  useEffect(() => {
    if (!canManageClasses) return;
    const controller = new AbortController();
    fetch("/api/integrations/google", { cache: "no-store", signal: controller.signal }).then(response => response.ok ? response.json() : null).then(data => { if (data) setGoogleConnection(data); }).catch(() => undefined);
    return () => controller.abort();
  }, [canManageClasses]);

  useEffect(() => {
    let pending = false;
    const refresh = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try { await loadData(true, ["classes"]); } finally { pending = false; }
    };
    const interval = window.setInterval(refresh, 60000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  useEffect(() => {
    if (!canManageClasses || !selectedCourseId || managerPanel !== "class" || (sessionType === "COURSE" && classType !== "GOOGLE_MEET")) return;
    const controller = new AbortController();
    fetch(`/api/education/eligible-students?courseId=${encodeURIComponent(selectedCourseId)}`, { signal: controller.signal }).then(async r => { if (!r.ok) throw new Error("Unable to load course students"); return r.json(); }).then(d => setEligible(d.students || [])).catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [canManageClasses, selectedCourseId, managerPanel, sessionType, classType]);
  const filteredClasses = classes.filter(c => (!filters.teacher || c.teacher.email === filters.teacher) && (!filters.course || c.course.id === filters.course) && (!filters.subject || c.subject === filters.subject) && (!filters.provider || c.classType === filters.provider) && (!filters.session || c.sessionType === filters.session) && (!filters.status || c.status === filters.status) && (!filters.student || (c.sessionType === "COURSE" ? c.course.enrollments?.some(e => e.studentId === filters.student) : c.assignedStudentIds?.includes(filters.student))));
  const teacherClasses = useMemo(() => classes, [classes]);
  const priorityClass = useMemo(() => {
    const liveClass = classes.find((klass) => klass.status === "LIVE");
    if (liveClass) return liveClass;
    return [...classes]
      .filter((klass) => klass.status === "SCHEDULED")
      .sort((first, second) => new Date(first.scheduledAt).getTime() - new Date(second.scheduledAt).getTime())[0] ?? null;
  }, [classes]);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setCreatingCourse(true);
    setError(null);
    try {
      const res = await fetch("/api/education/courses", {
        method: editingCourseId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(editingCourseId ? { id: editingCourseId } : {}), title: courseTitle, description: courseDescription, ...(role === "ADMIN" ? { teacherId: courseTeacherId } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? `Unable to ${editingCourseId ? "update" : "create"} course`);
      setCourseTitle("");
      setCourseDescription("");
      setCourseTeacherId("");
      setEditingCourseId(null);
      await loadData(true, ["courses"]);
      setManagerPanel(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create course");
    } finally {
      setCreatingCourse(false);
    }
  }

  function beginEditCourse(course: CourseItem) {
    setEditingCourseId(course.id);
    setCourseTitle(course.title);
    setCourseDescription(course.description ?? "");
    setCourseTeacherId(course.teacher.id);
    setManagerPanel("course");
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    const url = deleteTarget.type === "course" ? `/api/education/courses?id=${encodeURIComponent(deleteTarget.id)}` : `/api/education/classes/${encodeURIComponent(deleteTarget.id)}`;
    const response = await fetch(url, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    setDeleting(false);
    setDeleteTarget(null);
    if (!response.ok) return setError(data?.error ?? `Unable to delete ${deleteTarget.type}`);
    await loadData(true, ["courses", "classes", "recordings"]);
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    setScheduling(true);
    setError(null);
    try {
      const scheduledAt = buildScheduledAtIso(classDate, classTime);
      if (!scheduledAt) {
        throw new Error("Please enter a valid date and time");
      }
      if (recurring && !editingClassId && (!recurrenceEndDate || (recurrenceFrequency === "WEEKLY" && recurrenceWeekdays.length === 0))) {
        throw new Error("Choose the last class date and at least one weekday for a weekly class.");
      }

      const recurringSchedule = recurring && !editingClassId ? {
        scheduleKey: scheduleKey.current || (scheduleKey.current = crypto.randomUUID()),
        recurrence: { frequency: recurrenceFrequency, weekdays: recurrenceWeekdays, endsAt: new Date(`${recurrenceEndDate}T23:59:59+05:30`).toISOString() },
      } : {};

      const res = await fetch(editingClassId ? `/api/education/classes/${editingClassId}` : "/api/education/classes", {
        method: editingClassId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          courseId: selectedCourseId,
          description,
          classType,
          subject, sessionType, assignedStudentIds,
          youtubeUrl: classType === "YOUTUBE_LIVE" ? youtubeLiveUrl : "",
          googleMeetUrl: classType === "GOOGLE_MEET" ? googleMeetUrl : "",
          scheduledAt,
          durationMinutes,
          ...(editingSeriesId ? { applyTo: applyToFuture ? "FUTURE" : "OCCURRENCE" } : {}),
          ...recurringSchedule,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202) throw new Error(data.error || "Google is still creating this meeting. Retry the same class in a moment.");
      if (!res.ok) throw new Error(data?.error ?? "Unable to save class");
      scheduleKey.current = "";
      resetClassForm();
      await loadData(true, ["classes"]);
      setManagerPanel(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save class");
    } finally {
      setScheduling(false);
    }
  }

  async function handleClassAction(klass: ClassItem, action: ClassLifecycleAction) {
    let applyTo = "OCCURRENCE";
    if (action === "cancel" && !window.confirm("Cancel this class? Students will no longer see it as joinable.")) {
      return;
    }
    if (action === "cancel" && klass.seriesId && klass.status === "SCHEDULED") {
      applyTo = window.confirm("Also cancel all future scheduled occurrences in this series? Choose Cancel to cancel this occurrence only.") ? "FUTURE" : "OCCURRENCE";
    }

    setClassActionBusy(`${klass.id}:${action}`);
    setError(null);
    try {
      const res = await fetch(`/api/education/classes/${klass.id}/${action}`, { method: "POST", ...(action === "cancel" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ applyTo }) } : {}) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? `Unable to ${action} class`);
      if (editingClassId === klass.id) {
        resetClassForm();
      }
      if (action === "start") router.push("/education/live/" + klass.id);
      await loadData(true, ["classes"]);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Unable to ${action} class`);
    } finally {
      setClassActionBusy(null);
    }
  }

  async function handleUploadRecording(e: React.FormEvent) {
    e.preventDefault();
    setUploadingRecording(true);
    setError(null);
    try {
      const finalVideoUrl = videoUrl.trim();
      if (!finalVideoUrl) throw new Error("Please provide a YouTube recording link");
      const res = await fetch("/api/education/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classId: selectedClassId, title: recordingTitle, description: recordingDescription, subject: recordingSubject, chapter: recordingChapter, videoUrl: finalVideoUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "Unable to add recording");
      setSelectedClassId("");
      setRecordingTitle("");
      setRecordingDescription("");
      setVideoUrl("");
      await loadData(true, ["recordings"]);
      setManagerPanel(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add recording");
    } finally {
      setUploadingRecording(false);
    }
  }

  function resetClassForm() {
    setEditingClassId(null);
    setEditingSeriesId(null);
    setApplyToFuture(false);
    setTitle("");
    setSubject(""); setSessionType("COURSE"); setAssignedStudentIds([]);
    setDescription("");
    setClassDate("");
    setClassTime("");
    setClassType("YOUTUBE_LIVE");
    setYoutubeLiveUrl("");
    setGoogleMeetUrl("");
    setDurationMinutes(45);
    setRecurring(false);
    setRecurrenceFrequency("WEEKLY");
    setRecurrenceWeekdays([]);
    setRecurrenceEndDate("");
    scheduleKey.current = "";
  }

  function beginEditClass(klass: ClassItem) {
    const parts = toLocalDateTimeParts(klass.scheduledAt);
    setEditingClassId(klass.id);
    setEditingSeriesId(klass.seriesId || null);
    setApplyToFuture(false);
    setSelectedCourseId(klass.course.id);
    setTitle(klass.title);
    setDescription(klass.description ?? "");
    setClassDate(parts.date);
    setClassTime(parts.time);
    setClassType(klass.classType);
    setSessionType(klass.sessionType); setSubject(klass.subject || ""); setAssignedStudentIds(klass.assignedStudentIds || []);
    setYoutubeLiveUrl(klass.youtubeVideoId ? `https://www.youtube.com/watch?v=${klass.youtubeVideoId}` : "");
    setGoogleMeetUrl(klass.googleMeetUrl ?? "");
    setDurationMinutes(klass.durationMinutes);
    document.getElementById("create-live-class")?.scrollIntoView({ block: "start" });
  }

  return (
    <main style={pageStyle} className="education-page">
      <section style={shellStyle} className="education-shell">
        <header className="academy-heading">
          <div><div style={eyebrowStyle}>SunniBrothers Academy</div>
          <h1>{canManageClasses ? "Teaching workspace" : "Learning workspace"}</h1>
          <p>{canManageClasses ? "Manage classes and connect with your students." : "Your classes, courses and tutorials."}</p></div>
        </header>
        <nav className="academy-nav" aria-label="Academy sections">
          {["Overview", "Live Classes", "Schedule", "Courses", ...(canManageClasses ? ["Students"] : []), "Recorded Tutorials"].map(item =>
            <button key={item} type="button" aria-pressed={tab === item} onClick={() => { setTab(item); setClassPage(0); setRecordingPage(0); }}>{item}</button>)}
        </nav>
        {tab === "Overview" && <div className="academy-stats">
          <article><strong>{classes.filter(c => new Date(c.scheduledAt).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}) === new Date().toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})).length}</strong><span>Today’s classes</span></article>
          <article><strong>{classes.filter(c => c.status === "LIVE").length}</strong><span>SBA rooms open</span></article>
          <article><strong>{courses.length}</strong><span>Courses</span></article>
        </div>}

        {error ? <div style={errorStyle} role="alert">{error}</div> : null}

        <section className="education-priority" aria-labelledby="next-class-title">
          <div className="education-priority__label"><Radio size={17} /><span>{priorityClass?.status === "LIVE" ? "SBA room open" : "Next class"}</span></div>
          {loading ? <p style={mutedStyle}>Loading your education schedule…</p> : priorityClass ? (
            <div className="education-priority__content">
              <div>
                <span className={`education-status education-status--${priorityClass.status.toLowerCase()}`}>{formatStatus(priorityClass.status)}</span>
                <h2 id="next-class-title">{priorityClass.title}</h2>
                <p>{priorityClass.subject ? `${priorityClass.subject} · ` : ""}{priorityClass.description || priorityClass.course.title}</p>
                <p>Teacher: {priorityClass.teacher.name || priorityClass.teacher.email}</p>
                {priorityClass.status === "SCHEDULED" && <p role="status">{clockNow ? `Starts in ${formatCountdown(priorityClass.scheduledAt, clockNow)}.` : "Class time will update shortly."} The meeting opens when your teacher starts the SBA classroom.</p>}
                {priorityClass.status === "LIVE" && <p role="status">The SBA classroom is open. Google Meet or YouTube may have a separate provider status.</p>}
                <div className="education-priority__meta"><span><CalendarDays size={15} /> {formatClassDateTime(priorityClass.scheduledAt)}</span><span>{priorityClass.durationMinutes} minutes</span><span>{classTypeLabels[priorityClass.classType].platform}</span></div>
              </div>
              <Link href={`/education/live/${priorityClass.id}`} onClick={() => track("class_join_clicked", { resourceId: priorityClass.id, metadata: { resourceType: "class", status: priorityClass.status } })} className="site-btn-primary">{canManageClasses ? getManagerOpenLabel(priorityClass.classType) : getStudentClassActionLabel(priorityClass)} <CirclePlay size={17} /></Link>
            </div>
          ) : (
            <div className="education-empty"><BookOpenCheck size={22} /><div><h2 id="next-class-title">No class is scheduled yet.</h2><p>Your next learning session will appear here when it is published.</p></div></div>
          )}
        </section>

        {canManageClasses ? <div className="sba-toolbar education-management"><div><strong>Teaching workspace</strong><p style={{marginTop:3,color:"#6c7d74",fontSize:12}}>Create only when you need to; keep the schedule in focus.</p></div><div className="sba-toolbar-group"><button className="site-btn-secondary" onClick={() => { setEditingCourseId(null); setCourseTitle(""); setCourseDescription(""); setCourseTeacherId(""); setManagerPanel("course"); }}>New course</button><button className="site-btn-primary" onClick={() => setQuickOpen(true)}>Start Live Class</button><button className="site-btn-secondary" onClick={() => { resetClassForm(); setManagerPanel("class"); }}>Schedule class</button><Link href="/education/settings/google" className="site-btn-secondary">Google Meet settings</Link><button className="site-btn-secondary" onClick={() => setManagerPanel("recording")}>Add YouTube recording</button></div></div> : null}

        {quickOpen && <QuickClassDialog courses={courses} onClose={() => setQuickOpen(false)} onSaved={() => { void loadData(true, ["classes"]); }} />}
        {canManageClasses && managerPanel ? (
          <div className="sba-dialog-backdrop" onMouseDown={() => setManagerPanel(null)}><div className="sba-dialog" onMouseDown={(event) => event.stopPropagation()}>
            {managerPanel === "course" ? <form onSubmit={handleCreateCourse}>
              <div style={smallLabelStyle}>Courses</div>
              <h2 style={sectionTitleStyle}>{editingCourseId ? "Edit course." : "Create course."}</h2>
              <div style={formGridStyle}>
                <input value={courseTitle} onChange={(e) => setCourseTitle(e.target.value)} required placeholder="Course title" style={inputStyle} />
                <textarea value={courseDescription} onChange={(e) => setCourseDescription(e.target.value)} rows={3} placeholder="Course description" style={inputStyle} />
                {role === "ADMIN" ? <select value={courseTeacherId} onChange={(e) => setCourseTeacherId(e.target.value)} required style={inputStyle}><option value="">Assign a teacher</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name || teacher.email}</option>)}</select> : null}
                <button type="submit" disabled={creatingCourse} style={primaryButton}>{creatingCourse ? "Saving..." : editingCourseId ? "Save Course" : "Create Course"}</button>
              </div>
            </form> : null}

            {managerPanel === "class" ? <form id="create-live-class" onSubmit={handleSaveClass}>
              <div style={smallLabelStyle}>Teacher Dashboard</div>
              <h2 style={sectionTitleStyle}>{editingClassId ? "Edit live class." : "Create live class."}</h2>
              <div style={formGridStyle}>
                <label style={fieldStyle}>
                  <span style={fieldLabelStyle}>Course</span>
                  <select aria-label="Course" value={selectedCourseId} onChange={(e) => { setSelectedCourseId(e.target.value); setAssignedStudentIds([]); }} required disabled={Boolean(editingSeriesId)} style={inputStyle}>
                    <option value="">{courses.length === 0 ? "Create a course first" : "Select course"}</option>
                    {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                </label>

                <label style={fieldStyle}>
                  <span style={fieldLabelStyle}>Title</span>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Quran Tafseer" style={inputStyle} />
                </label>

                <label style={fieldStyle}>
                  <span style={fieldLabelStyle}>Description</span>
                  <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Class description" style={inputStyle} />
                </label>

                <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                  <label style={fieldStyle}>
                    <span style={fieldLabelStyle}>Date (IST)</span>
                    <input type="date" value={classDate} min={toDateInputValue(new Date())} onChange={(e) => setClassDate(e.target.value)} required style={inputStyle} />
                  </label>
                  <label style={fieldStyle}>
                    <span style={fieldLabelStyle}>Time (India Standard Time)</span>
                    <input type="time" value={classTime} onChange={(e) => setClassTime(e.target.value)} required style={inputStyle} />
                  </label>
                  <label style={fieldStyle}>
                    <span style={fieldLabelStyle}>Duration</span>
                    <input type="number" min={15} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} required style={inputStyle} />
                  </label>
                </div>

                {!editingClassId ? <div style={{ ...fieldStyle, display: "grid", gap: 10 }}>
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={recurring} onChange={e => setRecurring(e.target.checked)} /> Repeat this class</label>
                  {recurring && <>
                    <label style={fieldStyle}>Repeat<select value={recurrenceFrequency} onChange={e => setRecurrenceFrequency(e.target.value as "DAILY" | "WEEKLY")} style={inputStyle}><option value="WEEKLY">Weekly</option><option value="DAILY">Daily</option></select></label>
                    {recurrenceFrequency === "WEEKLY" && <fieldset style={{ display: "flex", gap: 10, flexWrap: "wrap", border: "1px solid #d6ded9", borderRadius: 12, padding: 12 }}><legend>On these days</legend>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, index) => <label key={day} style={{ display: "flex", gap: 5, alignItems: "center" }}><input type="checkbox" checked={recurrenceWeekdays.includes(index)} onChange={e => setRecurrenceWeekdays(current => e.target.checked ? [...current, index].sort() : current.filter(value => value !== index))} />{day}</label>)}</fieldset>}
                    <label style={fieldStyle}>Last class date (IST)<input type="date" value={recurrenceEndDate} onChange={e => setRecurrenceEndDate(e.target.value)} required style={inputStyle} /></label>
                    <small style={helpTextStyle}>The schedule creates individual class occurrences, validates each one for conflicts and can be edited or cancelled occurrence by occurrence. Up to 100 occurrences per series.</small>
                  </>}
                </div> : null}
                {editingSeriesId && <label style={fieldStyle}>Apply changes to<select value={applyToFuture ? "FUTURE" : "OCCURRENCE"} onChange={e => setApplyToFuture(e.target.value === "FUTURE")} style={inputStyle}><option value="OCCURRENCE">This occurrence only</option><option value="FUTURE">This and future scheduled occurrences</option></select></label>}

                <label style={fieldStyle}><span>Subject</span><input maxLength={120} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="e.g. Algebra" style={inputStyle}/></label>
                <label style={fieldStyle}><span>Session type</span><select aria-label="Session type" value={sessionType} onChange={e=>{setSessionType(e.target.value);setAssignedStudentIds([]);}} style={inputStyle}><option value="COURSE">Whole course</option><option value="INDIVIDUAL">Individual tuition (one student)</option><option value="GROUP">Group tuition (two or more students)</option><option value="DOUBT_CLEARING">Doubt-clearing session</option></select></label>
                {sessionType !== "COURSE" && <fieldset style={{border:0,maxHeight:260,overflowY:"auto"}}><legend>Assign enrolled students</legend>{eligible.length ? eligible.map(s=><label key={s.id} style={{display:"flex",alignItems:"center",gap:8,padding:8}}><input type="checkbox" checked={assignedStudentIds.includes(s.id)} onChange={e=>setAssignedStudentIds(old=>e.target.checked ? sessionType === "INDIVIDUAL" ? [s.id] : [...old,s.id] : old.filter(id=>id!==s.id))}/>{s.name || s.email}</label>) : <p>No active students enrolled in this course.</p>}</fieldset>}
                <div style={fieldStyle}>
                  <span style={fieldLabelStyle}>Class Type</span>
                  <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                    {(["YOUTUBE_LIVE", "GOOGLE_MEET"] as ClassType[]).map((type) => (
                      <button key={type} type="button" onClick={() => setClassType(type)} style={classTypeOptionStyle(classType === type)}>
                        <span style={{ display: "block", fontSize: 16, fontWeight: 900, color: "#173127" }}>{classTypeLabels[type].title}</span>
                        <span style={{ display: "block", marginTop: 4, color: "#1a6045", fontWeight: 800 }}>{classTypeLabels[type].platform}</span>
                        <span style={{ display: "block", marginTop: 8, color: "#586a62", lineHeight: 1.5 }}>{classTypeLabels[type].description}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {classType === "YOUTUBE_LIVE" ? (
                  <label style={fieldStyle}>
                    <span style={fieldLabelStyle}>YouTube Live URL</span>
                    <input value={youtubeLiveUrl} onChange={(e) => setYoutubeLiveUrl(e.target.value)} required placeholder="https://youtube.com/live/VIDEO_ID" style={inputStyle} />
                    <span style={helpTextStyle}>Create your broadcast in <a href="https://studio.youtube.com/" target="_blank" rel="noopener noreferrer">YouTube Studio</a>, then paste its URL here. Starting the SBA classroom does not start the YouTube broadcast.</span>
                    {!extractYouTubeVideoId(youtubeLiveUrl) && youtubeLiveUrl ? <span style={helpTextStyle}>Enter a valid YouTube URL to preview it.</span> : null}
                    <span style={helpTextStyle}>Start your broadcast in YouTube Studio separately, then start the classroom on SBA. Unlisted videos can be shared outside SBA.</span>
                    <a href="https://studio.youtube.com/" target="_blank" rel="noopener noreferrer">Open YouTube Studio</a>
                    {youtubeLiveUrl && !extractYouTubeVideoId(youtubeLiveUrl) ? <span role="alert" style={{ color: "#991b1b" }}>Enter a valid YouTube watch, live, or short URL.</span> : null}
                  </label>
                ) : (
                  <label style={fieldStyle}>
                    <span style={fieldLabelStyle}>Google Meet URL {googleConnection?.connected ? "(optional)" : "(required)"}</span>
                    <input aria-label="Google Meet URL" required={!googleConnection?.connected} value={googleMeetUrl} onChange={(e) => setGoogleMeetUrl(e.target.value)} placeholder={googleConnection?.connected ? "Paste an existing Meet link, or leave blank for automatic creation" : "Paste an existing Meet link"} style={inputStyle} />
                    <span style={helpTextStyle}>{googleConnection?.connected ? `Connected as ${googleConnection.googleEmail}. SBA creates a fresh meeting space when a teacher starts this class.` : googleConnection?.configured ? <>Connect a Google account in <a href="/education/settings/google">Google Meet settings</a> for automatic creation, or paste an existing link.</> : "Automatic Meet creation is unavailable in this environment. Paste an existing Meet link."}</span>
                    {((sessionType === "COURSE" ? eligible.length : assignedStudentIds.length) + 1 > 100) || (durationMinutes > 60 && (sessionType === "COURSE" ? eligible.length : assignedStudentIds.length) + 1 >= 3) ? <span role="status" style={warningChipStyle}>This setup exceeds the free personal Meet guideline of 100 participants or 60 minutes for meetings with three or more people.</span> : null}
                  </label>
                )}

                <div style={actionRowStyle}>
                  <button type="submit" disabled={scheduling} style={primaryButton}>{scheduling ? "Saving..." : editingClassId ? "Save Changes" : "Publish Class"}</button>
                  {editingClassId ? <button type="button" onClick={resetClassForm} style={secondaryButton}>Cancel Edit</button> : null}
                </div>
              </div>
            </form> : null}

            {managerPanel === "recording" ? <form onSubmit={handleUploadRecording}>
              <div style={smallLabelStyle}>Recordings</div>
              <h2 style={sectionTitleStyle}>Add a YouTube recording.</h2>
              <div style={formGridStyle}>
                <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} required style={inputStyle}>
                  <option value="">{teacherClasses.length === 0 ? "Schedule a class first" : "Select class"}</option>
                  {teacherClasses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                <input value={recordingTitle} onChange={(e) => setRecordingTitle(e.target.value)} required placeholder="Recording title" style={inputStyle} />
                <label>Subject (optional)<input maxLength={100} value={recordingSubject} onChange={e => setRecordingSubject(e.target.value)} style={inputStyle} /></label>
                <label>Chapter (optional)<input maxLength={100} value={recordingChapter} onChange={e => setRecordingChapter(e.target.value)} style={inputStyle} /></label>
                <textarea rows={2} value={recordingDescription} onChange={(e) => setRecordingDescription(e.target.value)} placeholder="Description" style={inputStyle} />
                <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="YouTube recording URL" style={inputStyle} />
                <button type="submit" disabled={uploadingRecording} style={primaryButton}>{uploadingRecording ? "Saving..." : "Save Recording"}</button>
              </div>
            </form> : null}
            <div className="sba-dialog-actions"><button type="button" className="site-btn-secondary" onClick={() => setManagerPanel(null)}>Close</button></div>
          </div></div>
        ) : null}

        {(tab === "Overview" || tab === "Courses" || tab === "Students") && <section style={panelStyle} className="education-section">
          <div style={smallLabelStyle}>Courses</div>
          <h2 style={sectionTitleStyle}>{role === "STUDENT" ? "My courses and catalog." : "Course catalog."}</h2>
          {loading ? <p style={mutedStyle}>Loading courses...</p> : courses.length === 0 ? <p style={mutedStyle}>No courses available yet.</p> : (
            <div style={{ display: "grid", gap: 14, marginTop: 18 }}>
              {courses.map((course) => (
                <div key={course.id} className="education-content-card" style={contentCardStyle}>
                  <h3 style={{ fontSize: 24, lineHeight: 1.04, color: "#173127", fontFamily: "var(--font-playfair), Georgia, serif" }} onClick={() => track("course_viewed", { resourceId: course.id, metadata: { resourceType: "course" } })}>{course.title}</h3>
                  <p style={{ marginTop: 8, color: "#586a62", lineHeight: 1.7 }}>{course.description || "No description"}</p>
                  <p style={{ marginTop: 8, color: "#7a8a83", fontSize: 14 }}>Teacher: {course.teacher.name || course.teacher.email}</p>
                  {canManageClasses ? <div style={{...actionRowStyle,marginTop:12}}><button type="button" style={secondaryButton} onClick={() => beginEditCourse(course)}><Pencil size={15}/> Edit</button>{role === "ADMIN" ? <button type="button" style={dangerButton} onClick={() => setDeleteTarget({type:"course",id:course.id,title:course.title})}><Trash2 size={15}/> Delete</button> : null}</div> : null}
                  {role === "STUDENT" && <p style={{ marginTop: 12 }}>{course.isEnrolled ? "Enrolled" : "Contact the academy to request enrollment."}</p>}
                </div>
              ))}
            </div>
          )}
        </section>}

        {(tab === "Overview" || tab === "Live Classes" || tab === "Schedule") && <section style={panelStyle} className="education-section">
          <div style={smallLabelStyle}>Upcoming Classes</div>
          <h2 style={sectionTitleStyle}>Live class schedule.</h2>
          {canManageClasses && <><p>{classes.filter(c=>c.sessionType==="INDIVIDUAL").length} individual · {classes.filter(c=>c.sessionType==="GROUP").length} group sessions · {classes.filter(c=>new Date(c.scheduledAt).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})===new Date().toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})).length} classes today</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:8,marginTop:12}}>{([['teacher','Teacher',classes.map(c=>[c.teacher.email,c.teacher.name||c.teacher.email])],['course','Course',classes.map(c=>[c.course.id,c.course.title])],['subject','Subject',classes.filter(c=>c.subject).map(c=>[c.subject!,c.subject!])],['provider','Provider',[['GOOGLE_MEET','Google Meet'],['YOUTUBE_LIVE','YouTube Live']]],['session','Session type',['COURSE','INDIVIDUAL','GROUP','DOUBT_CLEARING'].map(s=>[s,s])],['status','Status',['SCHEDULED','LIVE','ENDED','CANCELLED'].map(s=>[s,s])],['student','Student',classes.flatMap(c=>(c.course.enrollments||[]).map(e=>[e.studentId,e.student.name||e.studentId]))]] as [string,string,string[][]][]).map(([key,label,options])=><label key={key} style={{display:"grid",gap:5,minWidth:0}}>{label}<select style={{width:"100%"}} aria-label={`Filter by ${label.toLowerCase()}`} value={filters[key]||""} onChange={e=>setFilters(old=>({...old,[key]:e.target.value}))}><option value="">All</option>{[...new Map(options.map(o=>[o[0],o])).values()].map(([value,text])=><option value={value} key={value}>{text}</option>)}</select></label>)}</div></>}

          {!loading && classes.length > 0 && filteredClasses.length === 0 && <p>No sessions match these filters.</p>}
          {loading ? <p style={mutedStyle}>Loading classes...</p> : classes.length === 0 ? <p style={mutedStyle}>No upcoming classes yet.</p> : (
            <div style={{ display: "grid", gap: 16, marginTop: 20 }}>
              {filteredClasses.slice(classPage*12,(classPage+1)*12).map((klass) => {
                const mediaError = canManageClasses ? getClassMediaError(klass) : null;

                return (
                <div key={klass.id} className="education-content-card" style={contentCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 18, flexWrap: "wrap", alignItems: "start" }}>
                    <div style={{ minWidth: 240, flex: "1 1 360px" }}>
                      <h3 style={{ fontSize: 28, lineHeight: 1.02, color: "#173127", fontFamily: "var(--font-playfair), Georgia, serif" }}>{klass.title}</h3>
                      <p style={{ marginTop: 10, color: "#586a62", lineHeight: 1.7 }}>{klass.subject ? `${klass.subject} · ` : ""}{klass.sessionType.replaceAll("_", " ")} · {klass.description || "No description"}</p>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                        <span style={softChipStyle}>{formatClassDateTime(klass.scheduledAt)}</span>
                        <span style={softChipStyle}>{classTypeLabels[klass.classType].title}</span>
                        <span style={softChipStyle}>{classTypeLabels[klass.classType].platform}</span>
                        <span className={`education-status education-status--${klass.status.toLowerCase()}`}>{formatStatus(klass.status)}</span>
                        {klass.seriesId ? <span style={softChipStyle}>Recurring · #{(klass.seriesIndex ?? 0) + 1}</span> : null}
                        {mediaError ? <span style={warningChipStyle}>Missing live link</span> : null}
                      </div>
                      <p style={{ marginTop: 10, color: "#7a8a83", fontSize: 14 }}>
                        {klass.durationMinutes} minutes - Course: {klass.course.title} - Teacher: {klass.teacher.name || klass.teacher.email}
                      </p>
                    </div>
                    <div style={actionRowStyle}>
                      <Link prefetch={false} href={`/education/live/${klass.id}`} onClick={() => track("class_join_clicked", { resourceId: klass.id, metadata: { resourceType: "class", status: klass.status } })} style={primaryButton}>
                        {canManageClasses ? getManagerOpenLabel(klass.classType) : getStudentClassActionLabel(klass)}
                      </Link>
                      {canManageClasses ? (
                        <>
                          <button type="button" onClick={() => { beginEditClass(klass); setManagerPanel("class"); }} disabled={klass.status === "ENDED" || klass.status === "CANCELLED"} style={secondaryButton}>Edit</button>
                          {klass.status === "SCHEDULED" ? (
                            <button type="button" onClick={() => handleClassAction(klass, "start")} disabled={classActionBusy === `${klass.id}:start` || Boolean(mediaError)} title={mediaError ?? undefined} style={secondaryButton}>
                              {classActionBusy === `${klass.id}:start` ? "Starting..." : mediaError ? "Add Link First" : "Start Class"}
                            </button>
                          ) : null}
                          {klass.status === "LIVE" ? (
                            <button type="button" onClick={() => handleClassAction(klass, "end")} disabled={classActionBusy === `${klass.id}:end`} style={secondaryButton}>
                              {classActionBusy === `${klass.id}:end` ? "Ending..." : "End Class"}
                            </button>
                          ) : null}
                          {(klass.status === "SCHEDULED" || klass.status === "LIVE") ? (
                            <button type="button" onClick={() => handleClassAction(klass, "cancel")} disabled={classActionBusy === `${klass.id}:cancel`} style={dangerButton}>
                              {classActionBusy === `${klass.id}:cancel` ? "Cancelling..." : "Cancel"}
                            </button>
                          ) : null}
                          {role === "ADMIN" ? <button type="button" onClick={() => setDeleteTarget({type:"class",id:klass.id,title:klass.title})} style={dangerButton}><Trash2 size={15}/> Delete</button> : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
          {filteredClasses.length > 12 && <div className="academy-nav"><button disabled={!classPage} onClick={() => setClassPage(p=>p-1)}>Previous</button><button disabled={(classPage+1)*12 >= filteredClasses.length} onClick={() => setClassPage(p=>p+1)}>Next</button></div>}
          {classes.length >= 50 && !exhausted.classes && <button className="site-btn-secondary" disabled={pagingBusy} onClick={() => void loadMore("classes")}>{pagingBusy ? "Loading…" : "Load more classes"}</button>}
        </section>}

        {tab === "Recorded Tutorials" && <section style={panelStyle} className="education-section">
          <div style={smallLabelStyle}>Recorded Sessions</div>
          <h2 style={sectionTitleStyle}>Lesson library.</h2>
          <div className="academy-filters">
            <input aria-label="Search tutorials" placeholder="Search tutorials" value={search} onChange={e => { setSearch(e.target.value); setRecordingPage(0); }} />
            {([["Course",libraryCourse,setLibraryCourse,recordings.map(r=>[r.class.course.id,r.class.course.title])],["Subject",librarySubject,setLibrarySubject,recordings.filter(r=>r.subject).map(r=>[r.subject!,r.subject!])],["Chapter",libraryChapter,setLibraryChapter,recordings.filter(r=>r.chapter).map(r=>[r.chapter!,r.chapter!])]] as [string,string,(v:string)=>void,string[][]][]).map(([label,value,set,options]) => <select key={label} aria-label={"Filter tutorials by " + label.toLowerCase()} value={value} onChange={e=>{set(e.target.value);setRecordingPage(0);}}><option value="">All {label.toLowerCase()}s</option>{[...new Map(options.map(o=>[o[0],o[1]])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>)}
          </div>
          {loading ? <p style={mutedStyle}>Loading recordings...</p> : recordings.length === 0 ? <p style={mutedStyle}>No recordings uploaded yet.</p> : (
            <div style={{ display: "grid", gap: 18, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", marginTop: 20 }}>
              {library.slice(recordingPage*12,(recordingPage+1)*12).map((rec) => (
                <article key={rec.id} className="education-content-card" style={contentCardStyle}>
                  {(rec.youtubeVideoId || extractYouTubeVideoId(rec.videoUrl)) ? <img loading="lazy" alt="" src={"https://i.ytimg.com/vi/" + (rec.youtubeVideoId || extractYouTubeVideoId(rec.videoUrl)) + "/hqdefault.jpg"} style={{width:"100%",aspectRatio:"16/9",objectFit:"cover",borderRadius:12}} /> : <p>Recording</p>}
                  <h3 style={{ marginTop: 14, fontSize: 24, lineHeight: 1.04, color: "#173127", fontFamily: "var(--font-playfair), Georgia, serif" }}>{rec.title}</h3>
                  <p style={{ marginTop: 8, color: "#586a62", lineHeight: 1.7 }}>{rec.description || "No description"}</p>
                  <p style={{ marginTop: 10, color: "#7a8a83", fontSize: 14 }}>Course: {rec.class.course.title} · {rec.subject || "General"} · {rec.chapter || rec.class.title}</p>
                  <Link prefetch={false} href={`/education/recordings/${rec.id}`} onClick={() => track("recording_viewed", { resourceId: rec.id, metadata: { resourceType: "recording" } })} style={{ ...primaryButton, marginTop: 14, display: "inline-flex" }}>{role === "STUDENT" ? rec.completed ? "Review tutorial · Completed" : "Continue Learning" : "Open Recording"}</Link>
                </article>
              ))}
            </div>
          )}
          {library.length > 12 && <div className="academy-nav"><button disabled={!recordingPage} onClick={()=>setRecordingPage(p=>p-1)}>Previous</button><button disabled={(recordingPage+1)*12 >= library.length} onClick={()=>setRecordingPage(p=>p+1)}>Next</button></div>}
          {recordings.length >= 50 && !exhausted.recordings && <button className="site-btn-secondary" disabled={pagingBusy} onClick={() => void loadMore("recordings")}>{pagingBusy ? "Loading…" : "Load more tutorials"}</button>}
        </section>}
        <SbaConfirmDialog open={!!deleteTarget} title={`Delete ${deleteTarget?.title ?? "item"}?`} description={deleteTarget?.type === "course" ? "Courses with classes or enrollments are retained to protect learning history." : "Classes with attendance, questions, or recordings are cancelled instead of being destroyed."} confirmLabel="Continue" busy={deleting} onCancel={() => setDeleteTarget(null)} onConfirm={handleDelete}/>
      </section>

      <style>{`
        @media (min-width: 980px) {
          .edu-hero-grid {
            grid-template-columns: minmax(0, 0.95fr) minmax(420px, 1.05fr) !important;
          }
          .edu-form-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }
      `}</style>
    </main>
  );
}

function buildScheduledAtIso(dateValue: string, timeValue: string): string | null {
  if (!dateValue || !timeValue) return null;
  const scheduledAt = new Date(`${dateValue}T${timeValue}:00+05:30`);
  return Number.isNaN(scheduledAt.getTime()) ? null : scheduledAt.toISOString();
}

function toLocalDateTimeParts(value: string): { date: string; time: string } {
  const india = new Date(new Date(value).getTime() + 330 * 60000);
  return { date: india.toISOString().slice(0, 10), time: india.toISOString().slice(11, 16) };
}

function toDateInputValue(date: Date): string {
  return new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatClassDateTime(value: string): string {
  return new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", timeZoneName: "short", weekday: "long", hour: "numeric", minute: "2-digit", month: "short", day: "numeric" });
}

function formatStatus(status: ClassStatus): string {
  if (status === "LIVE") return "SBA room open";
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function formatCountdown(value: string, now: number): string {
  const remaining = Math.max(0, new Date(value).getTime() - now);
  if (remaining < 60000) return "soon";
  const minutes = Math.floor(remaining / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${rest}m` : `${rest}m`;
}

function getManagerOpenLabel(classType: ClassType): string {
  return classType === "GOOGLE_MEET" ? "Open Meeting" : "Open Class";
}

function getStudentClassActionLabel(klass: ClassItem): string {
  if (klass.status === "LIVE") {
    return klass.classType === "GOOGLE_MEET" ? "Join Meeting" : "Watch Now";
  }
  if (klass.status === "ENDED") return "View Summary";
  if (klass.status === "CANCELLED") return "View Status";
  return "View Details";
}

function getClassMediaError(klass: Pick<ClassItem, "classType" | "youtubeVideoId" | "googleMeetUrl" | "status">): string | null {
  if (klass.classType === "YOUTUBE_LIVE" && !klass.youtubeVideoId) {
    return "YouTube Live classes need a YouTube URL before they can start.";
  }
  if (klass.classType === "GOOGLE_MEET" && !klass.googleMeetUrl && klass.status !== "SCHEDULED") {
    return "Google Meet classes need a Meet URL before they can start.";
  }
  return null;
}

function classTypeOptionStyle(active: boolean): React.CSSProperties {
  return {
    textAlign: "left",
    borderRadius: 18,
    border: active ? "1px solid rgba(26,96,69,0.55)" : "1px solid rgba(20,42,31,0.10)",
    background: active ? "rgba(26,96,69,0.09)" : "rgba(255,255,255,0.88)",
    padding: "16px 16px",
    cursor: "pointer",
    boxShadow: active ? "0 12px 30px rgba(20,40,30,0.10)" : "none",
  };
}

const pageStyle: React.CSSProperties = { minHeight: "100vh", padding: "24px 16px 84px", background: "var(--background)" };
const shellStyle: React.CSSProperties = { maxWidth: 1320, margin: "0 auto", display: "grid", gap: 22 };
const eyebrowStyle: React.CSSProperties = { display: "inline-flex", padding: "8px 14px", borderRadius: 999, background: "rgba(26,96,69,0.08)", color: "#1a6045", fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase" };
const smallLabelStyle: React.CSSProperties = { color: "#1a6045", fontSize: 12, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase" };
const sectionTitleStyle: React.CSSProperties = { marginTop: 14, fontSize: "clamp(2rem, 4vw, 3.4rem)", lineHeight: 1.02, color: "#142a1f", fontFamily: "var(--font-playfair), Georgia, serif" };
const panelStyle: React.CSSProperties = { borderRadius: "var(--radius-panel)", padding: "clamp(20px, 3vw, 32px)", background: "var(--surface-strong)", border: "1px solid var(--line)", boxShadow: "var(--shadow-soft)" };
const formGridStyle: React.CSSProperties = { display: "grid", gap: 14, marginTop: 22 };
const fieldStyle: React.CSSProperties = { display: "grid", gap: 6 };
const fieldLabelStyle: React.CSSProperties = { fontSize: 13, color: "#475569", fontWeight: 700 };
const inputStyle: React.CSSProperties = { padding: "14px 16px", borderRadius: 18, border: "1px solid rgba(20,42,31,0.10)", background: "rgba(255,255,255,0.94)", fontSize: 16, width: "100%" };
const helpTextStyle: React.CSSProperties = { color: "#66776f", fontSize: 13, lineHeight: 1.6 };
const softChipStyle: React.CSSProperties = { borderRadius: 999, padding: "7px 10px", background: "rgba(26,96,69,0.08)", color: "#1a6045", fontSize: 12, fontWeight: 800 };
const warningChipStyle: React.CSSProperties = { borderRadius: 999, padding: "7px 10px", background: "#fffbeb", color: "#92400e", fontSize: 12, fontWeight: 800 };
const actionRowStyle: React.CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" };
const primaryButton: React.CSSProperties = { width: "fit-content", minHeight: 44, border: "1px solid var(--brand-strong)", cursor: "pointer", textDecoration: "none", background: "var(--brand-strong)", color: "white", borderRadius: 12, padding: "11px 18px", fontWeight: 750, fontSize: 15 };
const secondaryButton: React.CSSProperties = { width: "fit-content", minHeight: 44, border: "1px solid var(--line-strong)", cursor: "pointer", textDecoration: "none", background: "var(--surface-strong)", color: "var(--brand-strong)", borderRadius: 12, padding: "10px 15px", fontWeight: 750, fontSize: 14 };
const dangerButton: React.CSSProperties = { width: "fit-content", border: "1px solid rgba(153,27,27,0.18)", cursor: "pointer", textDecoration: "none", background: "rgba(153,27,27,0.08)", color: "#991b1b", borderRadius: 999, padding: "12px 16px", fontWeight: 800, fontSize: 14 };
const mutedStyle: React.CSSProperties = { marginTop: 18, color: "#66776f", lineHeight: 1.7 };
const contentCardStyle: React.CSSProperties = { borderRadius: 16, padding: "20px", background: "var(--surface)", border: "1px solid var(--line)" };
const errorStyle: React.CSSProperties = { color: "#b42318", background: "rgba(244,67,54,0.08)", border: "1px solid rgba(244,67,54,0.16)", borderRadius: 16, padding: "12px 14px" };
