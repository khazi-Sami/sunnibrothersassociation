import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { rowsFor } from "../app/api/admin/exports/route";
import { centreSummary } from "../lib/centre/data";

const connectionString=process.env.DATABASE_URL||"";
const target=new URL(connectionString||"postgresql://invalid");
const localIsolated=["localhost","127.0.0.1","[::1]"].includes(target.hostname)&&target.pathname.endsWith("_demo");
const previewIsolated=process.env.CENTRE_TEST_PREVIEW==="1"&&["ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech","ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech"].includes(target.hostname)&&target.pathname==="/neondb";
if(process.env.VERCEL_ENV==="production"||(!localIsolated&&!previewIsolated))throw new Error("Admin export integration requires an explicitly isolated test database.");
const db=new PrismaClient({adapter:new PrismaPg({connectionString,max:4})});

test("exported fee balances match the centre register after concession and reversal",async()=>{
  const prefix=`export-test-${randomUUID()}`,adminId=`${prefix}-admin`,studentId=`${prefix}-student`,absentStudentId=`${prefix}-absent-student`,unmarkedStudentId=`${prefix}-unmarked-student`,yearName=prefix;
  let yearId="",gradeId="",courseId="",installmentId="",assignmentId="",courseEnrollmentId="",enrollmentId="",absentEnrollmentId="",unmarkedEnrollmentId="";
  try{
    await db.user.createMany({data:[{id:adminId,email:`${adminId}@example.test`,name:"Fictional export admin",role:"ADMIN",password:"test-only"},{id:studentId,email:`${studentId}@example.test`,name:"Fictional export student",role:"STUDENT",studentNumber:`SBA-${randomUUID().slice(0,8)}`,password:"test-only"},{id:absentStudentId,email:`${absentStudentId}@example.test`,name:"Fictional absent student",role:"STUDENT",studentNumber:`SBA-${randomUUID().slice(0,8)}`,password:"test-only"},{id:unmarkedStudentId,email:`${unmarkedStudentId}@example.test`,name:"Fictional unmarked student",role:"STUDENT",studentNumber:`SBA-${randomUUID().slice(0,8)}`,password:"test-only"}]});
    const year=await db.centreAcademicYear.create({data:{name:yearName,startsOn:new Date("2026-01-01T00:00:00Z"),endsOn:new Date("2026-12-31T00:00:00Z")}});yearId=year.id;
    const grade=await db.centreGrade.create({data:{name:prefix,sortOrder:0}});gradeId=grade.id;
    const enrollment=await db.centreEnrollment.create({data:{studentId,yearId,gradeId,startsOn:new Date("2026-01-01T00:00:00Z")}});enrollmentId=enrollment.id;
    const absentEnrollment=await db.centreEnrollment.create({data:{studentId:absentStudentId,yearId,gradeId,startsOn:new Date("2026-01-01T00:00:00Z")}});absentEnrollmentId=absentEnrollment.id;
    const unmarkedEnrollment=await db.centreEnrollment.create({data:{studentId:unmarkedStudentId,yearId,gradeId,startsOn:new Date("2026-01-01T00:00:00Z")}});unmarkedEnrollmentId=unmarkedEnrollment.id;
    await db.centreStudentAttendance.create({data:{enrollmentId:enrollment.id,day:new Date("2026-01-06T00:00:00Z"),status:"PRESENT",markedById:adminId}});
    await db.centreStudentAttendance.create({data:{enrollmentId:absentEnrollment.id,day:new Date("2026-01-06T00:00:00Z"),status:"ABSENT",markedById:adminId}});
    const attendance=await rowsFor(db,"physicalAttendance",{yearId,gradeId,from:"2026-01-06",to:"2026-01-06"});
    assert.equal(attendance.length,3);assert.deepEqual(attendance.map(row=>row.status).sort(),["ABSENT","PRESENT","UNMARKED"]);
    const unmarked=await rowsFor(db,"physicalAttendance",{yearId,gradeId,from:"2026-01-06",to:"2026-01-06",status:"UNMARKED"});
    assert.equal(unmarked.length,1);assert.equal(unmarked[0].studentId,unmarkedStudentId);assert.equal(unmarked[0].attendanceId,"");
    const course=await db.course.create({data:{title:prefix,teacherId:adminId}});courseId=course.id;
    const courseEnrollment=await db.enrollment.create({data:{studentId,courseId}});courseEnrollmentId=courseEnrollment.id;
    const plan=await db.centreFeePlan.create({data:{yearId,gradeId,name:prefix}});
    const installment=await db.centreInstallment.create({data:{planId:plan.id,label:"Test installment",dueOn:new Date("2026-02-01T00:00:00Z"),amount:1000,sortOrder:0}});installmentId=installment.id;
    const assignment=await db.centreFeeAssignment.create({data:{enrollmentId:enrollment.id,installmentId,amount:1000,concession:100}});assignmentId=assignment.id;
    await db.centreConcession.create({data:{assignmentId,revision:1,amount:100,effectiveOn:new Date("2026-01-02T00:00:00Z"),reason:"Fictional test concession",actorId:adminId}});
    const reversed=await db.centrePayment.create({data:{assignmentId,requestKey:`${prefix}-payment-reversed`,receiptNo:`${prefix}-R1`,amount:500,mode:"CASH",account:"CASH",paidOn:new Date("2026-01-03T00:00:00Z"),createdById:adminId}});
    await db.centrePaymentReversal.create({data:{paymentId:reversed.id,reason:"Fictional duplicate",reversedOn:new Date("2026-01-04T00:00:00Z"),actorId:adminId}});
    await db.centrePayment.create({data:{assignmentId,requestKey:`${prefix}-payment-net`,receiptNo:`${prefix}-R2`,amount:300,mode:"CASH",account:"CASH",paidOn:new Date("2026-01-05T00:00:00Z"),createdById:adminId}});
    const exported=await rowsFor(db,"fees",{yearId,gradeId,studentId});
    const register=await centreSummary(db as never,yearId,"2026-01-06");
    assert.equal(exported.length,1);assert.equal(exported[0].netPaid,300);assert.equal(exported[0].balance,600);
    assert.equal(register.fees[0]?.outstanding,exported[0].balance);
    const receipts=await rowsFor(db,"feeTransactions",{yearId,gradeId,studentId});
    assert.equal(receipts.length,2);assert.equal(receipts.find(row=>row.receipt===`${prefix}-R1`)?.netAmount,0);assert.equal(receipts.find(row=>row.receipt===`${prefix}-R2`)?.netAmount,300);
    const concessions=await rowsFor(db,"concessions",{yearId,gradeId,studentId});
    assert.equal(concessions.length,1);assert.equal(concessions[0].amount,100);
    const courses=await rowsFor(db,"courseAssignments",{courseId,studentId});
    assert.equal(courses.length,1);assert.equal(courses[0].recordType,"CURRENT");
  } finally {
    if(assignmentId){await db.centrePaymentReversal.deleteMany({where:{payment:{assignmentId}}});await db.centrePayment.deleteMany({where:{assignmentId}});await db.centreConcession.deleteMany({where:{assignmentId}});await db.centreFeeAssignment.deleteMany({where:{id:assignmentId}});}
    if(installmentId)await db.centreInstallment.deleteMany({where:{id:installmentId}});
    if(yearId)await db.centreFeePlan.deleteMany({where:{yearId}});
    if(enrollmentId||absentEnrollmentId||unmarkedEnrollmentId)await db.centreStudentAttendance.deleteMany({where:{enrollmentId:{in:[enrollmentId,absentEnrollmentId,unmarkedEnrollmentId].filter(Boolean)}}});
    if(yearId)await db.centreEnrollment.deleteMany({where:{yearId}});
    if(courseEnrollmentId)await db.enrollment.deleteMany({where:{id:courseEnrollmentId}});
    if(courseId)await db.course.deleteMany({where:{id:courseId}});
    if(yearId)await db.centreAcademicYear.deleteMany({where:{id:yearId}});
    if(gradeId)await db.centreGrade.deleteMany({where:{id:gradeId}});
    await db.user.deleteMany({where:{id:{in:[adminId,studentId,absentStudentId,unmarkedStudentId]}}});
  }
});
