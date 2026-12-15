import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { centreAction, reportSnapshot } from "../lib/centre/actions";
import { ensureDailyDraft, previousIndiaDay } from "../lib/centre/automation";
import { centreSummary } from "../lib/centre/data";
import { indiaDay } from "../lib/centre/dates";
import { workbookBlob, reportPdf, whatsappText, type Snapshot } from "../lib/centre/export";
import { unzipSync, strFromU8 } from "fflate";

const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname)&&url.pathname.endsWith("_demo");
const preview=process.env.CENTRE_TEST_PREVIEW==="1"&&["ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech","ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech"].includes(url.hostname)&&url.pathname==="/neondb";
if(process.env.VERCEL_ENV==="production"||(!local&&!preview))throw new Error("Centre tests require an explicitly verified isolated database");
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.toString(),max:8}),log:[{emit:"event",level:"query"}]});
let queries=0;db.$on("query",()=>queries++);
const run="centre-test-"+randomUUID(),adminId=run+"-admin",teacherId=run+"-teacher",studentIds=Array.from({length:100},(_,i)=>run+"-s"+i);
const today=indiaDay(),yearStart=today.slice(0,4)+"-01-01",yearEnd=today.slice(0,4)+"-12-31";
const actor={id:adminId,role:"ADMIN"},teacher={id:teacherId,role:"TEACHER",teacherProfile:{status:"ACTIVE"}};
const action=(a:unknown,who=actor)=>db.$transaction(tx=>centreAction(tx,who,a),{timeout:60000,maxWait:30000});
let yearId="";const gradeIds:string[]=[];
async function cleanup(){
  const years=await db.centreAcademicYear.findMany({where:{name:run},select:{id:true}});
  const ids=years.map(y=>y.id);
  const grades=await db.centreGrade.findMany({where:{name:{startsWith:run}},select:{id:true}});
  const gids=grades.map(g=>g.id);
  await db.$transaction(async tx=>{
    await tx.centreReportVersion.deleteMany({where:{report:{yearId:{in:ids}}}});
    await tx.centreReport.deleteMany({where:{yearId:{in:ids}}});
    await tx.financeTransaction.deleteMany({where:{createdById:adminId}});
    await tx.centreAudit.deleteMany({where:{actorId:{in:[adminId,teacherId]}}});
    await tx.centrePaymentReversal.deleteMany({where:{payment:{assignment:{enrollment:{yearId:{in:ids}}}}}});
    await tx.centrePayment.deleteMany({where:{assignment:{enrollment:{yearId:{in:ids}}}}});
    await tx.centreConcession.deleteMany({where:{assignment:{enrollment:{yearId:{in:ids}}}}});
    await tx.centreFeeAssignment.deleteMany({where:{enrollment:{yearId:{in:ids}}}});
    await tx.centreInstallment.deleteMany({where:{plan:{yearId:{in:ids}}}});
    await tx.centreFeePlan.deleteMany({where:{yearId:{in:ids}}});
    await tx.centreStudentAttendance.deleteMany({where:{enrollment:{yearId:{in:ids}}}});
    await tx.centreStaffAttendance.deleteMany({where:{staffId:{in:[adminId,teacherId]}}});
    await tx.centreStaffAssignment.deleteMany({where:{yearId:{in:ids}}});
    await tx.centreEnrollment.deleteMany({where:{yearId:{in:ids}}});
    await tx.centreAcademicYear.deleteMany({where:{id:{in:ids}}});
    await tx.centreGrade.deleteMany({where:{id:{in:gids}}});
    await tx.teacherProfile.deleteMany({where:{userId:teacherId}});
    await tx.user.deleteMany({where:{id:{in:[adminId,teacherId,...studentIds]}}});
  },{timeout:60000,maxWait:30000});
}
async function main(){
  await db.user.createMany({data:[{id:adminId,email:run+"-admin@example.test",name:"Test Admin",role:"ADMIN",password:"unused-test-only"},
    {id:teacherId,email:run+"-teacher@example.test",name:"Test Teacher",role:"TEACHER",password:"unused-test-only"},
    ...studentIds.map((id,i)=>({id,email:run+"-"+i+"@example.test",name:"Fictional Student "+String(i+1).padStart(3,"0"),role:"STUDENT" as const,password:"unused-test-only"}))]});
  await db.teacherProfile.create({data:{userId:teacherId,fullName:"Test Teacher",status:"ACTIVE"}});
  const year=await db.centreAcademicYear.create({data:{name:run,startsOn:new Date(yearStart),endsOn:new Date(yearEnd)}});yearId=year.id;
  for(let i=0;i<4;i++){const g=await db.centreGrade.create({data:{name:run+" "+["8th","9th","10th","Extra"][i],sortOrder:i}});gradeIds.push(g.id)}
  const counts=[15,16,18];let index=0;const enrollIds:string[]=[];
  for(let g=0;g<3;g++){
    const rows=studentIds.slice(index,index+counts[g]).map((studentId,i)=>({id:run+"-e"+(index+i),studentId,yearId,gradeId:gradeIds[g],startsOn:new Date(yearStart),isAdmission:true}));
    await db.centreEnrollment.createMany({data:rows});enrollIds.push(...rows.map(r=>r.id));index+=counts[g];
  }
  await action({action:"assignTeacher",yearId,gradeId:gradeIds[0],teacherId});
  await assert.rejects(action({action:"studentAttendance",yearId,gradeId:gradeIds[1],day:today,rows:[{enrollmentId:enrollIds[15],status:"PRESENT"}]},teacher),/assigned/);
  await assert.rejects(action({action:"createGrade",name:"Forbidden",sortOrder:1},teacher),/Administrator/);
  let at=0;
  for(let g=0;g<3;g++){
    await action({action:"studentAttendance",yearId,gradeId:gradeIds[g],day:today,rows:enrollIds.slice(at,at+counts[g]).map((enrollmentId,i)=>({enrollmentId,status:at+i<25?"PRESENT":"ABSENT"}))});at+=counts[g];
  }
  const plan=await action({action:"createPlan",yearId,gradeId:gradeIds[0],name:run+" plan",installments:[{label:"First",dueOn:yearStart,amount:1000},{label:"Second",dueOn:yearStart,amount:1000}]}) as {id:string};
  // Each grade gets a plan so the 49-student fixture covers both installments.
  await action({action:"assignFees",planId:plan.id,enrollmentIds:enrollIds.slice(0,15)});
  for(let g=1,offset=15;g<3;offset+=counts[g],g++){
    const p=await action({action:"createPlan",yearId,gradeId:gradeIds[g],name:run+" plan "+g,installments:[{label:"First",dueOn:yearStart,amount:1000},{label:"Second",dueOn:yearStart,amount:1000}]}) as {id:string};
    await action({action:"assignFees",planId:p.id,enrollmentIds:enrollIds.slice(offset,offset+counts[g])});
  }
  const assignments=await db.centreFeeAssignment.findMany({where:{enrollment:{yearId}},include:{installment:true},orderBy:{enrollmentId:"asc"}});
  const first=assignments.filter(a=>a.installment.label==="First"),second=assignments.filter(a=>a.installment.label==="Second");
  assert.equal(first.length,49);assert.equal(second.length,49);
  const pay=(assignmentId:string,amount:number,requestKey=randomUUID())=>action({action:"payment",assignmentId,amount,requestKey,mode:"CASH",account:"CASH",paidOn:today});
  for(let i=0;i<first.length;i+=6)await Promise.all(first.slice(i,i+6).map(a=>pay(a.id,1000)));
  for(let i=0;i<21;i+=6)await Promise.all(second.slice(i,Math.min(i+6,21)).map((a,j)=>pay(a.id,i+j<19?1000:400)));
  const summary=await centreSummary(db,yearId,today);
  assert.equal(summary.totals.total,49);assert.equal(summary.totals.PRESENT,25);assert.equal(summary.totals.ABSENT,24);assert.equal(summary.totals.UNMARKED,0);
  const combine=(label:string)=>summary.fees.filter(f=>f.label===label).reduce((a,f)=>({paid:a.paid+f.paid,partial:a.partial+f.partial,pending:a.pending+f.pending}),{paid:0,partial:0,pending:0});
  assert.deepEqual(combine("First"),{paid:49,partial:0,pending:0});
  assert.deepEqual(combine("Second"),{paid:19,partial:2,pending:28});
  assert.equal(summary.receipts.daily,68800);
  const snapshot=await reportSnapshot(db,yearId,today,"Fictional test") as unknown as Snapshot;
  assert.equal(snapshot.students.length,49);assert.equal(snapshot.receipts.length,70);
  assert.ok(!whatsappText(snapshot).includes("Fictional Student"));
  const xlsx=await workbookBlob(snapshot),files=unzipSync(new Uint8Array(await xlsx.arrayBuffer()));
  assert.equal(Object.keys(files).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k)).length,8);
  assert.match(strFromU8(files["xl/workbook.xml"]),/Student Attendance/);
  assert.equal(Buffer.from(await (await reportPdf(snapshot)).arrayBuffer()).subarray(0,4).toString(),"%PDF");
  assert.equal(previousIndiaDay("2026-01-01"),"2025-12-31");
  const auto=await db.$transaction(tx=>ensureDailyDraft(tx,yearId,today,actor),{timeout:60000});
  const again=await db.$transaction(tx=>ensureDailyDraft(tx,yearId,today,actor),{timeout:60000});
  assert.equal(auto.created,true);assert.equal(again.created,false);assert.equal(auto.id,again.id);
  const report=auto;
  await action({action:"publishReport",reportId:report.id});
  await action({action:"reopenReport",reportId:report.id,reason:"Test correction"});
  await action({action:"publishReport",reportId:report.id});
  assert.equal(await db.centreReportVersion.count({where:{reportId:report.id,publishedAt:{not:null}}}),2);
  const key=randomUUID(),dup=await Promise.all([pay(second[21].id,100,key),pay(second[21].id,100,key)]) as {id:string}[];
  assert.equal(dup[0].id,dup[1].id);
  await action({action:"reversePayment",paymentId:dup[0].id,reversedOn:today,reason:"Test reversal"});
  await assert.rejects(action({action:"reversePayment",paymentId:dup[0].id,reversedOn:today,reason:"Duplicate"}),/already reversed/);
  await action({action:"concession",assignmentId:second[21].id,concession:100,effectiveOn:today,reason:"Test scholarship"});
  await action({action:"staffAttendance",day:today,rows:[{staffId:teacherId,status:"LATE",remarks:"Test"}]});
  await action({action:"studentAttendance",yearId,gradeId:gradeIds[0],day:today,rows:[{enrollmentId:enrollIds[0],status:"PRESENT"}]},teacher);
  const prior=new Date(today+"T00:00:00Z");prior.setUTCDate(prior.getUTCDate()-1);
  const priorDay=prior.toISOString().slice(0,10);
  if(priorDay>=yearStart){
    await action({action:"closeEnrollment",enrollmentId:enrollIds[0],endsOn:today,reason:"Historical transfer test"});
    assert.equal((await centreSummary(db,yearId,priorDay)).totals.total,49);
    const past=await reportSnapshot(db,yearId,priorDay,"Historical test");
    assert.equal(past.students.length,49);
    assert.ok(past.fees.every(f=>f.concession===0));
    assert.equal((await centreSummary(db,yearId,today)).totals.total,48);
    // Restore only this test enrollment to keep the scale assertion independent.
    await db.centreEnrollment.update({where:{id:enrollIds[0]},data:{endsOn:null}});
  }
  await db.centreEnrollment.createMany({data:studentIds.slice(49).map((studentId)=>({studentId,yearId,gradeId:gradeIds[3],startsOn:new Date(yearStart),isAdmission:true}))});
  const hundred=await centreSummary(db,yearId,today);assert.equal(hundred.totals.total,100);assert.equal(hundred.totals.UNMARKED,51);
  const times:number[]=[],countsQ:number[]=[];
  for(let i=0;i<15;i++){const n=queries,t=performance.now();await centreSummary(db,yearId,today);times.push(Math.round(performance.now()-t));countsQ.push(queries-n)}
  const sorted=[...times].sort((a,b)=>a-b);
  console.log(JSON.stringify({centre:"PASS",scenario:{students:49,present:25,absent:24,firstPaid:49,secondPaid:19,secondPartial:2,secondPending:28},scale:{students:100,unmarked:51},permissions:"PASS",idempotency:"PASS",reversal:"PASS",versioning:"PASS",xlsxSheets:8,pdf:"PASS",summaryMs:times,p50Ms:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],queriesPerSummary:countsQ}));
}
main().catch(e=>{console.error("Centre integration failed:",e instanceof Error?e.message:"unknown");process.exitCode=1}).finally(async()=>{try{await cleanup()}catch(e){console.error("Test cleanup failed:",e instanceof Error?e.message:"unknown");process.exitCode=1}await db.$disconnect()});
