import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { StudentAccountStatus } from "@prisma/client";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentDatabaseUser();
  if (!actor || actor.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const status = typeof body?.isActive === "boolean" ? (body.isActive ? "ACTIVE" : "SUSPENDED") : body?.status;
  if (!["ACTIVE", "REJECTED", "SUSPENDED"].includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) || null : null;
  const { id } = await params;
  const prisma = getPrisma();
  const result = await prisma.$transaction(async tx => {
    const student = await tx.user.findFirst({ where: { id, role: "STUDENT" }, select: { studentStatus: true, studentNumber: true, approvedAt: true } });
    if (!student) return null;
    const next = status as StudentAccountStatus;
    const updated = await tx.user.update({ where: { id }, data: { studentStatus: next, isActive: next === "ACTIVE", rejectionReason: next === "REJECTED" ? reason : null, ...(next === "ACTIVE" && !student.approvedAt ? { approvedAt: new Date(), approvedById: actor.id, studentNumber: student.studentNumber || `SBA-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}` } : {}) }, select: { id: true, studentStatus: true, isActive: true } });
    if (student.studentStatus !== next) {
      await tx.studentStatusHistory.create({ data: { studentId: id, actorId: actor.id, fromStatus: student.studentStatus, toStatus: next, reason } });
      await tx.studentNotification.create({ data: { studentId: id, type: "ACCOUNT_STATUS", title: "Account status updated", message: `Your account status is ${next.replaceAll("_", " ").toLowerCase()}.` } });
    }
    return updated;
  });
  if (!result) return NextResponse.json({ error: "Student not found" }, { status: 404 });
  return NextResponse.json({ ok: true, ...result });
}
