import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { isImportType, type ImportValidation } from "@/lib/admin/importCatalog";
import { validateImport } from "@/lib/admin/importValidation";
import { applyImport, withImportLock } from "@/lib/admin/importApply";
import { MAX_IMPORT_FILE_BYTES, parseXlsx, WorkbookError } from "@/lib/admin/xlsx";

export const runtime = "nodejs";
export const maxDuration = 60;

const isCommitted = (status: string) => status === "COMMITTED" || status === "COMMITTED_WITH_ERRORS";

function validationFingerprint(validation: ImportValidation) {
  return createHash("sha256").update(JSON.stringify({
    validRows: validation.preview.map(({ rowNumber, action }) => [rowNumber, action]),
    issues: validation.issues.map(({ rowNumber, field, message }) => [rowNumber, field, message]),
  })).digest("hex");
}

function storedValidationFingerprint(plan: unknown) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return null;
  const value = (plan as Record<string, unknown>).validationFingerprint;
  return typeof value === "string" ? value : null;
}

async function admin() {
  const user = await getCurrentDatabaseUser();
  if (!user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (user.role !== "ADMIN") return { response: NextResponse.json({ error: "Administrator access required" }, { status: 403 }) };
  return { user };
}

export async function GET(request: Request) {
  const auth = await admin();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const view = url.searchParams.get("view");
  const prisma = getPrisma();
  if (view === "references") {
    const [years, grades, courses] = await Promise.all([
      prisma.centreAcademicYear.findMany({ orderBy: { startsOn: "desc" }, select: { id: true, name: true, startsOn: true, endsOn: true } }),
      prisma.centreGrade.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } }),
      prisma.course.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true } }),
    ]);
    return NextResponse.json({ years, grades, courses }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const batches = await prisma.adminImportBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: {
    id: true, kind: true, filename: true, status: true, totalRows: true, validRows: true, errorRows: true,
    committedRows: true, createdAt: true, committedAt: true, createdById: true,
  } });
  return NextResponse.json({ batches }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const auth = await admin();
  if (auth.response) return auth.response;
  const { user } = auth;
  try {
    const form = await request.formData();
    const mode = form.get("mode");
    const kindValue = form.get("type");
    const batchId = form.get("batchId");
    const file = form.get("file");
    if ((mode !== "preview" && mode !== "commit") || typeof kindValue !== "string" || !isImportType(kindValue)) return NextResponse.json({ error: "Choose a supported import type and action." }, { status: 400 });
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx")) return NextResponse.json({ error: "Upload an .xlsx workbook." }, { status: 400 });
    if (file.size < 22 || file.size > MAX_IMPORT_FILE_BYTES) return NextResponse.json({ error: `Workbook must be between 22 bytes and ${Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB.` }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sourceHash = createHash("sha256").update(bytes).digest("hex");
    const rows = parseXlsx(bytes);
    const prisma = getPrisma();

    if (mode === "preview") {
      const already = await prisma.adminImportBatch.findUnique({ where: { kind_sourceHash: { kind: kindValue, sourceHash } }, select: { id: true, status: true, committedRows: true } });
      if (already && isCommitted(already.status)) return NextResponse.json({ error: "This exact workbook was already imported.", batchId: already.id, status: already.status, committedRows: already.committedRows }, { status: 409 });
      const validation = await validateImport(prisma, kindValue, rows);
      const fingerprint = validationFingerprint(validation);
      const rowErrors = validation.issues.slice(0, 1000);
      const batch = await prisma.adminImportBatch.upsert({
        where: { kind_sourceHash: { kind: kindValue, sourceHash } },
        create: {
          kind: kindValue, filename: file.name.slice(0, 180), sourceHash, status: "PREVIEWED",
          totalRows: rows.length, validRows: validation.validRows.length, errorRows: validation.issues.length,
          rowErrors: rowErrors as unknown as object[], plan: { validationFingerprint: fingerprint }, createdById: user.id,
        },
        update: { filename: file.name.slice(0, 180), totalRows: rows.length, validRows: validation.validRows.length, errorRows: validation.issues.length, rowErrors: rowErrors as unknown as object[], plan: { validationFingerprint: fingerprint } },
        select: { id: true, status: true, committedRows: true, committedAt: true },
      });
      await prisma.adminImportBatch.updateMany({ where: { id: batch.id, status: { notIn: ["COMMITTED", "COMMITTED_WITH_ERRORS"] } }, data: { status: "PREVIEWED" } });
      const state = await prisma.adminImportBatch.findUniqueOrThrow({ where: { id: batch.id }, select: { id: true, status: true, committedRows: true } });
      if (isCommitted(state.status)) return NextResponse.json({ error: "This exact workbook was already imported.", batchId: state.id, status: state.status, committedRows: state.committedRows }, { status: 409 });
      return NextResponse.json({ batchId: state.id, kind: kindValue, filename: file.name.slice(0, 180), totalRows: rows.length, validRows: validation.validRows.length, errorRows: validation.issues.length, preview: validation.preview, issues: rowErrors, issuesTruncated: validation.issues.length > rowErrors.length }, { headers: { "Cache-Control": "private, no-store" } });
    }

    if (typeof batchId !== "string" || batchId.length > 128) return NextResponse.json({ error: "Run a dry-run preview before confirming this import." }, { status: 400 });
    const existing = await prisma.adminImportBatch.findUnique({ where: { id: batchId } });
    if (!existing || existing.kind !== kindValue || existing.sourceHash !== sourceHash) return NextResponse.json({ error: "The file does not match the selected preview. Preview it again." }, { status: 409 });
    if (isCommitted(existing.status)) return NextResponse.json({ batchId, status: existing.status, importedRows: existing.committedRows, skippedRows: Math.max(0, existing.totalRows - existing.committedRows), alreadyCommitted: true });
    const result = await withImportLock(prisma, batchId, async tx => {
      const batch = await tx.adminImportBatch.findUnique({ where: { id: batchId } });
      if (!batch || batch.kind !== kindValue || batch.sourceHash !== sourceHash) throw new Error("Import preview changed. Preview the workbook again.");
      if (isCommitted(batch.status)) return { status: batch.status, importedRows: batch.committedRows, skippedRows: Math.max(0, batch.totalRows - batch.committedRows), alreadyCommitted: true };
      const validation = await validateImport(tx, kindValue, rows);
      if (storedValidationFingerprint(batch.plan) !== validationFingerprint(validation) || validation.validRows.length === 0) {
        await tx.adminImportBatch.update({ where: { id: batch.id }, data: { status: "NEEDS_REVIEW", validRows: validation.validRows.length, errorRows: validation.issues.length, rowErrors: validation.issues.slice(0, 1000) as unknown as object[] } });
        return { status: "NEEDS_REVIEW", issues: validation.issues.slice(0, 1000), issuesTruncated: validation.issues.length > 1000 };
      }
      const applied = await applyImport(tx, user, kindValue, validation.validRows);
      const status = validation.issues.length ? "COMMITTED_WITH_ERRORS" : "COMMITTED";
      await tx.adminImportBatch.update({ where: { id: batch.id }, data: { status, committedRows: applied.createdRows, committedAt: new Date(), validRows: validation.validRows.length, errorRows: validation.issues.length, rowErrors: validation.issues.slice(0, 1000) as unknown as object[] } });
      return { status, importedRows: applied.createdRows, skippedRows: Math.max(0, rows.length - validation.validRows.length), alreadyCommitted: false };
    });
    if (result.status === "NEEDS_REVIEW") return NextResponse.json({ error: "The workbook changed or conflicts were added since preview. Review these rows and preview again.", ...result }, { status: 409 });
    if (!isCommitted(result.status)) return NextResponse.json({ error: "Import did not complete." }, { status: 500 });
    return NextResponse.json({ batchId, ...result });
  } catch (error) {
    if (error instanceof WorkbookError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002") return NextResponse.json({ error: "A record changed during import and conflicted with an existing unique record. No partial rows were saved; preview the workbook again." }, { status: 409 });
    const message = error instanceof Error ? error.message : "Import failed.";
    console.error("[admin-import] request failed", { message });
    return NextResponse.json({ error: "Import failed safely. No partial rows were saved. Review the workbook and try again." }, { status: 500 });
  }
}
