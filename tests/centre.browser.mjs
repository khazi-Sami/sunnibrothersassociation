import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { performance } from "node:perf_hooks";
const base=process.env.TEST_BASE_URL||"http://localhost:3001";
const local=["localhost","127.0.0.1"].includes(new URL(base).hostname);
if(!local&&process.env.CENTRE_BROWSER_PREVIEW!=="1")throw new Error("Explicit preview browser authorization required");
const accounts=process.env.CENTRE_DEMO_ACCOUNT_FILE?JSON.parse(await readFile(process.env.CENTRE_DEMO_ACCOUNT_FILE,"utf8")).credentials:
  ["ADMIN","TEACHER","STUDENT"].flatMap(role=>[{role,email:role.toLowerCase()+"1@example.test",password:process.env.DEMO_PASSWORD}]);
const engine=process.env.CENTRE_BROWSER_WEBKIT==="1"?webkit:chromium;
const browser=await engine.launch();
const contexts=[];
async function login(role){
  const account=accounts.find(a=>a.role===role);assert.ok(account?.password,"Demo account required");
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});contexts.push(ctx);
  if(process.env.CENTRE_PREVIEW_SHARE_URL)await ctx.request.get(process.env.CENTRE_PREVIEW_SHARE_URL);
  const csrf=await (await ctx.request.get(base+"/api/auth/csrf")).json();
  const res=await ctx.request.post(base+"/api/auth/callback/credentials",{form:{csrfToken:csrf.csrfToken,email:account.email,password:account.password,callbackUrl:base+"/education",json:"true"}});
  assert.equal(res.status(),200,"Sign-in request");
  const session=await (await ctx.request.get(base+"/api/auth/session")).json();assert.equal(session.user?.role,role,"Session role");
  return ctx;
}
try{
  const admin=await login("ADMIN"),page=await admin.newPage();
  await page.goto(base+"/admin");
  await page.getByRole("heading",{name:"Community command centre"}).waitFor();
  await page.getByRole("heading",{name:"Daily operations"}).waitFor();
  await page.getByText("Fees outstanding",{exact:true}).waitFor();
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Admin overview overflow "+width);
    if(local&&process.env.CENTRE_SCREENSHOTS==="1"&&width===1440){await mkdir("docs/screenshots",{recursive:true});await page.screenshot({path:"docs/screenshots/admin-overview-after.png",fullPage:true})}
  }
  await page.getByRole("button",{name:"Search administration records"}).click();
  await page.getByPlaceholder("Search students, staff, families, courses…").fill("Centre Demo Student 06");
  const studentResult=page.getByRole("link",{name:/Centre Demo Student 06/}).first();await studentResult.waitFor();await studentResult.click();
  await page.getByText("Centre Demo Student 06",{exact:true}).first().waitFor();
  await page.getByRole("heading",{name:"Academic year and physical attendance history"}).waitFor();
  await page.getByRole("heading",{name:"Fee statement and receipts"}).waitFor();
  await page.getByText("Guardian and private contact details",{exact:true}).waitFor();
  await page.getByRole("navigation",{name:"Breadcrumb"}).getByText("Student profile",{exact:true}).waitFor();
  const studentProfilePath=new URL(page.url()).pathname;
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Student profile overflow "+width);
    if(local&&process.env.CENTRE_SCREENSHOTS==="1"&&width===1440){await mkdir("docs/screenshots",{recursive:true});await page.screenshot({path:"docs/screenshots/student-profile-after.png",fullPage:true})}
  }
  await page.getByRole("button",{name:"Search administration records"}).click();
  await page.getByText("Recently accessed",{exact:true}).waitFor();
  await page.keyboard.press("Escape");
  await page.goto(base+"/admin/students");await page.locator("a.sba-student-link").first().click();
  await page.getByRole("heading",{name:"Academic year and physical attendance history"}).waitFor();
  const start=performance.now();await page.goto(base+"/admin/centre");await page.getByText("Grade-wise attendance").waitFor();
  const overviewMs=Math.round(performance.now()-start);
  assert.ok(await page.getByText("49",{exact:true}).first().isVisible());
  if(local&&process.env.CENTRE_SCREENSHOTS==="1"){await mkdir("docs/screenshots",{recursive:true});await page.screenshot({path:"docs/screenshots/centre-overview.png",fullPage:true})}
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Viewport overflow "+width);
    if(local&&width===390&&process.env.CENTRE_SCREENSHOTS==="1"){
      await page.waitForFunction(()=>document.querySelector(".sba-admin-sidebar").getBoundingClientRect().right<=0);
      await page.screenshot({path:"docs/screenshots/centre-mobile.png",fullPage:true});
    }
  }
  await page.getByRole("button",{name:"Student attendance",exact:true}).click();
  await page.getByText("Daily attendance register").waitFor();
  await page.getByRole("button",{name:"Mark page present"}).waitFor();
  if(local&&process.env.CENTRE_SCREENSHOTS==="1")await page.screenshot({path:"docs/screenshots/centre-attendance.png",fullPage:true});
  if(local){
    const row=page.locator(".centre-register-row").first();
    const original=await row.getByRole("button",{pressed:true}).innerText();
    await row.getByRole("button",{name:original==="Absent"?"Present":"Absent",exact:true}).click();
    await page.getByRole("button",{name:"Save attendance"}).click();
    await page.getByText("Saved successfully.").waitFor();
    await row.getByRole("button",{name:original,exact:true}).click();
    await page.getByRole("button",{name:"Save attendance"}).click();
  }
  await page.getByRole("button",{name:"Monthly history"}).click();
  await page.getByRole("button",{name:"Export Excel"}).waitFor();
  await page.getByRole("button",{name:"Fees",exact:true}).click();
  await page.getByText("Installment register").waitFor();
  await page.getByText("First installment",{exact:false}).first().waitFor();
  if(local&&process.env.CENTRE_SCREENSHOTS==="1")await page.screenshot({path:"docs/screenshots/centre-fees.png",fullPage:true});
  if(local){
    await page.getByLabel("Search student",{exact:true}).fill("Centre Demo Student 49");
    await page.getByText("Centre Demo Student 49",{exact:true}).first().waitFor();
    await page.locator("tr").filter({hasText:"Centre Demo Student 49"}).getByRole("button",{name:"Collect",exact:true}).click();
    await page.getByLabel("Amount (INR)").fill("50");
    await page.getByLabel("Reference").fill("Local browser test");
    await page.getByRole("button",{name:"Record payment"}).click();
    await page.getByText("Saved successfully.").waitFor();
    const partial=page.locator("tr").filter({hasText:"Centre Demo Student 49"}).filter({has:page.getByText("Partial",{exact:true})});
    await partial.waitFor();
    await partial.getByRole("button",{name:"History",exact:true}).click();
    const payment=page.locator(".centre-subpanel").filter({hasText:"Local browser test"}).filter({has:page.getByRole("button",{name:"Reverse payment"})}).first();
    await payment.getByLabel("Reason",{exact:true}).fill("Local browser test reversal");
    await payment.getByRole("button",{name:"Reverse payment"}).click();
    await page.getByText("Saved successfully.").waitFor();
    await page.getByRole("button",{name:"Staff attendance",exact:true}).click();
    const firstStaff=page.locator(".centre-staff-row").first();
    const status=firstStaff.getByLabel("Status");await status.selectOption(await status.inputValue()==="LATE"?"PRESENT":"LATE");
    await page.getByRole("button",{name:"Save staff attendance"}).click();
    await page.getByText("Saved successfully.").waitFor();
  }
  await page.getByRole("button",{name:"EOD reports",exact:true}).click();
  await page.getByRole("button",{name:"Review",exact:true}).first().click();
  await page.getByText("Report review",{exact:false}).waitFor();
  if(local){
    const [published]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/api/centre")&&r.request().method()==="POST"),page.getByRole("button",{name:"Publish report"}).click()]);
    assert.equal(published.status(),200);
    await page.getByRole("button",{name:"Reopen for correction"}).click();
    await page.getByLabel("Correction reason").fill("Local browser correction");
    const [reopened]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/api/centre")&&r.request().method()==="POST"),page.getByRole("button",{name:"Reopen report",exact:true}).click()]);
    assert.equal(reopened.status(),200);
  }
  const [excel]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Download Excel"}).click()]);
  assert.match(excel.suggestedFilename(),/\.xlsx$/);
  const [pdf]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Download PDF"}).click()]);
  assert.match(pdf.suggestedFilename(),/\.pdf$/);
  if(local&&process.env.CENTRE_SCREENSHOTS==="1")await page.screenshot({path:"docs/screenshots/centre-report.png",fullPage:true});
  const teacher=await login("TEACHER"),tp=await teacher.newPage();await tp.goto(base+"/centre/attendance");
  await tp.getByText("Daily attendance register").waitFor();
  assert.equal((await teacher.request.get(base+"/api/centre?view=summary")).status(),403);
  const student=await login("STUDENT"),sp=await student.newPage();await sp.goto(base+"/centre/attendance");
  await sp.getByText("My physical attendance").waitFor();
  await sp.goto(base+studentProfilePath);await sp.waitForURL(url=>url.pathname==="/dashboard");
  assert.equal((await student.request.get(base+"/api/centre?view=fees")).status(),403);
  const forbidden=await student.request.post(base+"/api/centre",{headers:{origin:new URL(base).origin},data:{action:"createGrade",name:"Forbidden",sortOrder:0}});
  assert.equal(forbidden.status(),403);
  console.log(JSON.stringify({centreBrowser:"PASS",engine:engine.name(),viewports:[390,768,1440],overviewMs,roles:["ADMIN","TEACHER","STUDENT"],exports:["xlsx","pdf"],localAttendanceMutation:local}));
}finally{for(const ctx of contexts)await ctx.close();await browser.close()}
