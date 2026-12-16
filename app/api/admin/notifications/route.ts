import { NextResponse } from "next/server"; import { getCurrentDatabaseUser } from "@/lib/databaseAuth"; import { getPrisma } from "@/lib/prisma";
async function access() { const user = await getCurrentDatabaseUser(); return user?.role === "ADMIN" ? user : null; }
export async function GET(req: Request) {
  if (!await access()) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const prisma = getPrisma();
  if (new URL(req.url).searchParams.get("summary") === "unread") {
    return NextResponse.json({ unreadCount: await prisma.adminNotification.count({ where: { isRead: false } }) }, { headers: { "Cache-Control": "private, no-store" } });
  }
  return NextResponse.json({ notifications: await prisma.adminNotification.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function PATCH(req: Request) { const session = await access(); if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); const body = await req.json().catch(() => null); const prisma = getPrisma(); const isRead=body?.isRead!==false; if (body?.all === true) await prisma.adminNotification.updateMany({ where: { isRead:!isRead }, data: { isRead } }); else if (typeof body?.id === "string") await prisma.adminNotification.update({ where: { id: body.id }, data: { isRead } }); else return NextResponse.json({ error: "id or all is required" }, { status: 400 }); return NextResponse.json({ ok: true }); }
export async function DELETE(req:Request){if(!await access())return NextResponse.json({error:"Forbidden"},{status:403});const id=new URL(req.url).searchParams.get("id");if(!id)return NextResponse.json({error:"id is required"},{status:400});try{await getPrisma().adminNotification.delete({where:{id}});return NextResponse.json({ok:true});}catch{return NextResponse.json({error:"Notification not found"},{status:404});}}
