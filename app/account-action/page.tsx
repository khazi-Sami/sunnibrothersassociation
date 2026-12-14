"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
export default function AccountAction() {
  const processed = useRef(false);
  const [token, setToken] = useState(''); const [type, setType] = useState(''); const [password, setPassword] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  // The one-time token must be removed from browser history after hydration.
  useEffect(() => { if (processed.current) return; processed.current = true; const params = new URLSearchParams(window.location.hash.slice(1)); setToken(params.get('token') || ''); setType(params.get('type') || ''); window.history.replaceState(null, '', '/account-action'); }, []);
  async function submit(e: React.FormEvent) { e.preventDefault(); setBusy(true); try { const response = await fetch('/api/account/consume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, type, password }) }); const data = await response.json(); setMessage(response.ok ? 'Completed. You can sign in now.' : data.error); if (response.ok) setToken(''); } catch { setMessage('Unable to connect. Please try again.'); } finally { setBusy(false); } }
  return <main className="interior-page"><section className="interior-shell"><div className="interior-panel"><h1>{type === 'EMAIL_VERIFICATION' ? 'Verify email' : 'Reset password'}</h1>{token && <form onSubmit={submit}>{type === 'PASSWORD_RESET' && <label>New password <input type="password" minLength={8} maxLength={72} required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}<button className="site-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button></form>}{message && <p role="status">{message}</p>}<Link href="/login">Back to sign in</Link></div></section></main>;
}
