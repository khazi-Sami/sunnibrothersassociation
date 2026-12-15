"use client";

type Section = "courses" | "classes" | "recordings";
const cache = new Map<string, { data?: unknown; at: number; pending?: Promise<unknown> }>();
const keyFor = (userId: string, section: Section) => userId + ":" + section;

export function cachedSection(userId: string, section: Section) {
  return cache.get(keyFor(userId, section))?.data;
}

export function fetchSection(userId: string, section: Section, refresh = false): Promise<unknown> {
  const key = keyFor(userId, section);
  const entry = cache.get(key) ?? { at: 0 };
  if (entry.pending) return entry.pending;
  if (!refresh && entry.data && Date.now() - entry.at < 30000) return Promise.resolve(entry.data);
  const pending = fetch("/api/education/" + section, { cache: "no-store" }).then(async response => {
    if (!response.ok) throw new Error("Unable to load " + section);
    const data = await response.json();
    entry.data = data;
    entry.at = Date.now();
    return data;
  }).finally(() => { entry.pending = undefined; });
  entry.pending = pending;
  cache.set(key, entry);
  return pending;
}
