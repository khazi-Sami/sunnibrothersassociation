"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
type Notice = { id: string; title: string; message: string; isRead: boolean; createdAt: string };
export default function NotificationsPage() {
  const [items, setItems] = useState<Notice[]>([]); const [message, setMessage] = useState("Loading notifications…");
  useEffect(() => { fetch('/api/notifications').then(async r => { if (!r.ok) throw new Error('Please sign in to view notifications.'); return r.json(); }).then(data => { setItems(data.notifications); setMessage(data.notifications.length ? '' : 'No notifications yet.'); }).catch(e => setMessage(e.message)); }, []);
  async function markRead(id: string) { const r = await fetch('/api/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); if (r.ok) setItems(old => old.map(item => item.id === id ? { ...item, isRead: true } : item)); else setMessage('Unable to update notification.'); }
  return <main className="interior-page"><section className="interior-shell"><Link href="/dashboard">Dashboard</Link><h1>Notifications</h1>{message && <p role="status">{message}</p>}{items.map(item => <article className="interior-panel" key={item.id}><h2>{item.title}</h2><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()} · {item.isRead ? 'Read' : 'Unread'}</small>{!item.isRead && <p><button className="site-btn-secondary" onClick={() => markRead(item.id)}>Mark as read</button></p>}</article>)}</section></main>;
}
