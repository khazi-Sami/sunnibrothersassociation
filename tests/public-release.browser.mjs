import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.TEST_BASE_URL || "http://localhost:3001";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto(`${base}/donation`);
    assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: "Online donations will be available soon." }).waitFor();
    assert.equal(await page.locator(".donation-cause-card").count(), 6);
    assert.equal(await page.locator("script[src*='checkout'], button:has-text('Pay now')").count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  }
  for (const [path, heading] of [["privacy", "Privacy"], ["terms", "Terms of use"]]) {
    assert.equal(await page.getByRole("link", { name: heading }).count(), 1);
    const response = await page.goto(`${base}/${path}`);
    assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await page.getByRole("link", { name: heading }).waitFor();
  }
  assert.equal((await page.request.post(`${base}/api/razorpay/order`)).status(), 404);
  assert.equal((await page.request.post(`${base}/api/razorpay/verify`)).status(), 404);
  console.log("public donation, legal pages, footer links, retired routes and 3 layouts: PASS");
} finally {
  await browser.close();
}
