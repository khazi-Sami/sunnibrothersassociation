"use client";

import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, Check, ChevronDown, Clock3, FileSpreadsheet, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { IMPORT_CATALOG, IMPORT_TYPES, type ImportType } from "@/lib/admin/importCatalog";
import styles from "./workspace.module.css";

type Preview = { batchId: string; kind: ImportType; filename: string; totalRows: number; validRows: number; errorRows: number; preview: Array<{ rowNumber: number; action: string; summary: string }>; issues: Array<{ rowNumber: number; field: string; message: string }>; issuesTruncated: boolean };
type Batch = { id: string; kind: string; filename: string; status: string; totalRows: number; validRows: number; errorRows: number; committedRows: number; createdAt: string; committedAt: string | null };
type Year = { id: string; name: string; startsOn: string; endsOn: string };
type Grade = { id: string; name: string; sortOrder: number };
type RolloverCandidate = { enrollmentId: string; studentNumber: string | null; name: string | null; currentGradeId: string; currentGrade: string; suggestedAction: Decision["action"]; suggestedGradeId: string | null; suggestedGrade: string | null };
type Decision = { enrollmentId: string; action: "PROMOTE" | "REPEAT" | "GRADUATE" | "WITHDRAW" | "DEFER"; targetGradeId: string | null };
type RollPreview = { batchId: string; source: Year; target: Year; decisions: number; plan: Decision[]; grades: Grade[] };
type WorkspaceInitial = { history: Batch[]; years: Year[]; grades: Grade[]; courses: Array<{ id: string; title: string }> };

const labels: Record<ImportType, string> = Object.fromEntries(IMPORT_TYPES.map(type => [type, IMPORT_CATALOG[type].label])) as Record<ImportType, string>;
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value));

