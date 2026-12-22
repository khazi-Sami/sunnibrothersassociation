"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { extractYouTubeVideoId } from "@/lib/education/videoLinks";
import { normalizeGoogleMeetUrl } from "@/lib/education/videoLinks";

export default function QuickClassDialog({ courses, onClose, onSaved }: {
  courses: { id: string; title: string }[]; onClose: () => void; onSaved: () => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef<string>("");
  const scheduleKey = useRef<string>("");
  const busy = useRef(false);
  const [mode, setMode] = useState<"now" | "later">("now");
  const [platform, setPlatform] = useState<"YOUTUBE_LIVE" | "GOOGLE_MEET">("YOUTUBE_LIVE");
  const [url, setUrl] = useState("");
  const [duration, setDuration] = useState(45);
  const [session, setSession] = useState("COURSE");
  const [selectedCourse, setCourse] = useState("");
  const course = selectedCourse || courses[0]?.id || "";
  const [students, setStudents] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [googleConnection, setGoogleConnection] = useState<{ configured: boolean; connected: boolean; googleEmail: string | null } | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [frequency, setFrequency] = useState<"DAILY" | "WEEKLY">("WEEKLY");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [recurrenceEnd, setRecurrenceEnd] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const valid = !!(platform === "YOUTUBE_LIVE" ? extractYouTubeVideoId(url) : url ? normalizeGoogleMeetUrl(url) : googleConnection?.connected);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (!course || (session === "COURSE" && platform !== "GOOGLE_MEET")) return;
    const controller = new AbortController();
    fetch("/api/education/eligible-students?courseId=" + encodeURIComponent(course), { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error("Unable to load students"); return r.json(); })
      .then(d => setStudents(d.students || [])).catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [course, session, platform]);
  useEffect(() => {
    if (platform !== "GOOGLE_MEET") return;
    const controller = new AbortController();
    fetch("/api/integrations/google", { cache: "no-store", signal: controller.signal }).then(r => r.ok ? r.json() : null).then(d => { if (d) setGoogleConnection(d); }).catch(() => undefined);
    return () => controller.abort();
  }, [platform]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current || !valid || (mode === "later" && recurring && !recurrenceEnd) || (mode === "later" && recurring && frequency === "WEEKLY" && weekdays.length === 0)) return;
    busy.current = true;
    setSaving(true); setError("");
    const form = new FormData(e.currentTarget);
    if (!key.current) key.current = crypto.randomUUID();
    try {
      const scheduledAt = mode === "later" ? new Date(String(form.get("date")) + "+05:30").toISOString() : undefined;
      const scheduleBody = { title: form.get("title"), courseId: course, classType: platform,
        youtubeUrl: platform === "YOUTUBE_LIVE" ? url : "", googleMeetUrl: platform === "GOOGLE_MEET" ? url : "",
        durationMinutes: Number(form.get("duration")), sessionType: session, assignedStudentIds: selected,
        startNow: mode === "now", requestKey: key.current, scheduledAt,
        ...(recurring && mode === "later" ? { scheduleKey: scheduleKey.current || (scheduleKey.current = crypto.randomUUID()), recurrence: { frequency, weekdays, endsAt: new Date(recurrenceEnd + "T23:59:59+05:30").toISOString() } } : {}) };
      const response = await fetch("/api/education/classes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(scheduleBody) });
      const data = await response.json();
      if (response.status === 202) throw new Error(data.error || "Google is still creating this meeting. Wait a moment and retry the same class.");
      if (!response.ok) throw new Error(data.error || "Unable to create class");
      if (!data.class?.id) throw new Error("The class is not ready yet. Retry this same request in a moment.");
      key.current = "";
      scheduleKey.current = "";
      onSaved(); onClose();
      if (mode === "now") router.push("/education/live/" + data.class.id);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create class"); }
    finally { busy.current = false; setSaving(false); }
  }
  return <dialog ref={dialog} className="quick-class" onCancel={onClose}>
    <form onSubmit={submit}>
      <header><div><h2>Create a class</h2><p>Start immediately or schedule for later.</p></div><button type="button" onClick={onClose} aria-label="Close">×</button></header>
      <div className="quick-tabs">{(["now", "later"] as const).map(m => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === "now" ? "Start Now" : "Schedule Later"}</button>)}</div>
      <fieldset><legend>Platform</legend>{(["YOUTUBE_LIVE", "GOOGLE_MEET"] as const).map(p => <label key={p}><input type="radio" checked={platform === p} onChange={() => { setPlatform(p); setUrl(""); }} /> {p === "YOUTUBE_LIVE" ? "YouTube Live" : "Google Meet"}</label>)}</fieldset>
      <label>Course<select required value={course} onChange={e => { setCourse(e.target.value); setSelected([]); }}>{courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      <label>Class title<input name="title" required maxLength={160} placeholder="Enter class title" /></label>
      <label><span>{platform === "YOUTUBE_LIVE" ? "YouTube Live URL" : "Google Meet URL (optional when connected)"} {platform === "YOUTUBE_LIVE" && <a target="_blank" rel="noopener noreferrer" href="https://studio.youtube.com/">Open YouTube Studio ↗</a>}</span>
        <input required={platform === "YOUTUBE_LIVE" || !googleConnection?.connected} value={url} onChange={e => setUrl(e.target.value)} placeholder={platform === "YOUTUBE_LIVE" ? "Paste YouTube Live link" : "Paste an existing Meet link, or leave blank for automatic creation"} />
        {platform === "GOOGLE_MEET" && <small>{googleConnection?.connected ? `Connected as ${googleConnection.googleEmail}. A new Meet space is created when this class starts.` : googleConnection?.configured ? <><a href="/education/settings/google">Connect a Google account</a> for automatic links, or paste an existing Meet link.</> : "Paste an existing Meet link. Automatic creation is unavailable in this environment."}</small>}
        {url && !valid && <small role="alert">Enter a valid {platform === "YOUTUBE_LIVE" ? "YouTube" : "Google Meet"} URL.</small>}
      </label>
      <label>Duration<select name="duration" value={duration} onChange={e => setDuration(Number(e.target.value))}>{[15,30,45,60,90,120].map(n => <option key={n} value={n}>{n} minutes</option>)}</select></label>
      {mode === "later" && <>
        <label>Date and time (IST)<input name="date" type="datetime-local" required /></label>
        <label><input type="checkbox" checked={recurring} onChange={e => setRecurring(e.target.checked)} /> Repeat this class</label>
        {recurring && <><label>Repeat<select value={frequency} onChange={e => setFrequency(e.target.value as "DAILY" | "WEEKLY")}><option value="WEEKLY">Weekly</option><option value="DAILY">Daily</option></select></label>
          {frequency === "WEEKLY" && <fieldset><legend>On these days</legend>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, index) => <label key={day}><input type="checkbox" checked={weekdays.includes(index)} onChange={e => setWeekdays(current => e.target.checked ? [...current, index].sort() : current.filter(value => value !== index))} /> {day}</label>)}</fieldset>}
          <label>Last class date (IST)<input type="date" min={new Date().toISOString().slice(0,10)} value={recurrenceEnd} onChange={e => setRecurrenceEnd(e.target.value)} required /></label>
          <small>Up to 100 class occurrences can be created in one series.</small></>}
      </>}
      <details><summary>Session and student assignment</summary>
        <label>Session type<select value={session} onChange={e => { setSession(e.target.value); setSelected([]); }}><option value="COURSE">Whole course</option><option value="INDIVIDUAL">Individual</option><option value="GROUP">Group</option><option value="DOUBT_CLEARING">Doubt clearing</option></select></label>
        {session !== "COURSE" && students.map(s => <label key={s.id}><input type="checkbox" checked={selected.includes(s.id)} onChange={e => setSelected(old => e.target.checked ? session === "INDIVIDUAL" ? [s.id] : [...old, s.id] : old.filter(id => id !== s.id))} /> {s.name || s.email}</label>)}
      </details>
      <small>Start the broadcast or meeting with its provider separately. SBA controls classroom access.</small>
      {platform === "GOOGLE_MEET" && (((session === "COURSE" ? students.length : selected.length) + 1 > 100) || (duration > 60 && (session === "COURSE" ? students.length : selected.length) + 1 >= 3)) && <p role="status">This setup exceeds the free personal Meet guideline of 100 total participants or 60 minutes for meetings with three or more people.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="site-btn-primary" disabled={saving || !course || !valid}>{saving ? "Creating…" : mode === "now" ? "Start Live Class" : "Schedule Class"}</button>
    </form>
  </dialog>;
}
