import { strToU8, zipSync } from "fflate";

export type ExportActor = { role: string } | null;
export function exportAccess(actor: ExportActor) {
  if (!actor) return { status: 401, error: "Unauthorized" } as const;
  if (actor.role !== "ADMIN") return { status: 403, error: "Administrator access required" } as const;
  return null;
}

export type ExportFilters = { yearId?: string; from?: string; to?: string; gradeId?: string; courseId?: string; status?: string; studentId?: string };
function isDay(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export function parseExportFilters(p: URLSearchParams): ExportFilters {
  const f: ExportFilters = {};
  for (const key of ["yearId", "gradeId", "courseId", "studentId"] as const) {
    const v = p.get(key)?.trim(); if (v && v.length <= 100) f[key] = v;
  }
  const from = p.get("from") || "", to = p.get("to") || "";
  if (from && !isDay(from)) throw new Error("Enter a valid start date.");
  if (to && !isDay(to)) throw new Error("Enter a valid end date.");
  if (from) f.from = from;
  if (to) f.to = to;
  if (f.from && f.to && f.from > f.to) throw new Error("The start date must be on or before the end date.");
  const status = p.get("status")?.trim(); if (status && status.length <= 40) f.status = status;
  return f;
}

export type FeePaymentForBalance = { amount: number; reversal: unknown | null };
export function feeBalance(amount: number, concession: number, payments: FeePaymentForBalance[]) {
  const netPaid = payments.reduce((sum, payment) => sum + (payment.reversal ? 0 : payment.amount), 0);
  return { netPaid, balance: Math.max(0, amount - concession - netPaid) };
}

export function escapeSpreadsheetCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  return /^[\s\u0000-\u001f]*[=+@\-]/.test(s) ? `'${s}` : s;
}

export function csvContent(headers: string[], rows: Array<Record<string, unknown>>): string {
  const cell = (value: unknown) => `"${escapeSpreadsheetCell(value).replaceAll('"', '""')}"`;
  return [headers.map(escapeSpreadsheetCell).join(","), ...rows.map(row => headers.map(header => cell(row[header])).join(","))].join("\r\n");
}

export function csvZipContent(manifest: { generatedAt: string; filters: ExportFilters; datasets: string[] }, datasets: Array<{ id: string; fields: string[]; rows: Array<Record<string, unknown>> }>): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "export-manifest.csv": strToU8(csvContent(["generatedAt", "filters", "datasets"], [{ generatedAt: manifest.generatedAt, filters: JSON.stringify(manifest.filters), datasets: manifest.datasets.join("; ") }]))
  };
  for (const dataset of datasets) files[`${dataset.id}.csv`] = strToU8(csvContent(dataset.fields, dataset.rows));
  return zipSync(files);
}
