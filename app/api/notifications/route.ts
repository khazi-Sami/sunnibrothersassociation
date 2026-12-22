import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "STUDENT") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const notifications = await getPrisma().studentNotification.findMany({ where: { studentId: session.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  return NextResponse.json({ notifications });
}
export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "STUDENT") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string") return NextResponse.json({ error: "Invalid notification" }, { status: 400 });
  const result = await getPrisma().studentNotification.updateMany({ where: { id: body.id, studentId: session.user.id }, data: { isRead: true } });
  return NextResponse.json({ ok: result.count > 0 }, { status: result.count ? 200 : 404 });
}
