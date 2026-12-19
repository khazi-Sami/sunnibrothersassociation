"use client";

import type { CSSProperties } from "react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type ClassStatus = "SCHEDULED" | "LIVE" | "ENDED" | "CANCELLED";
type ClassAction = "start" | "end" | "cancel" | "end-google-meet";

type Props = {
  classId: string;
  classType: "YOUTUBE_LIVE" | "GOOGLE_MEET";
  status: ClassStatus;
  startDisabledReason?: string | null;
  googleSpaceName?: string | null;
  googleConferenceEndedAt?: string | Date | null;
};

export default function LiveClassActions({ classId, classType, status, startDisabledReason, googleSpaceName, googleConferenceEndedAt }: Props) {
  const router = useRouter();
  const requestKey = useRef("");
  const [busyAction, setBusyAction] = useState<ClassAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [meetingLink, setMeetingLink] = useState("");

  async function runAction(action: ClassAction) {
    if (action === "cancel" && !window.confirm("Cancel this class? Students will no longer see it as joinable.")) {
      return;
    }
    if (action === "end-google-meet" && !window.confirm("End the actual Google Meet conference? This is separate from ending the SBA classroom.")) return;

    const meetingWindow = action === "start" && classType === "GOOGLE_MEET" ? window.open("about:blank", "_blank") : null;
    if (meetingWindow) meetingWindow.opener = null;

    setBusyAction(action);
    setError(null);
    setMeetingLink("");

    try {
      const isExternalEnd = action === "end-google-meet";
      if (action === "start" && classType === "GOOGLE_MEET" && !requestKey.current) requestKey.current = crypto.randomUUID();
      const res = await fetch(`/api/education/classes/${classId}/${action}`, {
        method: "POST",
        ...(action === "start" && classType === "GOOGLE_MEET" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: requestKey.current }) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202) throw new Error("Google is still creating the meeting space. Wait a moment, then retry this same class.");
      if (!res.ok) {
        throw new Error(data?.error ?? `Unable to ${action} class`);
      }
      if (meetingWindow) {
        const url = typeof data?.class?.googleMeetUrl === "string" ? data.class.googleMeetUrl : "";
        if (url) meetingWindow.location.replace(url);
        else meetingWindow.close();
      }
      if (isExternalEnd) setMeetingLink("");
      if (action === "start" && classType === "GOOGLE_MEET" && !meetingWindow && typeof data?.class?.googleMeetUrl === "string") setMeetingLink(data.class.googleMeetUrl);
      router.refresh();
    } catch (err) {
      meetingWindow?.close();
      setError(err instanceof Error ? err.message : `Unable to ${action} class`);
    } finally {
      setBusyAction(null);
    }
  }

  const canEndExternalConference = classType === "GOOGLE_MEET" && Boolean(googleSpaceName) && !googleConferenceEndedAt;
  if ((status === "ENDED" || status === "CANCELLED") && !canEndExternalConference) {
    return null;
  }

  const startDisabled = Boolean(startDisabledReason) || busyAction !== null;

  return (
    <section style={panelStyle} className="interior-panel education-interactive-panel">
      <div>
        <div style={smallLabelStyle}>Teacher Controls</div>
        <h2 style={headingStyle}>Manage SBA classroom</h2>
        {classType === "YOUTUBE_LIVE" && <p>Start and end your broadcast separately in YouTube Studio. Classroom status does not indicate broadcast status.</p>}
        <p>{classType === "GOOGLE_MEET" ? "Starting the SBA classroom creates a Meet space when needed. It does not start the external conference; the host must open Meet. Google controls guest admission." : "Start your broadcast in YouTube Studio separately. Starting here opens the SBA classroom."}</p>
        {classType === "GOOGLE_MEET" && <p role="status">{googleConferenceEndedAt ? "Google Meet conference ended through SBA." : googleSpaceName ? "Meet space created. The conference may still be waiting for the host to join." : "No Meet space yet. SBA will create one when this class starts."}</p>}
        <p>{status === "LIVE" ? "When a classroom is finished or was left open by mistake, use End Class below. It stays open until a teacher or admin ends or cancels it." : "If this class will not take place, use Cancel Class below."}</p>
        {classType === "YOUTUBE_LIVE" && <a href="https://studio.youtube.com/" target="_blank" rel="noopener noreferrer">Open YouTube Studio</a>}
      </div>

      {startDisabledReason ? <p style={warningStyle}>{startDisabledReason}</p> : null}
      {error ? <p style={errorStyle}>{error}</p> : null}

      <div style={actionsStyle}>
        {status === "SCHEDULED" ? (
          <button type="button" onClick={() => runAction("start")} disabled={startDisabled} style={primaryButtonStyle}>
            {busyAction === "start" ? "Starting..." : startDisabledReason ? "Add live link first" : classType === "YOUTUBE_LIVE" ? "Start SBA classroom" : "Start Class"}
          </button>
        ) : null}

        {status === "LIVE" ? (
          <button type="button" onClick={() => runAction("end")} disabled={busyAction !== null} style={dangerButtonStyle}>
            {busyAction === "end" ? "Ending..." : classType === "YOUTUBE_LIVE" ? "End SBA classroom" : "End Class"}
          </button>
        ) : null}

        {canEndExternalConference ? <button type="button" onClick={() => runAction("end-google-meet")} disabled={busyAction !== null} style={dangerButtonStyle}>
          {busyAction === "end-google-meet" ? "Ending Google Meet…" : "End Google Meet conference"}
        </button> : null}

        {(status === "SCHEDULED" || status === "LIVE") ? (
          <button type="button" onClick={() => runAction("cancel")} disabled={busyAction !== null} style={secondaryButtonStyle}>
            {busyAction === "cancel" ? "Cancelling..." : "Cancel Class"}
          </button>
        ) : null}
      </div>
      {meetingLink ? <p><a href={meetingLink} target="_blank" rel="noopener noreferrer">Open Google Meet as host</a></p> : null}
    </section>
  );
}

