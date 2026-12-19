"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BarChart3, Bell, BookOpen, CalendarDays, CalendarRange, ClipboardList, FileSpreadsheet, GraduationCap, HandHeart, House, LayoutDashboard, Menu, Search, School, Users, WalletCards, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const groups = [
  { title: "Workspace", links: [["Overview", "/admin", LayoutDashboard], ["Exports", "/admin/exports", FileSpreadsheet]] },
  { title: "People management", links: [["Students & admissions", "/admin/students", GraduationCap], ["Teachers & staff", "/admin/teachers", Users], ["Families", "/admin/families", House], ["Imports & bulk operations", "/admin/imports", FileSpreadsheet]] },
  { title: "Academy", links: [["Education centre", "/admin/centre", School], ["Courses & classes", "/education", BookOpen], ["Calendar", "/calendar", CalendarDays], ["Online attendance", "/admin/attendance", CalendarRange]] },
  { title: "Stewardship", links: [["Fees & collection", "/admin/centre?tab=fees", WalletCards], ["Finance & salaries", "/admin/finance", WalletCards], ["Community assistance", "/admin/assistance", HandHeart]] },
  { title: "Reports & communication", links: [["EOD reports", "/admin/centre?tab=reports", ClipboardList], ["Analytics", "/admin/analytics", BarChart3], ["Notifications", "/admin/notifications", Bell]] },
] as const;

type Result = { id: string; label: string; detail: string; kind: string; href: string };

const titleByPath: Record<string, string> = {
  "/admin": "Overview", "/admin/centre": "Education centre", "/admin/students": "Students & admissions",
  "/admin/imports": "Imports & bulk operations",
  "/admin/exports": "Exports",
  "/admin/teachers": "Teachers & staff", "/admin/families": "Families", "/admin/attendance": "Online attendance",
  "/admin/assistance": "Community assistance", "/admin/finance": "Fees & finance", "/admin/analytics": "Analytics",
  "/admin/notifications": "Notifications", "/education": "Academy", "/calendar": "Calendar",
};

