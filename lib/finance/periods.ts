import { dateOnly, indiaBounds, isoDay } from "@/lib/centre/dates";

export type FinancePeriod = "day" | "week" | "month" | "quarter" | "year" | "academic" | "custom";
export type DateRange = { from: string; to: string; start: Date; endExclusive: Date };

function shiftDay(day: string, amount: number) {
  const value = dateOnly(day);
  value.setUTCDate(value.getUTCDate() + amount);
  return isoDay(value);
}

export function dateRange(from: string, to: string, maxDays = 3660): DateRange {
  const first = dateOnly(from);
  const last = dateOnly(to);
  if (from > to) throw new Error("Start date must be before end date");
  const days = Math.floor((last.getTime() - first.getTime()) / 86400000) + 1;
  if (days > maxDays) throw new Error(`Date range cannot exceed ${maxDays} days`);
  return { from, to, start: indiaBounds(from).start, endExclusive: indiaBounds(to).end };
}

export function rangeForPeriod(input: {
  period: FinancePeriod;
  anchor: string;
  from?: string;
  to?: string;
  academicYear?: { startsOn: Date | string; endsOn: Date | string } | null;
}): DateRange {
  const { period, anchor } = input;
  dateOnly(anchor);
  if (period === "custom") {
    if (!input.from || !input.to) throw new Error("Choose a start and end date");
    return dateRange(input.from, input.to);
  }
  if (period === "academic") {
    if (!input.academicYear) throw new Error("Select an academic year");
    const from = typeof input.academicYear.startsOn === "string" ? input.academicYear.startsOn.slice(0, 10) : isoDay(input.academicYear.startsOn);
    const to = typeof input.academicYear.endsOn === "string" ? input.academicYear.endsOn.slice(0, 10) : isoDay(input.academicYear.endsOn);
    return dateRange(from, to);
  }
  if (period === "day") return dateRange(anchor, anchor);
  const anchorDate = dateOnly(anchor);
  if (period === "week") {
    const mondayOffset = (anchorDate.getUTCDay() + 6) % 7;
    const from = shiftDay(anchor, -mondayOffset);
    return dateRange(from, shiftDay(from, 6));
  }
  if (period === "month") return dateRange(anchor.slice(0, 8) + "01", shiftDay(anchor.slice(0, 8) + "01", new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() + 1, 0)).getUTCDate() - 1));
  if (period === "quarter") {
    const month = anchorDate.getUTCMonth();
    const firstMonth = Math.floor(month / 3) * 3;
    const from = isoDay(new Date(Date.UTC(anchorDate.getUTCFullYear(), firstMonth, 1)));
    const last = new Date(Date.UTC(anchorDate.getUTCFullYear(), firstMonth + 3, 0));
    return dateRange(from, isoDay(last));
  }
  if (period === "year") return dateRange(`${anchorDate.getUTCFullYear()}-01-01`, `${anchorDate.getUTCFullYear()}-12-31`);
  throw new Error("Unsupported report period");
}

export function indiaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
