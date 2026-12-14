import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export default async function AccountStatus() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (session.user.role !== "STUDENT" || session.user.studentStatus === "ACTIVE") redirect("/dashboard");
  const user = await getPrisma().user.findUnique({ where: { id: session.user.id }, select: { studentStatus: true, rejectionReason: true } });
  const messages = { PENDING_APPROVAL: "Your account has been created successfully. Please wait for administrator approval. Once approved, you will be able to access your classes.", REJECTED: "Your registration was not approved. Please contact the academy for help.", SUSPENDED: "Your account is suspended. Please contact the academy for help.", ACTIVE: "Your account is active." };
  return <main className="interior-page"><section className="interior-shell"><div className="interior-panel"><div className="site-section-label">Account status</div><h1>{user?.studentStatus.replaceAll("_", " ")}</h1><p>{user ? messages[user.studentStatus] : "Account unavailable."}</p>{user?.studentStatus === "REJECTED" && user.rejectionReason && <p>{user.rejectionReason}</p>}<Link href="/notifications">View notifications</Link> · <Link href="/">Back to home</Link></div></section></main>;
}
