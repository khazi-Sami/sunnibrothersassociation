"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Bell, BookOpen, CalendarDays, CalendarRange, School, GraduationCap, HandHeart, House, LayoutDashboard, Menu, Users, WalletCards, X } from "lucide-react";
import { useState } from "react";

const links = [
  ["Overview", "/admin", LayoutDashboard], ["Education centre", "/admin/centre", School], ["Students", "/admin/students", GraduationCap], ["Teachers", "/admin/teachers", Users],
  ["Courses & classes", "/education", BookOpen], ["Families", "/admin/families", House], ["Attendance", "/admin/attendance", CalendarRange],
  ["Assistance", "/admin/assistance", HandHeart], ["Finance & salaries", "/admin/finance", WalletCards],
  ["Analytics", "/admin/analytics", BarChart3], ["Calendar", "/calendar", CalendarDays], ["Notifications", "/admin/notifications", Bell],
] as const;

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname(); const [open, setOpen] = useState(false); const [collapsed, setCollapsed] = useState(false);
  return <div className={`sba-admin-shell ${collapsed ? "is-collapsed" : ""}`}><button type="button" className="sba-admin-menu" aria-expanded={open} aria-controls="admin-navigation" aria-label="Open admin navigation" onClick={() => setOpen(true)}><Menu size={20} /> Menu</button><div className={`sba-admin-scrim ${open ? "is-open" : ""}`} onClick={() => setOpen(false)} />
    <aside id="admin-navigation" className={`sba-admin-sidebar ${open ? "is-open" : ""}`}><div className="sba-admin-brand"><span>SBA</span><div><strong>Operations</strong><small>Administration</small></div><button type="button" className="sba-admin-close" aria-label="Close admin navigation" onClick={() => setOpen(false)}><X size={18} /></button></div><button type="button" className="sba-admin-collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand admin navigation" : "Collapse admin navigation"} aria-expanded={!collapsed}>{collapsed ? "Expand menu" : "Collapse menu"}</button><nav aria-label="Admin modules">{links.map(([label, href, Icon]) => { const active = href === "/admin" ? pathname === href : pathname.startsWith(href); return <Link key={label} href={href} className={active ? "is-active" : ""} aria-current={active ? "page" : undefined} title={label} onClick={() => setOpen(false)}><Icon size={17} /><span>{label}</span></Link>; })}</nav><Link href="/profile" className="sba-admin-return">My profile</Link></aside>
    <div className="sba-admin-content">{children}</div>
  </div>;
}
