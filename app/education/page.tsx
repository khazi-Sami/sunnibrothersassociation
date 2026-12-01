import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import EducationClient from "./EducationClient";

export default async function EducationPage({ searchParams }: { searchParams: Promise<{ action?: string }> }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect("/login");
  }

  const { action } = await searchParams;
  return <EducationClient role={session.user.role} initialAction={action} />;
}