function GlobalSearch({ onClose, recent, onVisited }: { onClose: () => void; recent: Result[]; onVisited: (item: Result) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const queryValue = query.trim();
    if (queryValue.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/admin/search?q=${encodeURIComponent(queryValue)}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Search is unavailable");
        setResults(data.results || []);
        setError("");
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Search is unavailable");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query]);

  return <div className="sba-search-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="sba-search-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-search-title" onKeyDown={event => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('input:not([disabled]), a[href], button:not([disabled])') || []);
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
      <h2 id="admin-search-title" className="sr-only">Search administration records</h2>
      <label className="sba-global-search-input"><Search size={19} aria-hidden="true"/><span className="sr-only">Search students, teachers, families, courses and classes</span><input ref={inputRef} value={query} onChange={event => { setQuery(event.target.value); setLoading(event.target.value.trim().length >= 2); setError(""); }} placeholder="Search students, staff, families, courses…" onKeyDown={event => { if (event.key === "Escape") onClose(); }}/><kbd>ESC</kbd></label>
      <div className="sba-search-results" aria-live="polite">
        {query.trim().length < 2 ? recent.length ? <><p>Recently accessed</p>{recent.map(result => <Link key={result.id} href={result.href} onClick={() => { onVisited(result); onClose(); }} className="sba-search-result"><span className="sba-search-result-kind">{result.kind}</span><span><strong>{result.label}</strong><small>{result.detail}</small></span></Link>)}</> : <p>Enter at least 2 characters to search records.</p> : loading ? <p role="status">Searching…</p> : error ? <p role="alert">{error}</p> : results.length ? results.map(result => <Link key={result.id} href={result.href} onClick={() => { onVisited(result); onClose(); }} className="sba-search-result"><span className="sba-search-result-kind">{result.kind}</span><span><strong>{result.label}</strong><small>{result.detail}</small></span></Link>) : <p>No matching records.</p>}
      </div>
      <div className="sba-search-footer"><span>Search is limited to records available to administrators.</span><button type="button" onClick={onClose} aria-label="Close search"><X size={17}/></button></div>
    </section>
  </div>;
}

export default function AdminShell({ children, unreadCount = 0, userId }: { children: React.ReactNode; unreadCount?: number; userId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [unread, setUnread] = useState(unreadCount);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const [recent, setRecent] = useState<Result[]>([]);

  const openSearch = useCallback(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(`sba-admin-recent:${userId}`) || "[]") as unknown;
      setRecent(Array.isArray(saved) ? saved.filter((item): item is Result => Boolean(item && typeof item.id === "string" && typeof item.label === "string" && typeof item.detail === "string" && typeof item.kind === "string" && typeof item.href === "string" && item.href.startsWith("/") && !item.href.startsWith("//"))) : []);
    }
    catch { setRecent([]); }
    setSearchOpen(true);
  }, [userId]);

  function rememberVisit(item: Result) {
    const updated = [item, ...recent.filter(record => record.id !== item.id)].slice(0, 5);
    setRecent(updated);
    try { sessionStorage.setItem(`sba-admin-recent:${userId}`, JSON.stringify(updated)); } catch { /* Storage may be disabled; search remains usable. */ }
  }

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openSearch(); }
      if (event.key === "Escape") { setSearchOpen(false); setOpen(false); window.requestAnimationFrame(() => searchButtonRef.current?.focus()); }
    };
    const refreshUnread = () => {
      void fetch("/api/admin/notifications?summary=unread", { cache: "no-store" }).then(response => response.json()).then(data => { if (typeof data.unreadCount === "number") setUnread(data.unreadCount); }).catch(() => undefined);
    };
    window.addEventListener("keydown", shortcut);
    window.addEventListener("sba-admin-notifications-updated", refreshUnread);
    refreshUnread();
    return () => { window.removeEventListener("keydown", shortcut); window.removeEventListener("sba-admin-notifications-updated", refreshUnread); };
  }, [openSearch]);

  const centreTabTitle: Record<string, string> = { fees: "Fees & collection", finance: "Centre finance", reports: "EOD reports", attendance: "Student attendance", staff: "Staff attendance", setup: "Centre setup" };
  const pageTitle = pathname === "/admin/centre" && searchParams.get("tab") ? centreTabTitle[searchParams.get("tab")!] || "Education centre" : titleByPath[pathname] || (pathname.startsWith("/admin/students/") ? "Student profile" : pathname.startsWith("/admin/families/") ? "Family profile" : "Administration");

  return <div className={`sba-admin-shell ${collapsed ? "is-collapsed" : ""}`}>
    <div className={`sba-admin-scrim ${open ? "is-open" : ""}`} onClick={() => setOpen(false)} />
    <aside id="admin-navigation" className={`sba-admin-sidebar ${open ? "is-open" : ""}`}>
      <div className="sba-admin-brand"><span>SBA</span><div><strong>Operations</strong><small>Administration</small></div><button type="button" className="sba-admin-close" aria-label="Close admin navigation" onClick={() => setOpen(false)}><X size={18} /></button></div>
      <button type="button" className="sba-admin-collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand admin navigation" : "Collapse admin navigation"} aria-expanded={!collapsed}>{collapsed ? "Expand menu" : "Collapse menu"}</button>
      <nav aria-label="Admin modules">{groups.map(group => <section key={group.title} className="sba-admin-nav-group" aria-label={group.title}><h2>{group.title}</h2>{group.links.map(([label, href, Icon]) => {
        const [linkPath, linkQuery] = href.split("?");
        const linkTab = linkQuery ? new URLSearchParams(linkQuery).get("tab") : null;
        const active = linkPath === "/admin" ? pathname === linkPath : pathname.startsWith(linkPath) && (linkTab ? searchParams.get("tab") === linkTab : linkPath !== "/admin/centre" || !searchParams.get("tab") || searchParams.get("tab") === "overview");
        return <Link key={label} href={href} className={active ? "is-active" : ""} aria-current={active ? "page" : undefined} title={label} onClick={() => setOpen(false)}><Icon size={17} /><span>{label}</span></Link>;
      })}</section>)}</nav>
      <Link href="/profile" className="sba-admin-return">My profile</Link>
    </aside>
    <div className="sba-admin-content">
      <header className="sba-admin-topbar">
        <button type="button" className="sba-admin-menu" aria-expanded={open} aria-controls="admin-navigation" aria-label="Open admin navigation" onClick={() => setOpen(true)}><Menu size={19} /><span>Menu</span></button>
        <nav className="sba-admin-breadcrumbs" aria-label="Breadcrumb"><Link href="/admin">Administration</Link><span aria-hidden="true">/</span><span aria-current="page">{pageTitle}</span></nav>
        <div className="sba-admin-tools"><button ref={searchButtonRef} type="button" className="sba-admin-search-trigger" onClick={openSearch} aria-label="Search administration records"><Search size={17}/><span>Search records</span><kbd>⌘K</kbd></button><Link href="/admin/notifications" className="sba-admin-notification-link" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}><Bell size={19}/>{unread > 0 && <span className="sba-unread-count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}</Link></div>
      </header>
      {children}
    </div>
    {searchOpen && <GlobalSearch recent={recent} onVisited={rememberVisit} onClose={() => { setSearchOpen(false); window.requestAnimationFrame(() => searchButtonRef.current?.focus()); }} />}
  </div>;
}
