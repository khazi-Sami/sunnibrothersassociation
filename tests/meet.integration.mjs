import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
config({path:'.env.local',quiet:true});
const db = new URL(process.env.DATABASE_URL || '');
assert.equal(db.hostname,'127.0.0.1'); assert.equal(db.pathname,'/sunnibrothers_demo');
assert.ok(process.env.DEMO_PASSWORD,'Set DEMO_PASSWORD for local integration testing');
const base=process.env.TEST_BASE_URL || 'http://localhost:3000';
const prisma=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
const created=[];
async function login(email){let r=await fetch(base+'/api/auth/csrf');const csrf=(await r.json()).csrfToken;let cookie=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');r=await fetch(base+'/api/auth/callback/credentials',{method:'POST',redirect:'manual',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken:csrf,email,password:process.env.DEMO_PASSWORD,json:'true'})});return cookie+'; '+r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')}
async function request(path,cookie,body,method='POST'){const r=await fetch(base+path,{method,redirect:'manual',headers:{cookie:cookie||'',origin:base,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json().catch(()=>null),location:r.headers.get('location')}}
try {
 const sessions=[];for(const name of ['admin1','teacher1','teacher2','student1','student2'])sessions.push(await login(name+'@example.test'));const [admin,teacher,other,s1,s2]=sessions;
 const students=await prisma.user.findMany({where:{email:{in:['student1@example.test','student2@example.test']}},orderBy:{email:'asc'}}); const ids=students.map(s=>s.id);
 const start=new Date(Date.now()+20*86400000);const make=(offset=0)=>({title:'Integration tuition',courseId:'demo-course-0',subject:'Algebra',sessionType:'INDIVIDUAL',assignedStudentIds:[ids[0]],classType:'GOOGLE_MEET',googleMeetUrl:'https://meet.google.com/abc-defg-hij',durationMinutes:45,scheduledAt:new Date(start.getTime()+offset*3600000).toISOString()});
 async function create(body,cookie=teacher){const r=await request('/api/education/classes',cookie,body);if(r.status===201)created.push(r.data.class.id);return r}
 assert.equal((await create({...make(),googleMeetUrl:'https://evil.test/a'})).status,400);
 assert.equal((await create(make(),s1)).status,403);
 assert.equal((await create(make(),other)).status,403);
 assert.equal((await create({...make(),assignedStudentIds:ids})).status,409);
 assert.equal((await create({...make(),sessionType:'GROUP'})).status,409);
 assert.equal((await request('/api/education/eligible-students?courseId=demo-course-0',other,undefined,'GET')).status,404);
 assert.equal((await create({...make(),assignedStudentIds:['invalid']})).status,409);
 const oldLive=await prisma.class.create({data:{title:'Abandoned live fixture',courseId:'demo-course-0',teacherId:(await prisma.user.findUniqueOrThrow({where:{email:'teacher1@example.test'}})).id,scheduledAt:new Date(Date.now()-86400000),durationMinutes:45,status:'LIVE',classType:'GOOGLE_MEET',googleMeetUrl:'https://meet.google.com/abc-defg-hij'}});created.push(oldLive.id);
 const oldScheduled=await prisma.class.create({data:{title:'Abandoned scheduled fixture',courseId:'demo-course-0',teacherId:oldLive.teacherId,scheduledAt:new Date(Date.now()-2*86400000),durationMinutes:45,status:'SCHEDULED',classType:'GOOGLE_MEET',googleMeetUrl:'https://meet.google.com/abc-defg-hij'}});created.push(oldScheduled.id);
 assert.equal((await request(`/api/education/classes/${oldLive.id}`,teacher,undefined,'GET')).data.class.status,'LIVE');
 assert.equal((await request(`/api/education/classes/${oldScheduled.id}`,admin,undefined,'GET')).data.class.status,'SCHEDULED');
 const future=await create(make(30));assert.equal(future.status,201,'old sessions must not block future schedules');
 assert.equal((await request(`/api/education/classes/${oldLive.id}/end`,admin,{})).status,200);
 assert.equal((await request(`/api/education/classes/${oldScheduled.id}/cancel`,teacher,{})).status,200);
 console.log('old classroom status, finite conflict window, and admin/teacher recovery: PASS');
 const concurrent=await Promise.all([create(make()),create(make())]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);console.log('concurrent teacher/student scheduling conflict: PASS');
 const id=concurrent.find(r=>r.status===201).data.class.id;
 assert.equal((await create(make(0.75))).status,201,'Adjacent sessions must be allowed');
 assert.equal((await create({...make(),courseId:'demo-course-1'},other)).status,409);
 const group=await create({...make(2),sessionType:'GROUP',assignedStudentIds:ids});assert.equal(group.status,201,JSON.stringify(group));
 assert.equal((await request(`/api/education/classes/${group.data.class.id}`,teacher,make(),'PATCH')).status,409);
 assert.equal((await request(`/api/education/classes/${id}`,s2,undefined,'GET')).status,403);
 const list=await request('/api/education/classes',s2,undefined,'GET');assert.equal(list.data.classes.some(c=>c.id===id),false);
 const calendar=await request('/api/calendar',s2,undefined,'GET');assert.equal(calendar.data.events.some(c=>c.classId===id),false);
 assert.equal((await request(`/api/education/classes/${id}`,s1,undefined,'GET')).data.class.googleMeetUrl,null);
 const early=await request(`/api/education/classes/${id}/join`,s1,{});assert.equal(early.status,409);
 assert.equal((await request(`/api/education/classes/${id}/start`,teacher,{})).status,200);
 assert.equal((await request(`/api/education/classes/${id}/join`,s2,{})).status,403);
 let joined=await request(`/api/education/classes/${id}/join`,s1,{});assert.equal(joined.status,303);assert.equal(joined.location,'https://meet.google.com/abc-defg-hij');
 let evidence=await prisma.classAttendance.findUnique({where:{classId_studentId:{classId:id,studentId:ids[0]}}});assert.ok(evidence.joinClickedAt);const first=evidence.joinClickedAt.getTime();
 assert.equal((await request(`/api/education/classes/${id}/attendance`,teacher,{updates:[{studentId:ids[0],status:'LATE'}]},'PATCH')).status,200);
 await request(`/api/education/classes/${id}/join`,s1,{});evidence=await prisma.classAttendance.findUnique({where:{classId_studentId:{classId:id,studentId:ids[0]}}});assert.equal(evidence.joinClickedAt.getTime(),first);assert.equal(evidence.status,'LATE');
 assert.equal((await request(`/api/education/classes/${id}/attendance`,teacher,{updates:[{studentId:ids[1],status:'PRESENT'}]},'PATCH')).status,400);
 assert.equal((await request(`/api/education/classes/${id}/end`,teacher,{})).status,200);
 assert.equal((await request(`/api/education/classes/${id}/join`,s1,{})).status,409);
 const recording=await request('/api/education/recordings',teacher,{classId:id,title:'Restricted replay',videoUrl:'https://youtube.com/watch?v=vDqOoI-4Z6M'});assert.equal(recording.status,201);
 assert.equal((await request(`/api/education/recordings/${recording.data.recording.id}/progress`,s2,{completed:true})).status,404);
 const recordings=await request('/api/education/recordings',s2,undefined,'GET');assert.equal(recordings.data.recordings.some(r=>r.id===recording.data.recording.id),false);
 const unauthorizedPage=await fetch(base+`/education/live/${id}`,{headers:{cookie:s2}});assert.match(await unauthorizedPage.text(),/Access denied/i);
 assert.equal((await request(`/api/education/classes/${group.data.class.id}`,teacher,{...make(4),sessionType:'GROUP',assignedStudentIds:ids},'PATCH')).status,200);
 const keep=make(4);delete keep.sessionType;delete keep.assignedStudentIds;const kept=await request(`/api/education/classes/${group.data.class.id}`,teacher,keep,'PATCH');assert.equal(kept.status,200);assert.equal(kept.data.class.sessionType,'GROUP');assert.equal(kept.data.class.assignedStudentIds.length,2);
 assert.equal((await request(`/api/education/classes/${group.data.class.id}/start`,teacher,{})).status,200);
 assert.equal((await request(`/api/education/classes/${group.data.class.id}/join`,s2,{})).status,303);
 assert.equal((await request(`/api/education/classes/${group.data.class.id}/end`,teacher,{})).status,200);
 const left=await create(make(6)),right=await create(make(7));
 assert.equal(left.status,201);assert.equal(right.status,201);
 const moves=await Promise.all([left,right].map(c=>request(`/api/education/classes/${c.data.class.id}`,teacher,make(8),'PATCH')));assert.deepEqual(moves.map(m=>m.status).sort(),[200,409]);
 const adminClass=await create({...make(10),sessionType:'GROUP',assignedStudentIds:ids},admin);assert.equal(adminClass.status,201);assert.equal((await request(`/api/education/classes/${adminClass.data.class.id}`,admin,{...make(10),subject:'Geometry',sessionType:'GROUP',assignedStudentIds:ids},'PATCH')).status,200);
 assert.equal((await create({...make(12),sessionType:'DOUBT_CLEARING'})).status,201);
 console.log('group reschedule/join, doubt-clearing, admin assignments and concurrent rescheduling: PASS');
 console.log('assignments, early-link protection, joins, idempotent evidence, manual attendance, rescheduling conflicts, completion: PASS');
 // Deactivation uses a fresh temporary account so demo account state is preserved.
 const email=`meet-test-${Date.now()}@example.test`;
 const learner=await request('/api/admin/students',admin,{name:'Inactive test',email,password:process.env.DEMO_PASSWORD});assert.equal(learner.status,201);const uid=learner.data.student.id;
 try {const cookie=await login(email);assert.equal((await request(`/api/admin/students/${uid}/status`,admin,{isActive:false},'PATCH')).status,200);assert.equal((await request(`/api/education/classes/${id}/join`,cookie,{})).status,401);} finally {await prisma.user.delete({where:{id:uid}})}
 const pending=await request('/api/admin/teachers',admin,{name:'Pending test',email:`meet-pending-${Date.now()}@example.test`,password:process.env.DEMO_PASSWORD,status:'PENDING'});assert.equal(pending.status,201);try{const pc=await login(pending.data.teacher.email);assert.equal((await request('/api/education/classes',pc,undefined,'GET')).status,403);assert.equal((await create(make(14),pc)).status,403);}finally{await prisma.user.delete({where:{id:pending.data.teacher.id}})}
 console.log('inactive student and pending teacher: PASS');
} finally {await prisma.class.deleteMany({where:{id:{in:created}}});await prisma.$disconnect()}
