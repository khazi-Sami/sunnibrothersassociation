import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { request, chromium } from 'playwright';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const url = new URL(process.env.DATABASE_URL || '');
assert.equal(process.env.PREVIEW_NEON_PROJECT_ID, 'nameless-bird-93133149');
assert.equal(url.hostname, 'ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech');
assert.equal(url.pathname, '/neondb');
let queries = 0;
const db = new PrismaClient({adapter:new PrismaPg({connectionString:url.toString()}),log:[{emit:'event',level:'query'}]});
db.$on('query', () => queries++);
const file = process.env.PERF_FIXTURE_FILE || '/tmp/sba-perf-fixture.json';
const mode = process.argv[2];
function readFixture() { return JSON.parse(readFileSync(file, 'utf8')); }
function stats(values) {
  const s = [...values].sort((a,b)=>a-b);
  return {n:s.length,medianMs:s[Math.floor((s.length-1)*0.5)],p95Ms:s[Math.ceil(s.length*0.95)-1],minMs:s[0],maxMs:s.at(-1)};
}
async function cleanup(f) {
  assert.match(f.run,/^[0-9a-f-]{36}$/);
  assert.ok(f.studentIds.every(id=>id.startsWith('perf-'+f.run+'-student-')));
  assert.ok(f.courseIds.every(id=>id.startsWith('perf-'+f.run+'-course-')));
  await db.$transaction([
    db.class.deleteMany({where:{courseId:{in:f.courseIds}}}),
    db.studentNotification.deleteMany({where:{studentId:{in:f.studentIds}}}),
    db.enrollmentHistory.deleteMany({where:{studentId:{in:f.studentIds}}}),
    db.studentStatusHistory.deleteMany({where:{studentId:{in:f.studentIds}}}),
    db.enrollment.deleteMany({where:{courseId:{in:f.courseIds}}}),
    db.course.deleteMany({where:{id:{in:f.courseIds}}}),
    db.user.deleteMany({where:{id:{in:f.studentIds}}}),
  ], {timeout:30000});
}
try {
  if (mode === 'create') {
    const run=randomUUID(), studentIds=Array.from({length:100},(_,i)=>'perf-'+run+'-student-'+i);
    const courseIds=Array.from({length:4},(_,i)=>'perf-'+run+'-course-'+i);
    const password=randomBytes(24).toString('base64url');
    const teachers=await db.user.findMany({where:{email:{in:['teacher1@example.test','teacher2@example.test']},role:'TEACHER'},orderBy:{email:'asc'},select:{id:true}});
    assert.equal(teachers.length,2);
    const f={run,studentIds,courseIds,password};
    writeFileSync(file,JSON.stringify(f),{mode:0o600,flag:'wx'});
    const hash=await bcrypt.hash(password,10);
    await db.$transaction([
      db.user.createMany({data:studentIds.map((id,i)=>({id,email:'perf-'+run+'-'+i+'@example.test',name:'Performance student '+i,password:hash,role:'STUDENT',isActive:true,studentStatus:'ACTIVE'}))}),
      db.course.createMany({data:courseIds.map((id,i)=>({id,title:'Performance course '+i,teacherId:teachers[i%2].id}))}),
      db.enrollment.createMany({data:courseIds.flatMap(courseId=>studentIds.map(studentId=>({courseId,studentId})))}),
      db.class.createMany({data:Array.from({length:320},(_,i)=>({id:'perf-'+run+'-class-'+i,courseId:courseIds[i%4],teacherId:teachers[i%2].id,title:'Performance history '+i,scheduledAt:new Date(Date.now()-(i+2)*86400000),durationMinutes:45,status:i<80?'SCHEDULED':'ENDED',classType:'GOOGLE_MEET',googleMeetUrl:'https://meet.google.com/abc-defg-hij'}))}),
    ],{timeout:60000});
    console.log(JSON.stringify({fixture:'created',students:100,teachers:2,courses:4,classes:320}));
  } else if (mode === 'cleanup') {
    await cleanup(readFixture()); unlinkSync(file); console.log('Temporary fixture removed');
  } else if (mode === 'plans') {
    const f=readFixture();
    const before=queries, t=performance.now();
    await db.class.findMany({where:{status:{in:['SCHEDULED','LIVE']},scheduledAt:{lt:new Date()}},include:{course:{select:{enrollments:{select:{studentId:true}}}}}});
    console.log(JSON.stringify({operation:'baselineConflictRead',ms:Math.round(performance.now()-t),sqlQueries:queries-before}));
    const plan=await db.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM "Class" WHERE status IN ('SCHEDULED','LIVE') AND "scheduledAt" < now() AND "scheduledAt" + "durationMinutes" * interval '1 minute' > now() AND "courseId" = ${f.courseIds[0]} LIMIT 1`;
    const p=plan[0]['QUERY PLAN'][0]; console.log(JSON.stringify({operation:'conflictPlan',planningMs:p['Planning Time'],executionMs:p['Execution Time'],node:p.Plan['Node Type'],rows:p.Plan['Actual Rows']}));
    const start=queries;
    await db.$transaction(async tx=>{
      await tx.course.findUnique({where:{id:f.courseIds[0]},select:{teacherId:true,teacher:{select:{role:true,isActive:true,teacherProfile:{select:{status:true}}}},enrollments:{where:{student:{isActive:true,role:'STUDENT'}},select:{studentId:true}}}});
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(key, 89340122)) FROM (SELECT unnest(ARRAY[${'student:'+f.studentIds[0]}, ${'teacher:benchmark'}]::text[]) AS key ORDER BY key) ordered`;
      await tx.class.findUnique({where:{id:'nonexistent'}});
      await tx.$queryRaw`SELECT id FROM "Class" WHERE status IN ('SCHEDULED','LIVE') AND "scheduledAt" < now() AND "scheduledAt" + "durationMinutes" * interval '1 minute' > now() LIMIT 1`;
    });
    console.log(JSON.stringify({operation:'optimizedReadAndLockIncludingTransaction',sqlQueries:queries-start}));
  } else if (mode === 'http' || mode === 'baseline-start' || mode === 'baseline-read') {
    const f=readFixture(), base=process.env.PREVIEW_URL, share=readFileSync(process.env.PREVIEW_SHARE_URL_FILE,'utf8').trim();
    assert.equal(new URL(base).hostname,new URL(share).hostname);
    const accounts=JSON.parse(readFileSync(process.env.PREVIEW_ACCESS_FILE,'utf8')).credentials;
    const teacher=accounts.find(a=>a.email==='teacher1@example.test');
    const contexts=[];
    async function login(email,password) {
      const ctx=await request.newContext({baseURL:base,timeout:60000}); contexts.push(ctx);
      await ctx.get(share);
      const csrf=await (await ctx.get('/api/auth/csrf')).json();
      const res=await ctx.post('/api/auth/callback/credentials',{form:{csrfToken:csrf.csrfToken,email,password,json:'true'},maxRedirects:0});
      assert.ok(res.status()<400);
      const session=await (await ctx.get('/api/auth/session')).json();
      assert.equal(session.user?.email,email);
      return ctx;
    }
    const elapsed=async fn=>{const t=performance.now();const result=await fn();return [Math.round(performance.now()-t),result]};
    try {
      // Recover only live classrooms created by an interrupted benchmark run.
      await db.class.updateMany({where:{courseId:{in:f.courseIds},status:'LIVE'},data:{status:'ENDED'}});
      const tctx=await login(teacher.email,teacher.password);
      const sctx=await login('perf-'+f.run+'-0@example.test',f.password);
      if (mode !== 'baseline-start') for(const [role,ctx] of [['teacher',tctx],['student',sctx]]) {
        for(const path of ['/dashboard','/api/education/classes?limit=50&compact=1','/api/education/courses']) {
          const samples=[];
          for(let i=0;i<4;i++){const [ms,r]=await elapsed(()=>ctx.get(path,{timeout:25000}));assert.equal(r.status(),200);await r.body();samples.push(ms)}
          console.log(JSON.stringify({role,path,firstMs:samples[0],warm:stats(samples.slice(1))}));
        }
      }
      if (mode !== 'http' && mode !== 'baseline-start') { /* read-only baseline */ }
      else {
      const body=(key,courseId=f.courseIds[0])=>({title:'Performance live '+f.run,courseId,classType:'GOOGLE_MEET',googleMeetUrl:'https://meet.google.com/abc-defg-hij',durationMinutes:45,startNow:true,requestKey:key});
      const post=(ctx,path,data)=>ctx.post(path,{headers:{origin:base},data,maxRedirects:0});
      const samples=[];
      for(let i=0;i<(mode === 'baseline-start' ? 3 : 5);i++){
        const [ms,r]=await elapsed(()=>post(tctx,'/api/education/classes',body(randomUUID())));
        assert.equal(r.status(),201,await r.text());const c=(await r.json()).class;samples.push(ms);
        console.log(JSON.stringify({operation:'createAndStartSample',sample:i+1,ms}));
        const [joinMs,j]=await elapsed(()=>post(sctx,'/api/education/classes/'+c.id+'/join',{}));
        assert.equal(j.status(),303,await j.text());
        const notification=await db.studentNotification.count({where:{studentId:{in:f.studentIds},title:'Class is live',message:c.title+' is live. Open your classroom.'}});
        assert.ok(notification>=100);
        console.log(JSON.stringify({operation:'studentJoin',ms:joinMs,notificationsObserved:notification}));
        assert.equal((await post(tctx,'/api/education/classes/'+c.id+'/end',{})).status(),200);
      }
      console.log(JSON.stringify({operation:'createAndStart',warm:stats(samples)}));
      if (mode !== 'baseline-start') {
      const key=randomUUID(), pair=await Promise.all([post(tctx,'/api/education/classes',body(key)),post(tctx,'/api/education/classes',body(key))]);
      assert.deepEqual(pair.map(r=>r.status()),[201,201]);
      const [a,b]=await Promise.all(pair.map(r=>r.json()));assert.equal(a.class.id,b.class.id);
      assert.equal((await post(tctx,'/api/education/classes/'+a.class.id+'/end',{})).status(),200);
      const scheduled={...body(randomUUID()),startNow:false,scheduledAt:new Date(Date.now()+7*86400000).toISOString()};
      const concurrent=await Promise.all([post(tctx,'/api/education/classes',scheduled),post(tctx,'/api/education/classes',scheduled)]);
      assert.deepEqual(concurrent.map(r=>r.status()).sort(),[201,409]);
      console.log(JSON.stringify({operation:'concurrentScheduling',deduplication:'PASS',conflict:'PASS'}));
      const browser=await chromium.launch();
      try {
        const context=await browser.newContext();
        const page=await context.newPage();
        await page.goto(share);await page.goto(base+'/login');
        await page.locator('#login-email').fill(teacher.email);await page.locator('#login-password').fill(teacher.password);
        await Promise.all([page.waitForURL(/dashboard/),page.locator('button[type=submit]').click()]);
        const cold=await elapsed(()=>page.goto(base+'/dashboard'));
        await page.getByRole('link',{name:'Go to classes'}).waitFor();
        const [firstNav]=await elapsed(async()=>{await page.getByRole('link',{name:'Go to classes'}).click();await page.getByRole('button',{name:'Start Live Class',exact:true}).waitFor()});
        await page.goBack();
        await page.getByRole('link',{name:'Go to classes'}).waitFor();
        const [nav]=await elapsed(async()=>{await page.getByRole('link',{name:'Go to classes'}).click();await page.getByRole('button',{name:'Start Live Class',exact:true}).waitFor()});
        await page.evaluate(()=>{window.__feedbackMs=null;document.addEventListener('click',()=>{const t=performance.now();requestAnimationFrame(()=>{window.__feedbackMs=performance.now()-t})},{once:true,capture:true})});
        await page.getByRole('button',{name:'Start Live Class',exact:true}).click();
        await page.getByRole('dialog').waitFor();
        const feedback=await page.evaluate(()=>window.__feedbackMs);
        console.log(JSON.stringify({operation:'browserNavigation',dashboardDocumentMs:cold[0],firstToEducationMs:firstNav,repeatToEducationMs:nav,buttonFrameMs:Math.round(feedback)}));
        await context.close();
      } finally {await browser.close()}
      }
      }
    } finally {for(const c of contexts) await c.dispose()}
  } else throw Error('Use create, plans, http or cleanup');
} catch (error) {
  console.error('Benchmark failed:', error.name, String(error.message).split('\n')[0].replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));
  process.exitCode=1;
} finally {await db.$disconnect()}
