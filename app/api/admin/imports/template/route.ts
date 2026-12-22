import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { IMPORT_CATALOG, isImportType } from "@/lib/admin/importCatalog";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Administrator access required" }, { status: 403 });
  const type = new URL(request.url).searchParams.get("type") || "";
  if (!isImportType(type)) return NextResponse.json({ error: "Unknown template type." }, { status: 400 });
  const { sheetsBlob } = await import("@/lib/centre/export");
  const template = IMPORT_CATALOG[type];
  const blob = await sheetsBlob([{ name: template.worksheet, rows: [template.headers] }]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Response(bytes, { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="sba-${type.toLowerCase().replaceAll("_", "-")}-template.xlsx"`,
    "Content-Length": String(bytes.byteLength), "Cache-Control": "private, no-store",
  } });
}
