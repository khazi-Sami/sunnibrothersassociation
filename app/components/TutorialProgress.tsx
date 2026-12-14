"use client";
import { useEffect, useState } from "react";

export default function TutorialProgress({ recordingId, initialCompleted }: { recordingId: string; initialCompleted: boolean }) {
  const [completed, setCompleted] = useState(initialCompleted);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void fetch(`/api/education/recordings/${recordingId}/progress`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); }, [recordingId]);
  async function toggle() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/education/recordings/${recordingId}/progress`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed: !completed }) });
      if (!response.ok) throw new Error("Could not save progress. Please try again.");
      setCompleted(!completed);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save progress"); }
    finally { setBusy(false); }
  }
  return <div><button className="site-btn-secondary" type="button" disabled={busy} onClick={toggle}>{busy ? "Saving…" : completed ? "Mark as not completed" : "Mark tutorial complete"}</button><p>{completed ? "Manually marked complete" : "Opened tutorials are saved. Playback position is not tracked; mark the tutorial complete when you finish."}</p>{error && <p role="alert">{error}</p>}</div>;
}
