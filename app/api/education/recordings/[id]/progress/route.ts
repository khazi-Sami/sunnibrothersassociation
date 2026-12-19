import { studentSessionScope } from "@/lib/education/tuition";
import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentDatabaseUser();
  if (!user || user.role !== "STUDENT") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || (body.completed !== undefined && typeof body.completed !== "boolean")) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const prisma = getPrisma();
  const recording = await prisma.recording.findFirst({ where: { id, class: { ...studentSessionScope(user.id) } }, select: { id: true } });
  if (!recording) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const progress = await prisma.tutorialProgress.upsert({ where: { studentId_recordingId: { studentId: user.id, recordingId: id } }, create: { studentId: user.id, recordingId: id, completed: body.completed ?? false }, update: body.completed === undefined ? { updatedAt: new Date() } : { completed: body.completed } });
  return NextResponse.json({ completed: progress.completed });
}
