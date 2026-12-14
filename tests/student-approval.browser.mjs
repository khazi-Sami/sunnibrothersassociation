import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
const db = new URL(process.env.DATABASE_URL || '');
assert.equal(db.hostname, '127.0.0.1'); assert.equal(db.pathname, '/sunnibrothers_demo');
const base='http://localhost:3001', password=process.env.DEMO_PASSWORD;
assert.ok(password); const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
const email=`approval-${Date.now()}@example.test`; const browser=await chromium.launch();
let id, injectedId;
try {
  const student=await browser.newContext(); const page=await student.newPage(); await page.goto(base+'/signup');
  for(const width of [390,768,1440]) { await page.setViewportSize({width,height:900}); assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,`signup overflow ${width}`); }
  await page.screenshot({path:'/tmp/sba-student-signup.png',fullPage:true});
  await page.locator('#signup-name').fill('Local Approval Test'); await page.locator('#signup-email').fill(email); await page.locator('#signup-password').fill(password);
  const [registration]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/auth/signup')&&r.request().method()==='POST'),page.getByRole('button',{name:'Create account'}).click()]); assert.equal(registration.status(),201,await registration.text());
  await page.getByText('Your account has been created successfully.',{exact:false}).waitFor();
  const user=await prisma.user.findUniqueOrThrow({where:{email}}); id=user.id; assert.equal(user.role,'STUDENT'); assert.equal(user.studentStatus,'PENDING_APPROVAL'); assert.equal(user.isActive,false);
  const injectedEmail=`role-${Date.now()}@example.test`;const injected=await student.request.post(base+'/api/auth/signup',{data:{name:'Role attempt',email:injectedEmail,password,role:'ADMIN',studentStatus:'ACTIVE',isActive:true}});assert.equal(injected.status(),201);const injectedUser=await prisma.user.findUniqueOrThrow({where:{email:injectedEmail}});injectedId=injectedUser.id;assert.equal(injectedUser.role,'STUDENT');assert.equal(injectedUser.studentStatus,'PENDING_APPROVAL');assert.equal(injectedUser.isActive,false);
  const duplicate=await student.request.post(base+'/api/auth/signup',{data:{name:'Duplicate',email,password,role:'ADMIN'}}); assert.equal(duplicate.status(),409);
  await page.goto(base+'/login');await page.waitForLoadState('networkidle');await page.locator('#login-email').fill(email);await page.locator('#login-password').fill(password);await Promise.all([page.waitForURL(/account-status/),page.getByRole('button',{name:'Continue'}).click()]);
  assert.equal((await student.request.get(base+'/api/education/classes')).status(),401); assert.equal((await student.request.patch(base+`/api/admin/students/${id}/status`,{data:{status:'ACTIVE'}})).status(),403);
  const admin=await browser.newContext();const a=await admin.newPage();await a.goto(base+'/login');await a.waitForLoadState('networkidle');await a.locator('#login-email').fill('admin1@example.test');await a.locator('#login-password').fill(password);await Promise.all([a.waitForURL(/admin/),a.getByRole('button',{name:'Continue'}).click()]);
  await a.goto(base+'/admin/students'); await a.getByPlaceholder('Search by name, email or student ID').fill(email); await a.getByText(email,{exact:false}).first().waitFor();
  const approve=await admin.request.patch(base+`/api/admin/students/${id}/status`,{data:{status:'ACTIVE'}});assert.equal(approve.status(),200,await approve.text()); const approved=await prisma.user.findUniqueOrThrow({where:{id}});assert.ok(approved.studentNumber && approved.approvedAt && approved.approvedById);
  const selfEnroll=await student.request.post(base+'/api/education/enrollments',{data:{courseId:'demo-course-0'}});assert.equal(selfEnroll.status(),403);
  const beforeEnroll=await student.request.get(base+'/api/education/classes/demo-upcoming-1'); assert.equal(beforeEnroll.status(),403);
  const profileUpdate=await student.request.patch(base+'/api/profile',{data:{fullName:'Local Approval Test',city:'Test city',preferredLanguage:'English',role:'ADMIN',studentStatus:'ACTIVE',studentNumber:'FAKE'}}); assert.equal(profileUpdate.status(),200,await profileUpdate.text());
  assert.equal((await prisma.user.findUniqueOrThrow({where:{id}})).role,'STUDENT'); assert.notEqual((await prisma.user.findUniqueOrThrow({where:{id}})).studentNumber,'FAKE');
  const enrollment=await admin.request.post(base+'/api/education/enrollments',{data:{courseId:'demo-course-0',studentId:id}});assert.equal(enrollment.status(),201,await enrollment.text());
  await page.goto(base+'/dashboard');await page.getByText('Learning workspace').first().waitFor();assert.equal((await student.request.get(base+'/api/education/classes')).status(),200);
  const suspended=await admin.request.patch(base+`/api/admin/students/${id}/status`,{data:{status:'SUSPENDED'}});assert.equal(suspended.status(),200);assert.equal((await student.request.get(base+'/api/education/classes')).status(),401);await page.goto(base+'/dashboard');await page.waitForURL(/account-status/);
  const rejected=await admin.request.patch(base+`/api/admin/students/${id}/status`,{data:{status:'REJECTED',reason:'Local test'}});assert.equal(rejected.status(),200);await page.goto(base+'/account-status');await page.getByText('Local test').waitFor();assert.equal(await prisma.studentStatusHistory.count({where:{studentId:id}}),3);console.log('signup, pending restriction, admin search/approval, enrollment, existing session suspension, audit: PASS');
  await admin.close();await student.close();
} finally {await browser.close();if(injectedId) await prisma.user.delete({where:{id:injectedId}});if(id){await prisma.studentStatusHistory.deleteMany({where:{studentId:id}});await prisma.enrollment.deleteMany({where:{studentId:id}});await prisma.user.delete({where:{id}});}await prisma.$disconnect();}
