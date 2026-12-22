"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ClassStatusRefresh({ classId, status }: { classId: string; status: string }) {
  const router = useRouter();
  useEffect(() => {
    if (status === "ENDED" || status === "CANCELLED") return;
    let stopped = false;
    const check = async () => {
      try {
        const response = await fetch(`/api/education/classes/${encodeURIComponent(classId)}`, { cache: "no-store" });
        if (response.ok && !stopped) {
          const data = await response.json();
          if (!stopped && data.class?.status !== status) router.refresh();
        }
      } catch { /* Retry on the next interval. */ }
    };
    const timer = window.setInterval(check, 10000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [classId, status, router]);
  return null;
}
