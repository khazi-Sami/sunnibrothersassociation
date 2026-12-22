"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SbaConfirmDialog, SbaEmptyState, SbaPageHeader, SbaStatCard } from "@/app/components/sba/SbaUi";

type TeacherRecord = { id: string; name: string | null; email: string };
type SalaryDisbursement = {
  id: string; salaryId: string; amount: number; paidOn: string; account: string;
  reference: string | null; ledgerTransactionId: string; reversal?: { reason: string } | null;
};
type SalaryReconciliation = { id: string; amount: number; createdAt: string; ledgerTransactionId: string | null; note: string };
type SalaryRecord = {
  id: string; teacherId: string; teacher: TeacherRecord; month: number; year: number;
  baseAmount: number; bonusAmount: number; deductionAmount: number; finalAmount: number;
  status: string; paidAt: string | null; paidAmount: number; balance: number;
  legacyUnreconciled: boolean; notes?: string | null; paymentReference?: string | null;
  disbursements: SalaryDisbursement[]; reconciliations: SalaryReconciliation[];
};
type SalaryDraft = {
  id?: string; teacherId?: string; month: number | string; year: number | string;
  baseAmount: number | string; bonusAmount: number | string; deductionAmount: number | string;
  status: string; paymentReference?: string | null; notes?: string | null;
};
type LedgerRecord = {
  id: string; type: string; amount: number; transactionDate: string; category: string;
  description: string; reference: string | null; paymentAccount: string | null; correctionOfId: string | null;
};
type TransactionDraft = {
  type: string; category: string; amount: number | string; transactionDate: string;
  description: string; paymentAccount: string; reference?: string;
};
type FinanceSummary = {
  income?: number | null; expenses?: number | null; net?: number | null;
  fees?: { outstanding?: number | null }; salaries?: { outstanding?: number | null; legacyNeedsReconciliation?: number };
  funds?: { available?: number | null; accounts?: { CASH?: number | null; BANK?: number | null; OTHER?: number | null } };
  pendingAssistance?: number; preparedAt?: string; range?: { from: string; to: string };
};
const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const money = (value: unknown) => value == null ? "Unverified" : `₹${Number(value || 0).toLocaleString("en-IN")}`;
const emptySalary = () => ({ month: Number(todayInIndia().slice(5, 7)), year: Number(todayInIndia().slice(0, 4)), baseAmount: 0, bonusAmount: 0, deductionAmount: 0, status: "PENDING" });
const emptyTransaction = () => ({ type: "EXPENSE", category: "OTHER", amount: 0, transactionDate: todayInIndia(), description: "", paymentAccount: "BANK" });
const csvCell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  const safe = /^[\s\u0000-\u001f]*[=+@\-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

export default function FinancePage() {
  const [tab, setTab] = useState("overview");
  const [summary, setSummary] = useState<FinanceSummary>({});
  const [salaries, setSalaries] = useState<SalaryRecord[]>([]);
  const [transactions, setTransactions] = useState<LedgerRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<SalaryRecord | null>(null);
  const [salary, setSalary] = useState<SalaryDraft>(emptySalary());
  const [transaction, setTransaction] = useState<TransactionDraft>(emptyTransaction());
  const [range, setRange] = useState({ from: `${todayInIndia().slice(0, 7)}-01`, to: todayInIndia() });
  const [salaryFilter, setSalaryFilter] = useState({ month: "", year: String(new Date().getFullYear()), q: "" });
  const [transactionFilter, setTransactionFilter] = useState({ from: `${todayInIndia().slice(0, 7)}-01`, to: todayInIndia(), q: "" });
  const [paymentTarget, setPaymentTarget] = useState<SalaryRecord | null>(null);
  const [payment, setPayment] = useState({ amount: "", paidOn: todayInIndia(), account: "BANK", reference: "" });
  const [reverseTarget, setReverseTarget] = useState<(SalaryDisbursement & { salaryId: string }) | null>(null);
  const [reversal, setReversal] = useState({ reason: "", reversedOn: todayInIndia() });
  const [reconcileTarget, setReconcileTarget] = useState<SalaryRecord | null>(null);
  const [reconciliation, setReconciliation] = useState({ amount: "", ledgerTransactionId: "", note: "" });

  const loadOverview = useCallback(async () => {
    const response = await fetch(`/api/admin/finance?from=${range.from}&to=${range.to}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load the finance overview.");
    setSummary(data as FinanceSummary);
  }, [range.from, range.to]);

  const loadSalaries = useCallback(async () => {
    const params = new URLSearchParams({ limit: "100" });
    if (salaryFilter.month) params.set("month", salaryFilter.month);
    if (salaryFilter.year) params.set("year", salaryFilter.year);
    if (salaryFilter.q) params.set("q", salaryFilter.q);
    const [salaryResponse, teacherResponse] = await Promise.all([
      fetch(`/api/admin/salaries?${params}`, { cache: "no-store" }),
      fetch("/api/admin/teachers", { cache: "no-store" }),
    ]);
    const [salaryData, teacherData] = await Promise.all([salaryResponse.json(), teacherResponse.json()]);
    if (!salaryResponse.ok || !teacherResponse.ok) throw new Error(salaryData.error || teacherData.error || "Unable to load salary records.");
    setSalaries(salaryData.salaries || []);
    setTeachers(teacherData.teachers || []);
  }, [salaryFilter.month, salaryFilter.year, salaryFilter.q]);

  const loadTransactions = useCallback(async () => {
    const params = new URLSearchParams({ limit: "100", from: transactionFilter.from, to: transactionFilter.to });
    if (transactionFilter.q) params.set("q", transactionFilter.q);
    const response = await fetch(`/api/admin/transactions?${params}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load ledger entries.");
    setTransactions(data.transactions || []);
  }, [transactionFilter.from, transactionFilter.to, transactionFilter.q]);

  const refreshCurrent = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (tab === "overview") await loadOverview();
      if (tab === "salaries") await loadSalaries();
      if (tab === "transactions") await loadTransactions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load finance data.");
    } finally {
      setLoading(false);
    }
  }, [tab, loadOverview, loadSalaries, loadTransactions]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshCurrent(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshCurrent]);

  async function saveSalary(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/salaries", {
        method: salary.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...salary, month: Number(salary.month), year: Number(salary.year), baseAmount: Number(salary.baseAmount), bonusAmount: Number(salary.bonusAmount), deductionAmount: Number(salary.deductionAmount) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Salary could not be saved.");
      setSalary(emptySalary());
      await loadSalaries();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Salary could not be saved."); }
    finally { setBusy(false); }
  }

  async function saveTransaction(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/transactions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...transaction, requestKey: crypto.randomUUID(), amount: Number(transaction.amount), transactionDate: new Date(`${transaction.transactionDate}T00:00:00.000+05:30`).toISOString() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ledger entry could not be saved.");
      setTransaction(emptyTransaction());
      await loadTransactions();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ledger entry could not be saved."); }
    finally { setBusy(false); }
  }

  async function submitPayment(event: React.FormEvent) {
    event.preventDefault(); if (!paymentTarget) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/salaries/${paymentTarget.id}/payments`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payment, requestKey: crypto.randomUUID(), amount: Number(payment.amount) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Salary payment could not be recorded.");
      setPaymentTarget(null); setPayment({ amount: "", paidOn: todayInIndia(), account: "BANK", reference: "" });
      await loadSalaries();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Salary payment could not be recorded."); }
    finally { setBusy(false); }
  }

  async function submitReversal(event: React.FormEvent) {
    event.preventDefault(); if (!reverseTarget) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/salaries/${reverseTarget.salaryId}/payments/${reverseTarget.id}/reverse`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...reversal, requestKey: crypto.randomUUID() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Salary payment reversal could not be recorded.");
      setReverseTarget(null); setReversal({ reason: "", reversedOn: todayInIndia() });
      await loadSalaries();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Salary payment reversal could not be recorded."); }
    finally { setBusy(false); }
  }

  async function submitReconciliation(event: React.FormEvent) {
    event.preventDefault(); if (!reconcileTarget) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/salaries/${reconcileTarget.id}/reconcile`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestKey: crypto.randomUUID(), amount: Number(reconciliation.amount), ledgerTransactionId: reconciliation.ledgerTransactionId || undefined, note: reconciliation.note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Historical salary reconciliation could not be recorded.");
      setReconcileTarget(null); setReconciliation({ amount: "", ledgerTransactionId: "", note: "" });
      await Promise.all([loadSalaries(), loadOverview()]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Historical salary reconciliation could not be recorded."); }
    finally { setBusy(false); }
  }

  async function removeSalary() {
    if (!confirm) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/salaries?id=${confirm.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Salary record could not be deleted.");
      setConfirm(null); await loadSalaries();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Salary record could not be deleted."); }
    finally { setBusy(false); }
  }

  function downloadSalaryStatement(row: SalaryRecord) {
    const entries: unknown[][] = [
      ["Sunni Brothers Association salary statement"], ["Teacher", row.teacher?.name || row.teacher?.email], ["Period", `${row.month}/${row.year}`],
      ["Base salary", row.baseAmount], ["Bonus", row.bonusAmount], ["Deductions", row.deductionAmount], ["Net payable", row.finalAmount],
      ["Paid amount", row.paidAmount], ["Outstanding balance", row.balance ?? "Unreconciled historical record"], ["Status", row.status], [],
      ["Payment date", "Amount", "Account", "Reference", "Status"],
      ...row.disbursements.map(item => [item.paidOn, item.amount, item.account, item.reference, item.reversal ? `Reversed: ${item.reversal.reason}` : "Paid"]),
      ...row.reconciliations.map(item => [item.createdAt, item.amount, "Historical reconciliation", item.ledgerTransactionId || "Not linked", item.note]),
    ];
    const csv = entries.map(values => values.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `salary-${row.year}-${String(row.month).padStart(2, "0")}.csv`; anchor.click(); URL.revokeObjectURL(url);
  }

  const overviewCards: Array<[string, unknown, "default" | "green" | "gold"]> = [
    ["Income", summary.income, "default"], ["Expenses", summary.expenses, "default"], ["Net", summary.net, "green"],
    ["Outstanding fees", summary.fees?.outstanding, "gold"], ["Salary balance", summary.salaries?.outstanding, "default"],
  ];
  const legacySalaryCount = summary.salaries?.legacyNeedsReconciliation ?? 0;

  return <main className="interior-page"><div className="interior-shell">
    <SbaPageHeader eyebrow="Stewardship" title="Financial operations" description="Income, expenses, salary obligations, and assistance—kept clear and accountable." />
    <nav className="sba-toolbar" aria-label="Finance sections"><div className="sba-toolbar-group">{[["overview", "Overview"], ["transactions", "Transactions"], ["salaries", "Salaries"], ["assistance", "Assistance"]].map(([key, label]) => <button key={key} className={tab === key ? "site-btn-primary" : "site-btn-secondary"} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>{label}</button>)}</div></nav>
    {error && <p role="alert">{error}</p>}

    {tab === "overview" && <>
      <section className="sba-panel"><h2>Finance period</h2><div className="sba-form-grid"><label>From<input aria-label="Finance date from" type="date" value={range.from} onChange={event => setRange({ ...range, from: event.target.value })} /></label><label>To<input aria-label="Finance date to" type="date" value={range.to} onChange={event => setRange({ ...range, to: event.target.value })} /></label><p>Dates use Asia/Kolkata business days.</p></div></section>
      <section className="sba-stats" aria-live="polite">{overviewCards.map(([label, value, tone]) => <SbaStatCard key={label} label={label} value={money(value)} tone={tone} />)}<SbaStatCard label="Pending assistance" value={summary.pendingAssistance ?? 0} tone="gold" /></section>
      <section className="sba-panel"><h2>Verified funds</h2><p>Available funds: <strong>{money(summary.funds?.available)}</strong></p><p>Cash: {money(summary.funds?.accounts?.CASH)} · Bank: {money(summary.funds?.accounts?.BANK)} · Other: {money(summary.funds?.accounts?.OTHER)}</p>{legacySalaryCount > 0 && <p role="status">{legacySalaryCount} historical salary record(s) need reconciliation before balances can be confirmed.</p>}<p>Prepared {summary.preparedAt ? new Date(summary.preparedAt).toLocaleString() : "—"}</p></section>
      <p>{loading ? "Refreshing finance overview…" : `Showing ${summary.range?.from || range.from} to ${summary.range?.to || range.to}`}</p>
    </>}

    {tab === "transactions" && <>
      <form onSubmit={saveTransaction} className="sba-panel sba-form-grid"><h2 className="is-wide">Record a ledger entry</h2><label>Type<select aria-label="Transaction type" value={transaction.type} onChange={event => setTransaction({ ...transaction, type: event.target.value })}><option value="INCOME">Income</option><option value="EXPENSE">Expense</option></select></label><label>Category<input required aria-label="Category" placeholder="Donation, supplies…" value={transaction.category} onChange={event => setTransaction({ ...transaction, category: event.target.value })} /></label><label>Amount<input required aria-label="Amount" type="number" min="1" value={transaction.amount} onChange={event => setTransaction({ ...transaction, amount: event.target.value })} /></label><label>Date<input required aria-label="Transaction date" type="date" value={transaction.transactionDate} onChange={event => setTransaction({ ...transaction, transactionDate: event.target.value })} /></label><label>Account<select aria-label="Payment account" value={transaction.paymentAccount} onChange={event => setTransaction({ ...transaction, paymentAccount: event.target.value })}><option value="CASH">Cash</option><option value="BANK">Bank</option><option value="OTHER">Other</option></select></label><label className="is-wide">Description<input required aria-label="Description" value={transaction.description} onChange={event => setTransaction({ ...transaction, description: event.target.value })} /></label><label>Reference<input aria-label="Reference" value={transaction.reference || ""} onChange={event => setTransaction({ ...transaction, reference: event.target.value })} /></label><button className="site-btn-primary" disabled={busy}>{busy ? "Saving…" : "Post transaction"}</button><p className="is-wide">Posted entries are immutable. Corrections are recorded as linked ledger entries.</p></form>
      <section className="sba-panel" style={{ marginTop: 16 }}><div className="sba-form-grid"><label>From<input aria-label="Transaction date from" type="date" value={transactionFilter.from} onChange={event => setTransactionFilter({ ...transactionFilter, from: event.target.value })} /></label><label>To<input aria-label="Transaction date to" type="date" value={transactionFilter.to} onChange={event => setTransactionFilter({ ...transactionFilter, to: event.target.value })} /></label><label className="is-wide">Search<input aria-label="Transaction search" value={transactionFilter.q} onChange={event => setTransactionFilter({ ...transactionFilter, q: event.target.value })} /></label></div></section>
      <section style={{ display: "grid", gap: 10, marginTop: 16 }}>{loading && !transactions.length ? <p>Loading ledger entries…</p> : transactions.length ? transactions.map(entry => <article className="sba-panel" key={entry.id}><strong>{entry.type} · {money(entry.amount)}</strong><p>{new Date(entry.transactionDate).toLocaleDateString()} · {entry.category} · {entry.description}</p><small>{entry.paymentAccount || "Unassigned account"}{entry.reference ? ` · ${entry.reference}` : ""}{entry.correctionOfId ? " · Correction entry" : " · Immutable ledger entry"}</small></article>) : <SbaEmptyState title="No transactions in this period" description="Record income or expenses when they occur." />}</section>
    </>}

    {tab === "salaries" && <>
      <form onSubmit={saveSalary} className="sba-panel" style={{ display: "grid", gap: 10 }}><h2>{salary.id ? "Edit unpaid salary obligation" : "Add salary obligation"}</h2><label>Teacher<select required value={salary.teacherId || ""} onChange={event => setSalary({ ...salary, teacherId: event.target.value })}><option value="">Select teacher</option>{teachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name || teacher.email}</option>)}</select></label><div className="sba-form-grid">{(["month", "year", "baseAmount", "bonusAmount", "deductionAmount"] as const).map(key => <label key={key}>{key}<input aria-label={key} required type="number" min="0" value={salary[key] ?? 0} onChange={event => setSalary({ ...salary, [key]: event.target.value })} /></label>)}</div><label>Status<select aria-label="Salary status" value={salary.status || "PENDING"} onChange={event => setSalary({ ...salary, status: event.target.value })}><option value="PENDING">Pending</option><option value="ON_HOLD">On hold</option></select></label><label>Reference<input aria-label="Payment reference" placeholder="Reference for an existing record" value={salary.paymentReference || ""} onChange={event => setSalary({ ...salary, paymentReference: event.target.value })} /></label><label>Notes<textarea aria-label="Salary notes" value={salary.notes || ""} onChange={event => setSalary({ ...salary, notes: event.target.value })} /></label><div className="sba-row-actions"><button className="site-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save salary obligation"}</button>{salary.id && <button type="button" className="site-btn-secondary" onClick={() => setSalary(emptySalary())}>Cancel edit</button>}</div></form>
      <section className="sba-panel" style={{ marginTop: 16 }}><h2>Monthly salary register</h2><div className="sba-form-grid"><label>Month<select aria-label="Salary month filter" value={salaryFilter.month} onChange={event => setSalaryFilter({ ...salaryFilter, month: event.target.value })}><option value="">All months</option>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label><label>Year<input aria-label="Salary year filter" type="number" min="2020" max="2100" value={salaryFilter.year} onChange={event => setSalaryFilter({ ...salaryFilter, year: event.target.value })} /></label><label className="is-wide">Teacher search<input aria-label="Salary teacher search" value={salaryFilter.q} onChange={event => setSalaryFilter({ ...salaryFilter, q: event.target.value })} /></label></div></section>
      <section style={{ display: "grid", gap: 10, marginTop: 16 }}>{loading && !salaries.length ? <p>Loading salary register…</p> : salaries.length ? salaries.map(row => {
        const hasHistory = (row.disbursements?.length || 0) + (row.reconciliations?.length || 0) > 0;
        return <article className="sba-panel" key={row.id}>
          <h3>{row.teacher?.name || row.teacher?.email} · {row.month}/{row.year}</h3>
          <p>Base {money(row.baseAmount)} + Bonus {money(row.bonusAmount)} − Deductions {money(row.deductionAmount)} = <strong>{money(row.finalAmount)}</strong></p>
          <p>Status: {row.status} · Paid: {money(row.paidAmount)} · Balance: {money(row.balance)}</p>
          {row.legacyUnreconciled && <p role="status">Historical paid status has no verified disbursement record. Reconcile it before changing the balance.</p>}
          <div className="sba-row-actions"><button className="site-btn-secondary" onClick={() => downloadSalaryStatement(row)}>Download statement</button>{!hasHistory && !row.legacyUnreconciled && <button className="site-btn-secondary" onClick={() => setSalary({ ...row, teacherId: row.teacherId })}>Edit obligation</button>}{!row.legacyUnreconciled && row.balance > 0 && row.status !== "ON_HOLD" && <button className="site-btn-primary" onClick={() => { setPaymentTarget(row); setPayment({ amount: String(row.balance), paidOn: todayInIndia(), account: "BANK", reference: "" }); }}>Record payment</button>}{row.legacyUnreconciled && <button className="site-btn-primary" onClick={() => { setReconcileTarget(row); setReconciliation({ amount: String(Math.max(0, row.finalAmount - (row.paidAmount || 0))), ledgerTransactionId: "", note: "" }); }}>Reconcile legacy record</button>}{!hasHistory && !row.legacyUnreconciled && <button className="sba-btn-danger" onClick={() => setConfirm(row)}>Delete unpaid obligation</button>}</div>
          {!!row.disbursements?.length && <div><h4>Payment history</h4>{row.disbursements.map(item => <p key={item.id}>{item.paidOn} · {money(item.amount)} · {item.account}{item.reference ? ` · ${item.reference}` : ""}{item.reversal ? ` · Reversed: ${item.reversal.reason}` : <button className="site-btn-secondary" onClick={() => { setReverseTarget({ ...item, salaryId: row.id }); setReversal({ reason: "", reversedOn: todayInIndia() }); }}>Reverse payment</button>}</p>)}</div>}
          {!!row.reconciliations?.length && <div><h4>Historical reconciliation</h4>{row.reconciliations.map(item => <p key={item.id}>{money(item.amount)} · {item.ledgerTransactionId || "No ledger link"} · {item.note}</p>)}</div>}
        </article>;
      }) : <SbaEmptyState title="No salary records" description="Create an obligation when a salary is approved for the selected period." />}</section>
    </>}

    {tab === "assistance" && <section className="sba-panel"><h2>Assistance</h2><Link href="/admin/assistance" className="site-btn-primary">Review requests</Link></section>}
    {loading && <p role="status">Refreshing…</p>}

    {paymentTarget && <div className="sba-dialog-backdrop"><form className="sba-dialog" role="dialog" aria-modal="true" aria-labelledby="salary-payment-title" onSubmit={submitPayment}><h2 id="salary-payment-title">Record salary payment</h2><p>Remaining balance: {money(paymentTarget.balance)}. The payment and expense ledger entry will be recorded together.</p><label>Amount<input aria-label="Salary payment amount" type="number" min="1" max={paymentTarget.balance} required value={payment.amount} onChange={event => setPayment({ ...payment, amount: event.target.value })} /></label><label>Paid on<input aria-label="Salary payment date" type="date" required value={payment.paidOn} onChange={event => setPayment({ ...payment, paidOn: event.target.value })} /></label><label>Account<select aria-label="Salary payment account" value={payment.account} onChange={event => setPayment({ ...payment, account: event.target.value })}><option value="CASH">Cash</option><option value="BANK">Bank</option><option value="OTHER">Other</option></select></label><label>Reference<input aria-label="Salary payment reference" value={payment.reference} onChange={event => setPayment({ ...payment, reference: event.target.value })} /></label><div className="sba-dialog-actions"><button type="button" className="site-btn-secondary" onClick={() => setPaymentTarget(null)}>Cancel</button><button className="site-btn-primary" disabled={busy}>{busy ? "Recording…" : "Record payment"}</button></div></form></div>}
    {reverseTarget && <div className="sba-dialog-backdrop"><form className="sba-dialog" role="dialog" aria-modal="true" aria-labelledby="salary-reversal-title" onSubmit={submitReversal}><h2 id="salary-reversal-title">Reverse salary payment</h2><p>This posts a linked compensating income entry; the original ledger transaction remains intact.</p><label>Reason<textarea aria-label="Salary reversal reason" required minLength={3} maxLength={500} value={reversal.reason} onChange={event => setReversal({ ...reversal, reason: event.target.value })} /></label><label>Reversal date<input aria-label="Salary reversal date" type="date" required value={reversal.reversedOn} onChange={event => setReversal({ ...reversal, reversedOn: event.target.value })} /></label><div className="sba-dialog-actions"><button type="button" className="site-btn-secondary" onClick={() => setReverseTarget(null)}>Cancel</button><button className="site-btn-primary" disabled={busy}>{busy ? "Reversing…" : "Confirm reversal"}</button></div></form></div>}
    {reconcileTarget && <div className="sba-dialog-backdrop"><form className="sba-dialog" role="dialog" aria-modal="true" aria-labelledby="salary-reconcile-title" onSubmit={submitReconciliation}><h2 id="salary-reconcile-title">Reconcile historical salary</h2><p>This records historical paid amount and audit context only. It does not create a new payment or ledger entry.</p><label>Verified amount<input aria-label="Reconciled amount" type="number" min="1" max={reconcileTarget.finalAmount} required value={reconciliation.amount} onChange={event => setReconciliation({ ...reconciliation, amount: event.target.value })} /></label><label>Existing ledger transaction ID (optional)<input aria-label="Existing ledger transaction ID" value={reconciliation.ledgerTransactionId} onChange={event => setReconciliation({ ...reconciliation, ledgerTransactionId: event.target.value })} /></label><label>Reconciliation note<textarea aria-label="Reconciliation note" minLength={8} maxLength={500} required value={reconciliation.note} onChange={event => setReconciliation({ ...reconciliation, note: event.target.value })} /></label><div className="sba-dialog-actions"><button type="button" className="site-btn-secondary" onClick={() => setReconcileTarget(null)}>Cancel</button><button className="site-btn-primary" disabled={busy}>{busy ? "Reconciling…" : "Record reconciliation"}</button></div></form></div>}
    <SbaConfirmDialog open={!!confirm} title="Delete unpaid salary obligation?" description="Only records without payments or historical payment status may be deleted." confirmLabel="Delete obligation" busy={busy} onCancel={() => setConfirm(null)} onConfirm={removeSalary} />
  </div></main>;
}
