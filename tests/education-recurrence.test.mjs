import assert from "node:assert/strict";
import test from "node:test";
import { buildRecurringDates } from "../lib/education/recurrence.ts";

const at = (value) => new Date(value);

test("creates daily occurrences inclusively with the same local class time", () => {
  const dates = buildRecurringDates(at("2026-12-16T04:30:00.000Z"), {
    frequency: "DAILY",
    weekdays: [],
    endsAt: at("2026-12-18T04:30:00.000Z"),
  });
  assert.deepEqual(dates.map(date => date.toISOString()), [
    "2026-12-16T04:30:00.000Z",
    "2026-12-17T04:30:00.000Z",
    "2026-12-18T04:30:00.000Z",
  ]);
});

test("creates only selected weekly weekdays in Asia/Kolkata", () => {
  const dates = buildRecurringDates(at("2026-12-16T04:30:00.000Z"), {
    frequency: "WEEKLY",
    weekdays: [1, 3, 5],
    endsAt: at("2026-12-23T04:30:00.000Z"),
  });
  assert.deepEqual(dates.map(date => date.toISOString()), [
    "2026-12-16T04:30:00.000Z",
    "2026-12-18T04:30:00.000Z",
    "2026-12-21T04:30:00.000Z",
    "2026-12-23T04:30:00.000Z",
  ]);
});

test("uses the Indian local weekday even when the UTC date is the previous day", () => {
  const dates = buildRecurringDates(at("2026-12-15T18:45:00.000Z"), {
    frequency: "WEEKLY",
    weekdays: [3],
    endsAt: at("2026-12-23T18:45:00.000Z"),
  });
  assert.deepEqual(dates.map(date => date.toISOString()), [
    "2026-12-15T18:45:00.000Z",
    "2026-12-22T18:45:00.000Z",
  ]);
});

test("rejects empty weeks, invalid weekdays, too-short ranges, ranges over one year and over 100 occurrences", () => {
  const start = at("2026-12-16T04:30:00.000Z");
  assert.throws(() => buildRecurringDates(start, { frequency: "WEEKLY", weekdays: [], endsAt: at("2026-12-20T04:30:00.000Z") }), /Choose at least one weekday/);
  assert.throws(() => buildRecurringDates(start, { frequency: "WEEKLY", weekdays: [7], endsAt: at("2026-12-23T04:30:00.000Z") }), /valid weekdays/);
  assert.throws(() => buildRecurringDates(start, { frequency: "WEEKLY", weekdays: [1], endsAt: at("2026-12-17T04:30:00.000Z") }), /at least two/);
  assert.throws(() => buildRecurringDates(start, { frequency: "DAILY", weekdays: [], endsAt: at("2027-12-18T04:30:00.000Z") }), /within one year/);
  assert.throws(() => buildRecurringDates(start, { frequency: "DAILY", weekdays: [], endsAt: at("2027-03-30T04:30:00.000Z") }), /up to 100 occurrences/);
});
