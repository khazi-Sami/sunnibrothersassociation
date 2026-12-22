import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";

export async function requireRole(...roles: Array<"ADMIN" | "TEACHER" | "STUDENT">) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (!roles.includes(session.user.role)) redirect("/dashboard");
  const user = await getCurrentDatabaseUser();
  if (!user) redirect("/login");
  if (user.role === "TEACHER" && !canTeach(user)) redirect("/profile");
  return session;
}
