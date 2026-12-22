import AdminShell from "@/app/components/sba/AdminShell";
import { requireRole } from "@/lib/roleAccess";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole("ADMIN");
  return <AdminShell userId={session.user.id}>{children}</AdminShell>;
}
