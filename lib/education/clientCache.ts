"use client";

type Section = "courses" | "classes" | "recordings";
const cache = new Map<string, { data?: unknown; at: number; pending?: Promise<unknown> }>();
const keyFor = (userId: string, section: Section) => userId + ":" + section;

function expandClasses(data: Record<string, unknown>) {
  const enrollments = data.enrollmentsByCourse as Record<string, unknown[]> | undefined;
  if (!enrollments || !Array.isArray(data.classes)) return data;
  return { classes: data.classes.map(item => {
    const row = item as { course: { id: string } };
    return { ...row, course: { ...row.course, enrollments: enrollments[row.course.id] || [] } };
  }) };
}

export function cachedSection(userId: string, section: Section) {
  return cache.get(keyFor(userId, section))?.data;
}

export function fetchSection(userId: string, section: Section, refresh = false): Promise<unknown> {
  const key = keyFor(userId, section);
  const entry = cache.get(key) ?? { at: 0 };
  if (entry.pending) return entry.pending;
  if (!refresh && entry.data && Date.now() - entry.at < 30000) return Promise.resolve(entry.data);
  const pending = fetch("/api/education/" + section + (section === "courses" ? "" : "?limit=50" + (section === "classes" ? "&compact=1" : "")), { cache: "no-store" }).then(async response => {
    if (!response.ok) throw new Error("Unable to load " + section);
    const data = expandClasses(await response.json());
    const previous = entry.data as Record<string, { id: string }[]> | undefined;
    if (section !== "courses" && previous && previous[section]?.length > 50) {
      const fresh = data as Record<string, { id: string }[]>;
      const ids = new Set(fresh[section].map(item => item.id));
      entry.data = { [section]: [...fresh[section], ...previous[section].slice(50).filter(item => !ids.has(item.id))] };
    } else entry.data = data;
    entry.at = Date.now();
    return entry.data;
  }).finally(() => { entry.pending = undefined; });
  entry.pending = pending;
  cache.set(key, entry);
  return pending;
}

export async function fetchMoreSection(userId: string, section: "classes" | "recordings", offset: number) {
  const entry = cache.get(keyFor(userId, section));
  if (!entry?.data) throw new Error("Load the first page before continuing");
  if (entry.pending) return entry.pending;
  const pending = fetch("/api/education/" + section + "?limit=50&offset=" + offset + (section === "classes" ? "&compact=1" : ""), { cache: "no-store" })
    .then(async response => {
      if (!response.ok) throw new Error("Unable to load more " + section);
      const next = expandClasses(await response.json()) as Record<string, { id: string }[]>;
      const previous = entry.data as Record<string, { id: string }[]>;
      const merged = new Map([...previous[section], ...next[section]].map(item => [item.id, item]));
      entry.data = { [section]: [...merged.values()] };
      return entry.data;
    }).finally(() => { entry.pending = undefined; });
  entry.pending = pending;
  return pending;
}
