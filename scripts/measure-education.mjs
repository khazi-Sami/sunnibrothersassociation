import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const base = process.env.PREVIEW_URL;
const credentials = JSON.parse(readFileSync(process.env.PREVIEW_ACCESS_FILE, "utf8")).credentials.find(c => c.role === "TEACHER");
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(readFileSync(process.env.PREVIEW_SHARE_URL_FILE, "utf8").trim());
  await page.goto(base + "/login");
  await page.waitForLoadState("networkidle");
  await page.locator("#login-email").fill(credentials.email);
  await page.locator("#login-password").fill(credentials.password);
  await Promise.all([page.waitForURL(/dashboard/), page.locator("button[type=submit]").click()]);
  for (let i = 0; i < 2; i++) {
    const requests = [];
    const listener = r => requests.push(r.url());
    page.on("request", listener);
    const start = Date.now();
    const ready = page.waitForResponse(r => r.url().includes("/api/education/classes"), { timeout: 60000 });
    await page.goto(base + "/education", { waitUntil: "domcontentloaded" });
    await (await ready).finished();
    page.off("request", listener);
    console.log(JSON.stringify({ navigation: i + 1, ms: Date.now() - start, educationRequests: requests.filter(x => x.includes("/api/education/")).length, totalRequests: requests.length }));
    for (const path of ["courses", "classes", "recordings"]) {
      const t = Date.now();
      const r = await context.request.get(base + "/api/education/" + path);
      console.log(JSON.stringify({ path, ms: Date.now() - t, status: r.status(), bytes: (await r.body()).length }));
    }
  }
} finally { await browser.close(); }
