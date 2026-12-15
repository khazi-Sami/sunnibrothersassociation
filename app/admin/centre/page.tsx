import CentreWorkspace from "@/app/components/centre/CentreWorkspace";
import { indiaDay } from "@/lib/centre/dates";
export default function CentrePage() {
  return <CentreWorkspace role="ADMIN" initialDay={indiaDay()} />;
}
