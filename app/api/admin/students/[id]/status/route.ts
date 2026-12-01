import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor || actor.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.isActive !== "boolean") return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const { id } = await params;
  const result = await getPrisma().user.updateMany({ where: { id, role: "STUDENT" }, data: { isActive: body.isActive } });
  if (!result.count) return NextResponse.json({ error: "Student not found" }, { status: 404 });
  return NextResponse.json({ ok: true, isActive: body.isActive });
}
