import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

export const runtime = "nodejs";
const csv = (value: unknown) => {
  let cell = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replaceAll('"', '""')}"`;
};

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Administrator access required" }, { status: 403 });
  const { id } = await params;
  const batch = await getPrisma().adminImportBatch.findUnique({ where: { id }, select: { filename: true, rowErrors: true } });
  if (!batch) return NextResponse.json({ error: "Import history record not found." }, { status: 404 });
  const rows = Array.isArray(batch.rowErrors) ? batch.rowErrors as Array<{ rowNumber?: number; field?: string; message?: string }> : [];
  const content = ["Row,Field,Error", ...rows.map(row => [row.rowNumber || "", row.field || "", row.message || ""].map(csv).join(","))].join("\n");
  const filename = `sba-import-errors-${batch.filename.replace(/[^\w.-]+/g, "-").slice(0, 100)}.csv`;
  return new Response(content, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
}
