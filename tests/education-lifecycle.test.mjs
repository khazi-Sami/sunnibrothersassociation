import assert from "node:assert/strict";
import { test } from "node:test";
import { computeClassStatus } from "../lib/education/liveClasses.ts";

test("elapsed schedule never changes classroom status", () => {
  for (const status of ["SCHEDULED", "LIVE", "ENDED", "CANCELLED"]) {
    assert.equal(computeClassStatus(new Date("2020-01-01T00:00:00Z"), 30, status), status);
  }
});
