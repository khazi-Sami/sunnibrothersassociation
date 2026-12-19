import CentreWorkspace from "@/app/components/centre/CentreWorkspace";
import { dateOnly, indiaDay } from "@/lib/centre/dates";

export default async function CentrePage({ searchParams }: { searchParams: Promise<{ tab?: string; day?: string; yearId?: string }> }) {
  const params = await searchParams;
  let initialDay = indiaDay();
  if (params.day) { try { dateOnly(params.day); initialDay = params.day; } catch { /* Use the current local day for an invalid link. */ } }
  return <CentreWorkspace role="ADMIN" initialDay={initialDay} initialTab={params.tab} initialYearId={params.yearId} />;
}
