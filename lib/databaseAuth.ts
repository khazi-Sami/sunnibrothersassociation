import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function getCurrentDatabaseUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  // The JWT callback revalidates account state and session version against
  // the database on every session read.
  const user = session.user;
  return user?.isActive && (user.role !== "STUDENT" || user.studentStatus === "ACTIVE") ? user : null;
}

export function canTeach(user: Awaited<ReturnType<typeof getCurrentDatabaseUser>>) {
  return Boolean(user && (user.role === "ADMIN" || (user.role === "TEACHER" && user.teacherProfile?.status === "ACTIVE")));
}
