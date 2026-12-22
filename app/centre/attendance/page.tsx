import { redirect } from "next/navigation";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { indiaDay } from "@/lib/centre/dates";
import CentreWorkspace from "@/app/components/centre/CentreWorkspace";
export default async function CentreAttendancePage() {
  const user = await getCurrentDatabaseUser();
  if (!user) redirect("/login");
  if (user.role === "ADMIN") redirect("/admin/centre");
  if (user.role !== "TEACHER" && user.role !== "STUDENT") redirect("/");
  return <CentreWorkspace role={user.role} initialDay={indiaDay()} />;
}
