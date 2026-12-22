import { NextResponse } from "next/server";
import { canTeach, getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getGoogleConnectionStatus, revokeGoogleConnection } from "@/lib/googleMeet";

export const runtime = "nodejs";

export async function GET() {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canTeach(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(await getGoogleConnectionStatus(user.id), { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(req: Request) {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canTeach(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const result = await revokeGoogleConnection(user.id);
  return NextResponse.json({ disconnected: true, providerRevoked: result.providerRevoked });
}
