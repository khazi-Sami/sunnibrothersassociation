export function dateOnly(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid date");
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new Error("Invalid date");
  return date;
}
export function isoDay(value: Date) { return value.toISOString().slice(0,10); }
export function todayIndia() { return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).reduce<Record<string,string>>((a,p)=>{a[p.type]=p.value;return a},{}); }
export function indiaDay() { const p=todayIndia(); return p.year+"-"+p.month+"-"+p.day; }
export function indiaBounds(day: string) {
  const date=dateOnly(day);
  const start=new Date(day+"T00:00:00.000+05:30");
  return {start,end:new Date(start.getTime()+86400000),date};
}
export function monthStart(day: string) { dateOnly(day); return day.slice(0,7)+"-01"; }
export function isWithin(day: Date, start: Date, end: Date | null) { return day >= start && (!end || day < end); }
