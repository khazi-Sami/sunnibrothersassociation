import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
export async function GET(req: Request) {
 const user = await getCurrentDatabaseUser();
 if (!user || !canTeach(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
 const courseId = new URL(req.url).searchParams.get("courseId") || "";
 const course = await getPrisma().course.findFirst({ where: { id: courseId, ...(user.role === "ADMIN" ? {} : { teacherId: user.id }) }, select: { enrollments: { where: { student: { role: "STUDENT", isActive: true, studentStatus: "ACTIVE" } }, select: { student: { select: { id: true, name: true, email: true } } } } } });
 if (!course) return NextResponse.json({ error: "Course not found" }, { status: 404 });
 return NextResponse.json({ students: course.enrollments.map(e => e.student) });
}