export default function ImportsWorkspace({ initial }: { initial: WorkspaceInitial }) {
  const [type, setType] = useState<ImportType>(IMPORT_TYPES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [history, setHistory] = useState<Batch[]>(initial.history);
  const [years, setYears] = useState<Year[]>(initial.years);
  const [grades, setGrades] = useState<Grade[]>(initial.grades);
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>(initial.courses);
  const [rollSource, setRollSource] = useState("");
  const [rollTarget, setRollTarget] = useState("");
  const [candidates, setCandidates] = useState<RolloverCandidate[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [rollPreview, setRollPreview] = useState<RollPreview | null>(null);
  const [busy, setBusy] = useState<"preview" | "commit" | "roll-roster" | "roll-preview" | "roll-commit" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"import" | "rollover" | null>(null);

  const load = useCallback(async () => {
    try {
      const [historyResponse, refsResponse] = await Promise.all([fetch("/api/admin/imports", { cache: "no-store" }), fetch("/api/admin/imports?view=references", { cache: "no-store" })]);
      const [historyData, refsData] = await Promise.all([historyResponse.json(), refsResponse.json()]);
      if (!historyResponse.ok || !refsResponse.ok) throw new Error(historyData.error || refsData.error || "Unable to load import workspace.");
      setHistory(Array.isArray(historyData.batches) ? historyData.batches : []);
      setYears(Array.isArray(refsData.years) ? refsData.years : []);
      setGrades(Array.isArray(refsData.grades) ? refsData.grades : []);
      setCourses(Array.isArray(refsData.courses) ? refsData.courses : []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load import workspace."); }
  }, []);

  const templateHref = useMemo(() => `/api/admin/imports/template?type=${type}`, [type]);
  const clearPreview = () => { setPreview(null); setMessage(""); setError(""); };

  async function runPreview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) { setError("Choose an .xlsx file before previewing."); return; }
    setBusy("preview"); setError(""); setMessage(""); setPreview(null);
    const data = new FormData(); data.set("mode", "preview"); data.set("type", type); data.set("file", file);
    try {
      const response = await fetch("/api/admin/imports", { method: "POST", body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Workbook preview failed.");
      setPreview(result as Preview);
      setMessage(`Dry run complete: ${result.validRows} valid rows and ${result.errorRows} rows needing attention.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Workbook preview failed."); }
    finally { setBusy(null); }
  }

  async function commitImport() {
    if (!file || !preview || preview.validRows < 1) return;
    setBusy("commit"); setError(""); setMessage("Revalidating the workbook and applying its valid rows…"); setConfirm(null);
    const data = new FormData(); data.set("mode", "commit"); data.set("type", type); data.set("batchId", preview.batchId); data.set("file", file);
    try {
      const response = await fetch("/api/admin/imports", { method: "POST", body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Import did not complete.");
      setMessage(`${result.importedRows} valid rows imported${result.skippedRows ? `; ${result.skippedRows} invalid rows skipped` : ""}${result.alreadyCommitted ? " (this upload was already committed)" : ""}.`);
      setPreview(null); setFile(null);
      const input = document.getElementById("bulk-xlsx-file") as HTMLInputElement | null; if (input) input.value = "";
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Import did not complete."); }
    finally { setBusy(null); }
  }

  async function loadRoster() {
    if (!rollSource) { setError("Choose a source academic year first."); return; }
    setBusy("roll-roster"); setError(""); setMessage(""); setRollPreview(null);
    try {
      const response = await fetch(`/api/admin/rollover?sourceYearId=${encodeURIComponent(rollSource)}`, { cache: "no-store" });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not load rollover roster.");
      setCandidates(result.candidates || []);
      setRollTarget(rollTarget || years.find(year => year.id !== rollSource && new Date(year.startsOn) > new Date(result.source.endsOn))?.id || "");
      const initial: Decision[] = (result.candidates || []).map((row: RolloverCandidate) => ({ enrollmentId: row.enrollmentId, action: row.suggestedAction, targetGradeId: row.suggestedGradeId }));
      setDecisions(initial); setMessage(`${initial.length} students are active at the end of the source year.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load rollover roster."); }
    finally { setBusy(null); }
  }

  function changeDecision(enrollmentId: string, action: Decision["action"]) {
    const row = candidates.find(item => item.enrollmentId === enrollmentId);
    const targetGradeId = action === "REPEAT" ? row?.currentGradeId || null : action === "PROMOTE" ? row?.suggestedGradeId || grades.find(grade => grade.sortOrder > (grades.find(item => item.id === row?.currentGradeId)?.sortOrder ?? -1))?.id || null : null;
    setDecisions(current => current.map(item => item.enrollmentId === enrollmentId ? { enrollmentId, action, targetGradeId } : item));
    setRollPreview(null);
  }

  function changeTarget(enrollmentId: string, targetGradeId: string) {
    setDecisions(current => current.map(item => item.enrollmentId === enrollmentId ? { ...item, targetGradeId } : item));
    setRollPreview(null);
  }

  async function previewRollover() {
    if (!rollSource || !rollTarget || !decisions.length) { setError("Choose both years and load the student roster before reviewing."); return; }
    setBusy("roll-preview"); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/rollover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "preview", sourceYearId: rollSource, targetYearId: rollTarget, decisions }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not prepare rollover preview.");
      setRollPreview(result as RollPreview); setConfirm("rollover");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not prepare rollover preview."); }
    finally { setBusy(null); }
  }

  async function commitRollover() {
    if (!rollPreview) return;
    setBusy("roll-commit"); setConfirm(null); setError(""); setMessage("Saving grade history and preparing the destination enrollments…");
    try {
      const response = await fetch("/api/admin/rollover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "commit", batchId: rollPreview.batchId }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Academic rollover failed.");
      setMessage(`${result.applied} student decisions applied. ${result.deferred} deferred. Existing fee assignments remain attached to their original enrollments.`);
      setCandidates([]); setDecisions([]); setRollPreview(null); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Academic rollover failed."); }
    finally { setBusy(null); }
  }

  const actionCounts = decisions.reduce<Record<string, number>>((counts, item) => ({ ...counts, [item.action]: (counts[item.action] || 0) + 1 }), {});

  return <main className={`interior-page ${styles.page}`}><div className="interior-shell">
    <header className="sba-page-header"><div><span className="sba-eyebrow">Administration · Academic operations</span><h1>Imports &amp; bulk operations</h1><p>Bring verified academic records into SBA in a reviewable, auditable way. Every workbook starts with a dry run.</p></div><button type="button" className="site-btn-secondary" onClick={() => void load()} disabled={busy !== null}><RefreshCw size={16} aria-hidden="true"/> Refresh workspace</button></header>
    <nav className={styles.jump} aria-label="Import and bulk operation sections"><a href="#imports">Excel imports</a><a href="#rollover">Academic-year rollover</a><a href="#history">Import history</a></nav>
    {error && <p className={styles.error} role="alert">{error}</p>}{message && <p className={styles.notice} role="status">{message}</p>}

    <section id="imports" className={styles.panel} aria-labelledby="imports-heading"><div className={styles.panelHead}><div><span className="sba-eyebrow">Excel · dry run · audit trail</span><h2 id="imports-heading">Bulk data import</h2><p>Payments and ledger transactions are excluded. Reconcile historical payments separately using the finance workflow.</p></div><FileSpreadsheet size={25} aria-hidden="true"/></div>
      <div className={styles.callout}><ShieldCheck size={18} aria-hidden="true"/><span>Student numbers are used as stable identifiers. New students stay pending approval; new teachers stay pending activation. Existing records and payments are never silently overwritten.</span></div>
      <form onSubmit={runPreview} className={styles.form}>
        <label><span>Workbook type</span><select value={type} onChange={event => { setType(event.target.value as ImportType); clearPreview(); }} disabled={busy !== null}>{IMPORT_TYPES.map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></label>
        <p className={styles.description}>{IMPORT_CATALOG[type].description}</p>
        {(type === "COURSE_ASSIGNMENTS" || type === "FEE_ASSIGNMENTS" || type === "TEACHER_ASSIGNMENTS" || type === "CENTRE_ENROLLMENTS" || type === "PHYSICAL_ATTENDANCE" || type === "FEE_STRUCTURES") && <details className={styles.reference}><summary><ChevronDown size={16} aria-hidden="true"/> Reference values</summary><div><p><strong>Academic years:</strong> {years.map(year => `${year.name} (${year.id})`).join(" · ") || "No years configured"}</p><p><strong>Grades:</strong> {grades.map(grade => `${grade.name} (${grade.id})`).join(" · ") || "No grades configured"}</p>{type === "COURSE_ASSIGNMENTS" && <p><strong>Course IDs:</strong> {courses.map(course => `${course.title} (${course.id})`).join(" · ") || "No courses configured"}</p>}</div></details>}
        <label className={styles.fileLabel}><span>Choose an Excel workbook (.xlsx, up to 4 MB)</span><input id="bulk-xlsx-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => { setFile(event.target.files?.[0] || null); clearPreview(); }} disabled={busy !== null}/></label>
        <div className={styles.formActions}><a className="site-btn-secondary" href={templateHref} download><ArrowDownToLine size={16} aria-hidden="true"/> Download template</a><button className="site-btn-primary" type="submit" disabled={!file || busy !== null}><Upload size={16} aria-hidden="true"/>{busy === "preview" ? "Validating workbook…" : "Validate and preview"}</button></div>
      </form>
    </section>

    {preview && <section className={styles.panel} aria-labelledby="preview-heading"><div className={styles.panelHead}><div><span className="sba-eyebrow">Review before importing</span><h2 id="preview-heading">{preview.filename}</h2><p>{preview.validRows} of {preview.totalRows} rows ready to import · {preview.errorRows} rows need attention.</p></div><span className={preview.errorRows ? styles.badgeWarn : styles.badgeOk}>{preview.errorRows ? "Review errors" : "Ready"}</span></div>
      {preview.errorRows > 0 && <div className={styles.errorList}><h3><AlertTriangle size={17} aria-hidden="true"/> Row errors ({preview.errorRows})</h3><div className={styles.scroll}><table><thead><tr><th>Row</th><th>Field</th><th>Issue</th></tr></thead><tbody>{preview.issues.map((issue, index) => <tr key={`${issue.rowNumber}-${issue.field}-${index}`}><td>{issue.rowNumber}</td><td>{issue.field}</td><td>{issue.message}</td></tr>)}</tbody></table></div>{preview.issuesTruncated && <p>Showing the first 1,000 row errors.</p>}<a className="site-btn-secondary" href={`/api/admin/imports/${preview.batchId}/errors`}><ArrowDownToLine size={15} aria-hidden="true"/> Download error report</a></div>}
      <div className={styles.scroll}><table><thead><tr><th>Row</th><th>Action</th><th>Record</th></tr></thead><tbody>{preview.preview.slice(0, 100).map((row, index) => <tr key={`${row.rowNumber}-${index}`}><td>{row.rowNumber}</td><td>{row.action}</td><td>{row.summary}</td></tr>)}</tbody></table></div>{preview.preview.length > 100 && <p className={styles.description}>Showing first 100 valid row changes; all {preview.validRows} valid rows will be committed.</p>}
      {preview.kind === "FEE_ASSIGNMENTS" && <p className={styles.warning}><AlertTriangle size={16} aria-hidden="true"/> This assigns fee installments only. No historical payment or finance ledger entry will be created.</p>}
      <button className="site-btn-primary" type="button" disabled={preview.validRows < 1 || busy !== null} onClick={() => setConfirm("import")}><Check size={16} aria-hidden="true"/> Confirm import of {preview.validRows} rows</button>
    </section>}

    <section id="rollover" className={styles.panel} aria-labelledby="rollover-heading"><div className={styles.panelHead}><div><span className="sba-eyebrow">Preserve academic history</span><h2 id="rollover-heading">Academic-year rollover</h2><p>Preview each student decision, including promotion, repeating, graduation, withdrawal, or deferment.</p></div><Clock3 size={25} aria-hidden="true"/></div>
      <div className={styles.yearControls}><label><span>Source academic year</span><select value={rollSource} onChange={event => { setRollSource(event.target.value); setCandidates([]); setRollPreview(null); }}><option value="">Select year</option>{years.map(year => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label><label><span>Destination academic year</span><select value={rollTarget} onChange={event => { setRollTarget(event.target.value); setRollPreview(null); }}><option value="">Select later year</option>{years.filter(year => year.id !== rollSource).map(year => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label><button className="site-btn-secondary" type="button" disabled={!rollSource || busy !== null} onClick={() => void loadRoster()}>{busy === "roll-roster" ? "Loading roster…" : "Load active students"}</button></div>
      <p className={styles.note}>Outstanding fees stay on the historical enrollment. The rollover creates no duplicate fee assignments or payments. Add destination-year installments separately after review.</p>
      {candidates.length > 0 && <><div className={styles.rollStats}>{Object.entries(actionCounts).map(([action, count]) => <span key={action}><strong>{count}</strong> {action.toLowerCase()}</span>)}</div><div className={styles.scroll}><table><thead><tr><th>Student</th><th>Current grade</th><th>Decision</th><th>Destination grade</th></tr></thead><tbody>{candidates.map(candidate => { const decision = decisions.find(item => item.enrollmentId === candidate.enrollmentId); if (!decision) return null; const currentOrder = grades.find(item => item.id === candidate.currentGradeId)?.sortOrder ?? -1; return <tr key={candidate.enrollmentId}><td><strong>{candidate.name || "Student"}</strong><small>{candidate.studentNumber || "No student number"}</small></td><td>{candidate.currentGrade}</td><td><select aria-label={`Academic decision for ${candidate.name || candidate.studentNumber || "student"}`} value={decision.action} onChange={event => changeDecision(candidate.enrollmentId, event.target.value as Decision["action"])}><option value="PROMOTE">Promote</option><option value="REPEAT">Repeat grade</option><option value="GRADUATE">Graduate</option><option value="WITHDRAW">Withdraw</option><option value="DEFER">Defer decision</option></select></td><td>{decision.action === "PROMOTE" || decision.action === "REPEAT" ? <select aria-label={`Destination grade for ${candidate.name || candidate.studentNumber || "student"}`} value={decision.targetGradeId || ""} onChange={event => changeTarget(candidate.enrollmentId, event.target.value)}><option value="">Choose grade</option>{grades.filter(grade => decision.action === "REPEAT" ? grade.id === candidate.currentGradeId : grade.sortOrder > currentOrder).map(grade => <option key={grade.id} value={grade.id}>{grade.name}</option>)}</select> : <span>—</span>}</td></tr>; })}</tbody></table></div><button className="site-btn-primary" type="button" disabled={!rollTarget || busy !== null || decisions.some(item => (item.action === "PROMOTE" || item.action === "REPEAT") && !item.targetGradeId)} onClick={() => void previewRollover()}>{busy === "roll-preview" ? "Preparing decisions…" : "Review rollover decisions"}</button></>}
      {candidates.length === 0 && rollSource && <p className={styles.empty}>Load the source-year roster to review individual decisions.</p>}
    </section>

    <section id="history" className={styles.panel} aria-labelledby="history-heading"><div className={styles.panelHead}><div><span className="sba-eyebrow">Traceable operations</span><h2 id="history-heading">Import history</h2><p>Previewed and completed batches from the latest 50 import operations.</p></div><FileSpreadsheet size={24} aria-hidden="true"/></div>
      {history.length ? <div className={styles.scroll}><table><thead><tr><th>File / operation</th><th>Status</th><th>Rows</th><th>Started</th><th>Reports</th></tr></thead><tbody>{history.map(batch => { const committed = batch.status === "COMMITTED" || batch.status === "COMMITTED_WITH_ERRORS"; return <tr key={batch.id}><td><strong>{labels[batch.kind as ImportType] || batch.kind}</strong><small>{batch.filename}</small></td><td><span className={committed ? styles.badgeOk : styles.badgeWarn}>{batch.status.replaceAll("_", " ")}</span></td><td>{committed ? `${batch.committedRows} applied` : `${batch.validRows} valid`} · {batch.errorRows} errors</td><td>{dateLabel(batch.createdAt)}</td><td>{batch.errorRows > 0 && <a href={`/api/admin/imports/${batch.id}/errors`}>Error report</a>}</td></tr>; })}</tbody></table></div> : <p className={styles.empty}>No import batches have been previewed yet.</p>}
    </section>

    {confirm && <div className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget) setConfirm(null); }}><section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="confirm-title" onKeyDown={event => { if (event.key === "Escape") { setConfirm(null); return; } if (event.key !== "Tab") return; const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled])')); const first = buttons[0], last = buttons[buttons.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }}><span className="sba-eyebrow">Explicit confirmation required</span><h2 id="confirm-title">{confirm === "import" ? `Import ${preview?.validRows || 0} valid rows?` : "Apply academic-year rollover?"}</h2><p>{confirm === "import" ? `${preview?.filename || "This workbook"} will be revalidated immediately. ${preview?.errorRows || 0} invalid rows will be skipped; existing records and payments will not be overwritten.` : `${rollPreview?.decisions || 0} student decisions from ${rollPreview?.source.name} to ${rollPreview?.target.name} will be applied in one transaction. Historical attendance and fees remain attached to source-year enrollments.`}</p>{confirm === "import" && preview?.errorRows ? <p className={styles.warning}><AlertTriangle size={16} aria-hidden="true"/> This is a partially valid import. Invalid rows will not be saved.</p> : null}<div className={styles.dialogActions}><button autoFocus className="site-btn-secondary" type="button" onClick={() => setConfirm(null)}>Go back</button><button className="site-btn-primary" type="button" disabled={busy !== null} onClick={() => confirm === "import" ? void commitImport() : void commitRollover()}>{confirm === "import" ? "Confirm import" : "Confirm rollover"}</button></div></section></div>}
  </div></main>;
}