const panelStyle: CSSProperties = { borderRadius: 26, padding: "24px", background: "rgba(255,255,255,0.9)", border: "1px solid rgba(20,42,31,0.08)", boxShadow: "0 22px 70px rgba(20,40,30,0.06)", display: "grid", gap: 14 };
const smallLabelStyle: CSSProperties = { color: "#1a6045", fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase" };
const headingStyle: CSSProperties = { margin: "8px 0 0", fontSize: 24, color: "#173127" };
const actionsStyle: CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" };
const primaryButtonStyle: CSSProperties = { width: "fit-content", border: "none", cursor: "pointer", textDecoration: "none", background: "linear-gradient(180deg, #174d37, #123b2c)", color: "white", borderRadius: 999, padding: "13px 18px", fontWeight: 800, fontSize: 15, display: "inline-flex", opacity: 1 };
const secondaryButtonStyle: CSSProperties = { width: "fit-content", border: "1px solid rgba(20,42,31,0.14)", cursor: "pointer", textDecoration: "none", background: "rgba(255,255,255,0.9)", color: "#174d37", borderRadius: 999, padding: "12px 16px", fontWeight: 800, fontSize: 14 };
const dangerButtonStyle: CSSProperties = { width: "fit-content", border: "1px solid rgba(153,27,27,0.18)", cursor: "pointer", textDecoration: "none", background: "rgba(153,27,27,0.08)", color: "#991b1b", borderRadius: 999, padding: "12px 16px", fontWeight: 800, fontSize: 14 };
const warningStyle: CSSProperties = { color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 14, padding: "12px 14px", margin: 0, lineHeight: 1.6 };
const errorStyle: CSSProperties = { color: "#991b1b", background: "rgba(153,27,27,0.08)", borderRadius: 14, padding: "12px 14px", margin: 0 };
