import assert from "node:assert/strict";
import { test } from "node:test";
import { feeSummary } from "../lib/finance/data.ts";

function databaseWith(results) {
  let call = 0;
  return { $queryRaw: async () => results[call++] };
}

test("finance fee summary handles BigInt values with the ES2017 TypeScript target", async () => {
  const result = await feeSummary(databaseWith([
    [{ outstanding: BigInt(900), overdue: BigInt(200), owingStudents: BigInt(2), overdueStudents: BigInt(1), gross: BigInt(700), reversed: BigInt(100) }],
    [{ id: "grade", name: "Grade 8", billed: BigInt(1200), concession: BigInt(100), received: BigInt(300), outstanding: BigInt(800), overdue: BigInt(200) }],
    []
  ]), "2026-12-19", "2026-12-01", "2026-12-19");

  assert.equal(result.netCollectedInRange, 600);
  assert.equal(result.outstanding, 900);
  assert.equal(result.overdue, 200);
  assert.equal(result.byGrade[0].received, 300);
});

test("finance fee summary returns zero when the aggregate query has no row", async () => {
  const result = await feeSummary(databaseWith([[], [], []]), "2026-12-19", "2026-12-01", "2026-12-19");
  assert.equal(result.netCollectedInRange, 0);
});
