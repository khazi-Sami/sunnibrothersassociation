"use client";
import { useState } from "react";
import Link from "next/link";
export default function ForgotPassword() {
  const [email, setEmail] = useState(''); const [type, setType] = useState('PASSWORD_RESET'); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); setMessage(''); try { const response = await fetch('/api/account/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, type }) }); const data = await response.json(); setMessage(response.ok ? data.message : data.error); } catch { setMessage('Unable to connect. Please try again.'); } finally { setBusy(false); } }
  return <main className="interior-page"><section className="interior-shell"><div className="interior-panel"><h1>Account recovery</h1><p>Request a password reset or email verification link. If email delivery is unavailable, contact the academy administrator.</p><form onSubmit={submit}><label>Email address <input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label><label>Request <select value={type} onChange={e => setType(e.target.value)}><option value="PASSWORD_RESET">Reset password</option><option value="EMAIL_VERIFICATION">Verify email</option></select></label><button className="site-btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send link'}</button></form>{message && <p role="status">{message}</p>}<Link href="/login">Back to sign in</Link></div></section></main>;
}
