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
  const busy = useRef(false);
  const [mode, setMode] = useState<"now" | "later">("now");
  const [platform, setPlatform] = useState<"YOUTUBE_LIVE" | "GOOGLE_MEET">("YOUTUBE_LIVE");
  const [url, setUrl] = useState("");
  const [session, setSession] = useState("COURSE");
  const [selectedCourse, setCourse] = useState("");
  const course = selectedCourse || courses[0]?.id || "";
  const [students, setStudents] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const valid = !!(platform === "YOUTUBE_LIVE" ? extractYouTubeVideoId(url) : normalizeGoogleMeetUrl(url));
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (session === "COURSE" || !course) return;
    const controller = new AbortController();
    fetch("/api/education/eligible-students?courseId=" + encodeURIComponent(course), { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error("Unable to load students"); return r.json(); })
      .then(d => setStudents(d.students || [])).catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [course, session]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current || !valid) return;
    busy.current = true;
    setSaving(true); setError("");
    const form = new FormData(e.currentTarget);
    if (!key.current) key.current = crypto.randomUUID();
    try {
      const response = await fetch("/api/education/classes", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"), courseId: course, classType: platform,
          youtubeUrl: platform === "YOUTUBE_LIVE" ? url : "", googleMeetUrl: platform === "GOOGLE_MEET" ? url : "",
          durationMinutes: Number(form.get("duration")), sessionType: session, assignedStudentIds: selected,
          startNow: mode === "now", requestKey: key.current,
          scheduledAt: mode === "later" ? new Date(form.get("date") + "+05:30").toISOString() : undefined }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create class");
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
      <label><span>{platform === "YOUTUBE_LIVE" ? "YouTube Live URL" : "Google Meet URL"} <a target="_blank" rel="noopener noreferrer" href={platform === "YOUTUBE_LIVE" ? "https://studio.youtube.com/" : "https://meet.google.com/new"}>{platform === "YOUTUBE_LIVE" ? "Open YouTube Studio" : "Create Google Meet"} ↗</a></span>
        <input required value={url} onChange={e => setUrl(e.target.value)} placeholder="Paste your link" />
        {url && !valid && <small role="alert">Enter a valid {platform === "YOUTUBE_LIVE" ? "YouTube" : "Google Meet"} URL.</small>}
      </label>
      <label>Duration<select name="duration" defaultValue="45">{[15,30,45,60,90,120].map(n => <option key={n} value={n}>{n} minutes</option>)}</select></label>
      {mode === "later" && <label>Date and time (IST)<input name="date" type="datetime-local" required /></label>}
      <details><summary>Session and student assignment</summary>
        <label>Session type<select value={session} onChange={e => { setSession(e.target.value); setSelected([]); }}><option value="COURSE">Whole course</option><option value="INDIVIDUAL">Individual</option><option value="GROUP">Group</option><option value="DOUBT_CLEARING">Doubt clearing</option></select></label>
        {session !== "COURSE" && students.map(s => <label key={s.id}><input type="checkbox" checked={selected.includes(s.id)} onChange={e => setSelected(old => e.target.checked ? session === "INDIVIDUAL" ? [s.id] : [...old, s.id] : old.filter(id => id !== s.id))} /> {s.name || s.email}</label>)}
      </details>
      <small>Start the broadcast or meeting with its provider separately. SBA controls classroom access.</small>
      {error && <p role="alert">{error}</p>}
      <button className="site-btn-primary" disabled={saving || !course || !valid}>{saving ? "Creating…" : mode === "now" ? "Start Live Class" : "Schedule Class"}</button>
    </form>
  </dialog>;
}
