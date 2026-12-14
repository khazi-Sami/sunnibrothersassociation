import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
config({path:'.env.local',quiet:true});
const url=new URL(process.env.DATABASE_URL||'');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/sunnibrothers_demo');assert.ok(process.env.DEMO_PASSWORD);
const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
await mkdir('/tmp/sba-meet-qa',{recursive:true});
const browser=await chromium.launch({headless:true});const ids=[];const base=process.env.TEST_BASE_URL || 'http://localhost:3000';
async function login(email){const context=await browser.newContext();const page=await context.newPage();await page.goto(base+'/login');await page.locator('#login-email').fill(email);await page.locator('#login-password').fill(process.env.DEMO_PASSWORD);await Promise.all([page.waitForURL(/dashboard|admin/),page.locator('button[type=submit]').click()]);return {context,page}}
try{
 const teacher=await login('teacher1@example.test');
 for(const [index,type] of ['INDIVIDUAL','GROUP'].entries()){
  await teacher.page.goto(base+'/education?action=schedule');
  await teacher.page.locator('#create-live-class').getByLabel('Course',{exact:true}).selectOption('demo-course-0');
  await teacher.page.getByLabel('Title',{exact:true}).fill('Browser tuition '+type);
  await teacher.page.getByLabel('Subject',{exact:true}).fill('Algebra');
  await teacher.page.locator('#create-live-class').getByLabel('Session type',{exact:true}).selectOption(type);
  await teacher.page.getByRole('checkbox',{name:'Demo student 1',exact:true}).check();
  if(type==='GROUP')await teacher.page.getByRole('checkbox',{name:'Demo student 2',exact:true}).check();
  await teacher.page.getByLabel('Date (IST)',{exact:true}).fill(new Date(Date.now()+25*86400000).toISOString().slice(0,10));
  await teacher.page.getByLabel('Time (India Standard Time)',{exact:true}).fill(index?'14:00':'12:00');
  await teacher.page.getByRole('button',{name:/Google Meet Interactive Class/}).click();
  await teacher.page.getByLabel('Google Meet URL',{exact:false}).fill('https://meet.google.com/abc-defg-hij');
  for(const width of [1440,1024,768,390]){await teacher.page.setViewportSize({width,height:900});const overflow=await teacher.page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth);assert.equal(overflow,false,`form overflow ${width}`);await teacher.page.screenshot({path:`/tmp/sba-meet-qa/${type}-${width}.png`,fullPage:true})}
  const response=teacher.page.waitForResponse(r=>r.url().endsWith('/api/education/classes')&&r.request().method()==='POST');await teacher.page.getByRole('button',{name:'Publish Class',exact:true}).click();const r=await response;assert.equal(r.status(),201,await r.text());ids.push((await r.json()).class.id);await teacher.page.locator('.sba-dialog-backdrop').waitFor({state:'hidden'});
 }
 const admin=await login('admin1@example.test');await admin.page.goto(base+'/education');
 const learnerFilter=await prisma.user.findUnique({where:{email:'student1@example.test'}});
 for(const [label,value] of [['teacher','teacher1@example.test'],['student',learnerFilter.id],['subject','Algebra'],['course','demo-course-0'],['session type','GROUP'],['provider','GOOGLE_MEET'],['status','SCHEDULED']])await admin.page.getByLabel(`Filter by ${label}`,{exact:true}).selectOption(value);
 assert.equal(await admin.page.getByRole('heading',{name:'Browser tuition GROUP',exact:true}).count(),1);assert.equal(await admin.page.getByRole('heading',{name:'Browser tuition INDIVIDUAL',exact:true}).count(),0);
 const id=ids[0];assert.equal((await teacher.context.request.post(base+`/api/education/classes/${id}/start`)).status(),200);
 const student=await login('student1@example.test');
 await student.context.route('**/api/education/classes/*/join',async route=>{const response=await route.fetch({maxRedirects:0});assert.equal(response.status(),303);assert.equal(response.headers().location,'https://meet.google.com/abc-defg-hij');await route.fulfill({status:200,contentType:'text/html',body:'<h1>Simulated Google Meet</h1>'})});
 await student.page.goto(base+`/education/live/${id}`);
 for(const width of [1440,1024,768,390]){await student.page.setViewportSize({width,height:900});assert.equal(await student.page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,`classroom overflow ${width}`)}
 const popup=student.page.waitForEvent('popup');await student.page.getByRole('button',{name:'Join Meeting',exact:true}).click();const meeting=await popup;await meeting.getByRole('heading',{name:'Simulated Google Meet'}).waitFor();
 const learner=await prisma.user.findUnique({where:{email:'student1@example.test'}});assert.ok((await prisma.classAttendance.findUnique({where:{classId_studentId:{classId:id,studentId:learner.id}}})).joinClickedAt);
 await teacher.page.goto(base+`/teacher/attendance/${id}`);await teacher.page.getByRole('button',{name:'PRESENT',exact:true}).click();await teacher.page.getByRole('button',{name:'Save attendance',exact:true}).click();await teacher.page.getByText('Attendance saved.',{exact:true}).waitFor();
 await teacher.page.goto(base+`/education/live/${id}`);const ended=teacher.page.waitForResponse(r=>r.url().endsWith(`/classes/${id}/end`));await teacher.page.getByRole('button',{name:'End Class',exact:true}).click();assert.equal((await ended).status(),200);assert.equal((await prisma.class.findUnique({where:{id}})).status,'ENDED');
 console.log('Browser individual/group creation, four responsive widths, simulated Meet redirect, join evidence, manual marking, end class: PASS');
}finally{await browser.close();await prisma.class.deleteMany({where:{id:{in:ids}}});await prisma.$disconnect()}
