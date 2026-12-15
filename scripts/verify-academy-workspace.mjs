import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const base = process.env.PREVIEW_URL;
const share = readFileSync(process.env.PREVIEW_SHARE_URL_FILE, "utf8").trim();
assert.equal(new URL(share).hostname, new URL(base).hostname);
const accounts = JSON.parse(readFileSync(process.env.PREVIEW_ACCESS_FILE, "utf8")).credentials;
const browser = await chromium.launch();
mkdirSync("docs/screenshots", {recursive:true});
try {
  for (const role of ["TEACHER","ADMIN","STUDENT"]) {
    const account = accounts.find(a => a.role === role);
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    const page = await context.newPage();
    await page.goto(share);
    await page.goto(base + "/login");
    await page.waitForLoadState("networkidle");
    await page.locator("#login-email").fill(account.email);
    await page.locator("#login-password").fill(account.password);
    await Promise.all([page.waitForURL(/dashboard|admin/),page.locator("button[type=submit]").click()]);
    const requests = [];
    page.on("request", r => { if (r.url().includes("/api/education/")) requests.push(r.url()); });
    const start = Date.now();
    await page.goto(base + "/education", {waitUntil:"domcontentloaded"});
    await page.getByText("Algebra Basics", {exact:false}).first().waitFor({timeout:60000});
    console.log(JSON.stringify({role, navigationMs:Date.now()-start, educationRequests:requests.length}));
    if (role === "TEACHER") {
      await page.screenshot({path:"docs/screenshots/academy-desktop.png",fullPage:true});
      await page.getByRole("button",{name:"Start Live Class",exact:true}).click();
      await page.getByRole("dialog").waitFor();
      await page.screenshot({path:"docs/screenshots/create-class.png"});
      await page.getByRole("dialog").getByRole("radio",{name:"Google Meet"}).check();
      await page.getByLabel("Class title").fill("Preview workspace verification");
      await page.getByPlaceholder("Paste your link").fill("https://meet.google.com/abc-defg-hij");
      const response = page.waitForResponse(r=>r.url().endsWith("/api/education/classes") && r.request().method()==="POST");
      const t = Date.now();
      await page.getByRole("dialog").getByRole("button",{name:"Start Live Class"}).click();
      const result = await response;
      assert.equal(result.status(),201,await result.text());
      const klass = (await result.json()).class;
      assert.equal(klass.status,"LIVE");
      await page.waitForURL("**/education/live/" + klass.id);
      console.log(JSON.stringify({createAndStartMs:Date.now()-t,status:klass.status}));
      const end = await context.request.post(base + "/api/education/classes/" + klass.id + "/end");
      assert.equal(end.status(),200);
      await page.setViewportSize({width:390,height:844});
      await page.goto(base + "/education", {waitUntil:"domcontentloaded"});
      await page.getByRole("button",{name:"Start Live Class",exact:true}).waitFor();
      await page.screenshot({path:"docs/screenshots/academy-mobile.png",fullPage:true});
    }
    await context.close();
  }
} finally { await browser.close(); }
