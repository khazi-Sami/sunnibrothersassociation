"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarCheck, ClipboardList, GraduationCap, WalletCards } from "lucide-react";
import { SbaStatCard } from "@/app/components/sba/SbaUi";

type Year = { id: string; name: string; startsOn: string; endsOn: string };
type Summary = {
  totals: { total: number; PRESENT: number; ABSENT: number; LATE: number; EXCUSED: number; UNMARKED: number; percentage: number };
  staff: { PRESENT: number; ABSENT: number; LATE: number; LEAVE: number; HOLIDAY: number; UNMARKED: number };
  admissions: number;
  fees: Array<{ label: string; outstanding: number }>;
  receipts: { daily: number };
  finance: { available: number | null };
  grades: Array<{ id: string; name: string; total: number; PRESENT: number; LATE: number; ABSENT: number; percentage: number }>;
};
type ResponseData = { years: Year[]; yearId: string; dateInYear: boolean; summary: Summary | null };

const money = (amount: number) => `₹${Number(amount || 0).toLocaleString("en-IN")}`;
const dateOnly = (value: string) => new Date(value).toISOString().slice(0, 10);

export default function AdminOperationsSnapshot({ initialDay }: { initialDay: string }) {
  const [day, setDay] = useState(initialDay);
  const [yearChoice, setYearChoice] = useState("");
  const [data, setData] = useState<ResponseData | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const yearId = yearChoice || data?.yearId || "";

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "adminOverview", day });
    if (yearChoice) params.set("yearId", yearChoice);
    void fetch(`/api/centre?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Unable to load centre operations");
        return body as ResponseData;
      })
      .then(result => { setData(result); setError(""); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load centre operations"); })
      .finally(() => { if (!controller.signal.aborted) { setInitialLoading(false); setRefreshing(false); } });
    return () => controller.abort();
  }, [day, yearChoice]);

  function changeYear(id: string) {
    setYearChoice(id);
    const year = data?.years.find(item => item.id === id);
    if (year && (day < dateOnly(year.startsOn) || day > dateOnly(year.endsOn))) setDay(dateOnly(year.startsOn));
    setRefreshing(true);
  }

  function changeDay(value: string) { setDay(value); setRefreshing(true); }

  const summary = data?.summary;
  const outstanding = summary?.fees.reduce((total, fee) => total + Number(fee.outstanding || 0), 0) || 0;
  const staffTotal = summary ? Object.values(summary.staff).reduce((total, value) => total + value, 0) : 0;

  return <section className="sba-operations-snapshot" aria-busy={refreshing || initialLoading}>
    <div className="sba-operations-heading"><div><span className="sba-eyebrow">Education centre</span><h2>Daily operations</h2><p>Attendance, admissions, collections, and balances for the selected day.</p></div>
      <div className="sba-operations-filters"><label>Academic year<select aria-label="Academic year" value={yearId} onChange={event => changeYear(event.target.value)}><option value="">Select an academic year</option>{data?.years.map(year => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label><label>Date<input aria-label="Operations date" type="date" value={day} onChange={event => changeDay(event.target.value)}/></label></div>
    </div>
    {error && !summary ? <p role="alert" className="sba-operations-message">{error}</p> : null}
    {initialLoading && !summary ? <div className="sba-operations-loading" role="status">Loading daily operations…</div> : null}
    {!initialLoading && data?.years.length === 0 ? <div className="sba-operations-message">Create an academic year in Education centre setup to see daily attendance and fee metrics.</div> : null}
    {data && data.years.length > 0 && !data.dateInYear ? <div className="sba-operations-message">Choose a date within {data.years.find(year => year.id === yearId)?.name || "the selected academic year"} to view its operations.</div> : null}
    {summary && <>
      <div className="sba-operations-stats">
        <SbaStatCard label="Enrolled students" value={summary.totals.total} note="Active on this date" tone="green" />
        <SbaStatCard label="Present or late" value={summary.totals.PRESENT + summary.totals.LATE} note={`${summary.totals.percentage}% attendance`} />
        <SbaStatCard label="New admissions" value={summary.admissions} note="For the selected day" />
        <SbaStatCard label="Fees outstanding" value={money(outstanding)} note="Across active installments" tone="gold" />
        <SbaStatCard label="Collected today" value={money(summary.receipts.daily)} note="Net of recorded reversals" />
        <SbaStatCard label="Verified funds" value={summary.finance.available === null ? "Unverified" : money(summary.finance.available)} note={summary.finance.available === null ? "Opening balance not verified" : "Reconciled with ledger"} />
      </div>
      <div className="sba-operations-lower">
        <article className="sba-panel sba-operations-attendance"><div className="sba-operations-panel-title"><div><span className="sba-eyebrow">Attendance</span><h3>By grade</h3></div><Link href={`/admin/centre?tab=attendance&day=${day}`} className="sba-inline-link">Open register <ArrowUpRight size={15}/></Link></div>
          {summary.grades.length ? summary.grades.map(grade => <div className="sba-operations-grade" key={grade.id}><div><strong>{grade.name}</strong><span>{grade.PRESENT + grade.LATE}/{grade.total} present</span></div><progress max={100} value={grade.percentage} aria-label={`${grade.name}: ${grade.percentage}% attendance`}/><small>{grade.ABSENT} absent · {grade.percentage}% attendance</small></div>) : <p className="sba-operations-empty">No active enrollments for this date.</p>}
        </article>
        <article className="sba-panel sba-operations-attendance"><div className="sba-operations-panel-title"><div><span className="sba-eyebrow">Staff</span><h3>Daily coverage</h3></div><Link href={`/admin/centre?tab=staff&day=${day}`} className="sba-inline-link">Staff register <ArrowUpRight size={15}/></Link></div><p className="sba-operations-big-number">{summary.staff.PRESENT + summary.staff.LATE}<small> present or late</small></p><p className="sba-operations-muted">{summary.staff.ABSENT} absent · {summary.staff.LEAVE} on leave · {summary.staff.UNMARKED} unmarked of {staffTotal}</p>
          <div className="sba-operations-actions"><Link href={`/admin/centre?tab=fees&day=${day}`}><WalletCards size={17}/> Collect fees</Link><Link href={`/admin/centre?tab=reports&day=${day}`}><ClipboardList size={17}/> Prepare EOD report</Link><Link href={`/admin/students?status=PENDING_APPROVAL`}><GraduationCap size={17}/> Review admissions</Link><Link href={`/admin/centre?tab=attendance&day=${day}`}><CalendarCheck size={17}/> Mark attendance</Link></div>
        </article>
      </div>
    </>}
    {refreshing && summary ? <span className="sba-operations-refresh" role="status">Updating…</span> : null}
  </section>;
}
