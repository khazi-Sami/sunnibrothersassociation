"use client";

import { useEffect, useState } from "react";

type Connection = { configured: boolean; connected: boolean; status: "CONNECTED" | "REAUTH_REQUIRED" | null; googleEmail: string | null; connectedAt: string | null };

export default function GoogleMeetConnectionCard({ result, reason }: { result?: string; reason?: string }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [disconnectNote, setDisconnectNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/integrations/google", { cache: "no-store" }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to check Google Meet connection.");
      if (active) setConnection(data);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Unable to check Google Meet connection."); });
    return () => { active = false; };
  }, []);

  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/integrations/google", { method: "DELETE", headers: { "Content-Type": "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to disconnect Google account.");
      setDisconnectNote(data.providerRevoked ? "Google account disconnected and authorization revoked." : "Google account disconnected from SBA. Google could not confirm revocation; you can also remove access from your Google Account security settings.");
      setConnection(current => current ? { ...current, connected: false, status: null, googleEmail: null, connectedAt: null } : current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to disconnect Google account.");
    } finally { setBusy(false); }
  }

  const callbackMessage = result === "connected" ? "Google account connected. Meeting spaces will be created when you start a Google Meet class." : result === "cancelled" ? "Google account connection was cancelled." : result === "not-configured" ? "Google OAuth is not configured for this deployment yet." : result === "failed" ? `Google could not complete the connection (${reason || "unknown error"}).` : "";

  return <section className="interior-panel" style={{ marginTop: 24, padding: 24, display: "grid", gap: 14 }} aria-labelledby="google-connection-heading">
    <h2 id="google-connection-heading" style={{ color: "#173127", margin: 0 }}>Account status</h2>
    {callbackMessage && <p role="status" style={{ margin: 0, color: "#1b6849" }}>{callbackMessage}</p>}
    {disconnectNote && <p role="status" style={{ margin: 0, color: "#1b6849" }}>{disconnectNote}</p>}
    {error && <p role="alert" style={{ margin: 0, color: "#991b1b" }}>{error}</p>}
    {!connection ? <p style={{ margin: 0, color: "#586a62" }}>Checking connection…</p> : !connection.configured ? <>
      <p style={{ margin: 0, color: "#586a62" }}>Automatic Google Meet creation is unavailable in this environment. Teachers can paste an existing Meet link when creating a class.</p>
      <button type="button" disabled style={{ width: "fit-content" }} className="site-btn-primary">Connect Google account</button>
    </> : connection.connected ? <>
      <p style={{ margin: 0, color: "#173127" }}>Connected as <strong>{connection.googleEmail}</strong></p>
      <p style={{ margin: 0, color: "#586a62" }}>SBA requests your Google account email and permission to create Meet spaces. SBA still checks teacher and student course access before opening a meeting.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <a href="/api/integrations/google/connect" className="site-btn-secondary">Reconnect account</a>
        <button type="button" disabled={busy} onClick={disconnect} className="site-btn-secondary">{busy ? "Disconnecting…" : "Disconnect Google account"}</button>
      </div>
    </> : <>
      {connection.status === "REAUTH_REQUIRED" && <p role="alert" style={{ margin: 0, color: "#92400e" }}>Google authorization expired. Reconnect this account to create new meeting spaces.</p>}
      <a href="/api/integrations/google/connect" className="site-btn-primary" style={{ width: "fit-content" }}>Connect Google account</a>
    </>}
    <small style={{ color: "#586a62", lineHeight: 1.6 }}>SBA stores an encrypted refresh token on the server. Tokens are never sent to the browser. Connecting Google does not create or start a conference; a teacher starts the external conference in Meet.</small>
  </section>;
}
