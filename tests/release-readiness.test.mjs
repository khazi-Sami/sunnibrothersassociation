import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { automaticMeetAllowed } from "../lib/googleMeetAvailability.ts";

test("Production automatic Meet creation requires an explicit enablement flag", () => {
  assert.equal(automaticMeetAllowed({ VERCEL_ENV: "production" }), false);
  assert.equal(automaticMeetAllowed({ VERCEL_ENV: "production", GOOGLE_MEET_AUTOMATIC_ENABLED: "0" }), false);
  assert.equal(automaticMeetAllowed({ VERCEL_ENV: "production", GOOGLE_MEET_AUTOMATIC_ENABLED: "1" }), true);
  assert.equal(automaticMeetAllowed({ VERCEL_ENV: "preview" }), true);
});

test("retired donation checkout cannot be served or installed", () => {
  assert.equal(existsSync(new URL("../app/api/razorpay/order/route.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("../app/api/razorpay/verify/route.ts", import.meta.url)), false);
  const dependencies = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).dependencies;
  assert.equal("razorpay" in dependencies, false);
  const donation = readFileSync(new URL("../app/donation/donationClient.tsx", import.meta.url), "utf8");
  assert.match(donation, /Online donations will be available soon\./);
  assert.doesNotMatch(donation, /checkout|payment gateway|sdk/i);
});
