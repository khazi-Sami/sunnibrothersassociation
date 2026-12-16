import { NextResponse } from "next/server";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";

type SearchResult = { id: string; label: string; detail: string; kind: string; href: string };

export async function GET(request: Request) {
  const actor = await getCurrentDatabaseUser();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (actor.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 80) ?? "";
  if (query.length < 2) return NextResponse.json({ results: [] }, { headers: { "Cache-Control": "private, no-store" } });

  const db = getPrisma();
  const contains = { contains: query, mode: "insensitive" as const };
  const [students, teachers, courses, classes, families] = await Promise.all([
    db.user.findMany({ where: { role: "STUDENT", OR: [{ name: contains }, { email: contains }, { studentNumber: contains }] }, orderBy: { name: "asc" }, take: 4, select: { id: true, name: true, email: true, studentNumber: true, studentStatus: true } }),
    db.user.findMany({ where: { role: "TEACHER", OR: [{ name: contains }, { email: contains }] }, orderBy: { name: "asc" }, take: 4, select: { id: true, name: true, email: true, teacherProfile: { select: { status: true } } } }),
    db.course.findMany({ where: { title: contains }, orderBy: { title: "asc" }, take: 4, select: { id: true, title: true, teacher: { select: { name: true, email: true } } } }),
    db.class.findMany({ where: { OR: [{ title: contains }, { course: { title: contains } }] }, orderBy: { scheduledAt: "desc" }, take: 4, select: { id: true, title: true, scheduledAt: true, status: true, course: { select: { title: true } } } }),
    db.family.findMany({ where: { OR: [{ familyName: contains }, { primaryGuardianName: contains }] }, orderBy: { updatedAt: "desc" }, take: 4, select: { id: true, familyName: true, primaryGuardianName: true, city: true } }),
  ]);

  const encoded = encodeURIComponent(query);
  const results: SearchResult[] = [
    ...students.map(item => ({ id: `student-${item.id}`, label: item.name || item.email, detail: [item.studentNumber, item.email, item.studentStatus.replaceAll("_", " ")].filter(Boolean).join(" · "), kind: "Student", href: `/admin/students?q=${encoded}` })),
    ...teachers.map(item => ({ id: `teacher-${item.id}`, label: item.name || item.email, detail: [item.email, item.teacherProfile?.status ?? "Profile incomplete"].filter(Boolean).join(" · "), kind: "Teacher", href: `/admin/teachers?q=${encoded}` })),
    ...courses.map(item => ({ id: `course-${item.id}`, label: item.title, detail: `Course · ${item.teacher.name || item.teacher.email}`, kind: "Course", href: `/courses/${item.id}` })),
    ...classes.map(item => ({ id: `class-${item.id}`, label: item.title, detail: `${item.course.title} · ${item.status.toLowerCase()} · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(item.scheduledAt)}`, kind: "Class", href: `/classes/${item.id}` })),
    ...families.map(item => ({ id: `family-${item.id}`, label: item.familyName || item.primaryGuardianName, detail: `${item.primaryGuardianName} · ${item.city}`, kind: "Family", href: `/admin/families?q=${encoded}` })),
  ];

  return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
}
