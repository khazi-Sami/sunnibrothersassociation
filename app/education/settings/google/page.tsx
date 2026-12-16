import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import GoogleMeetConnectionCard from "./GoogleMeetConnectionCard";

export default async function GoogleMeetSettingsPage({ searchParams }: { searchParams: Promise<{ google?: string; reason?: string }> }) {
  const user = await getCurrentDatabaseUser();
  if (!user) redirect("/login");
  if (user.role === "STUDENT" && user.studentStatus !== "ACTIVE") redirect("/account-status");
  if (!canTeach(user)) redirect("/education");

  const query = await searchParams;
  return <main className="interior-page" style={{ minHeight: "100vh", padding: "32px 20px" }}>
    <section className="interior-shell" style={{ maxWidth: 820, margin: "0 auto", padding: 24 }}>
      <Link href="/education" className="site-btn-secondary">Back to Education</Link>
      <p style={{ color: "#1a6045", fontWeight: 800, textTransform: "uppercase", letterSpacing: ".12em", margin: "28px 0 8px" }}>Teaching workspace</p>
      <h1 style={{ color: "#173127", margin: 0 }}>Google Meet connection</h1>
      <p style={{ color: "#586a62", lineHeight: 1.7 }}>Connect a Google account to create meeting spaces automatically when you start an SBA class. This connection is separate from your SBA sign-in.</p>
      <GoogleMeetConnectionCard result={query.google} reason={query.reason} />
    </section>
  </main>;
}
