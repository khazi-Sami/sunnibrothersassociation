export type RecurringScheduleDates = {
  frequency: "DAILY" | "WEEKLY";
  weekdays: number[];
  endsAt: Date;
};

function istWeekday(date: Date) {
  return new Date(date.getTime() + 330 * 60 * 1000).getUTCDay();
}

export function buildRecurringDates(start: Date, recurrence: RecurringScheduleDates) {
  if (Number.isNaN(start.getTime()) || Number.isNaN(recurrence.endsAt.getTime()) || recurrence.endsAt <= start || recurrence.endsAt.getTime() - start.getTime() > 366 * 24 * 60 * 60 * 1000) {
    throw new Error("Recurrence end date must be within one year after the first class.");
  }
  const weekdays = [...new Set(recurrence.weekdays)];
  if (weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error("Choose valid weekdays for the recurring class.");
  if (recurrence.frequency === "WEEKLY" && !weekdays.length) throw new Error("Choose at least one weekday for the weekly class.");
  const dates: Date[] = [start];
  for (let time = start.getTime() + 24 * 60 * 60 * 1000; time <= recurrence.endsAt.getTime(); time += 24 * 60 * 60 * 1000) {
    const date = new Date(time);
    if (recurrence.frequency === "DAILY" || weekdays.includes(istWeekday(date))) dates.push(date);
    if (dates.length > 100) throw new Error("A class series can include up to 100 occurrences.");
  }
  if (dates.length < 2) throw new Error("Choose an end date that includes at least two class occurrences.");
  return dates;
}
