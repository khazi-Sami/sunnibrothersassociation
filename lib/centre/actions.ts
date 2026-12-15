import { Prisma } from "@prisma/client";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { dateOnly, indiaBounds, indiaDay, isoDay } from "./dates";
import { centreSummary, centreQueries, rosterWhere } from "./data";

export class CentreError extends Error { constructor(message:string, public status=400){super(message)} }
type Actor={id:string;role:string;teacherProfile?:{status:string}|null};
type Tx=Prisma.TransactionClient;
const id=z.string().min(1).max(160);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text=z.string().trim().min(1).max(500);
const amount=z.number().int().min(0).max(10000000);
const studentStatus=z.enum(["PRESENT","ABSENT","LATE","EXCUSED","UNMARKED"]);
const staffStatus=z.enum(["PRESENT","ABSENT","LATE","LEAVE","HOLIDAY","UNMARKED"]);
const audit=(actor:Actor,entityType:string,entityId:string,action:string,before:unknown,after:unknown,reason?:string)=>({
  actorId:actor.id,entityType,entityId,action,
  ...(before===undefined?{}:{before:JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue}),
  ...(after===undefined?{}:{after:JSON.parse(JSON.stringify(after)) as Prisma.InputJsonValue}),
  reason:reason||null,
});
function fail(message:string,status=400):never {throw new CentreError(message,status)}
function date(value:string){try{return dateOnly(value)}catch{return fail("Invalid date")}}
function admin(actor:Actor){if(actor.role!=="ADMIN")fail("Administrator access required",403)}
async function yearDay(tx:Tx,yearId:string,value:string) {
  const d=date(value), year=await tx.centreAcademicYear.findUnique({where:{id:yearId}});
  if(!year || d<year.startsOn || d>year.endsOn)fail("Date is outside the academic year");
  return d;
}
async function gradeAccess(tx:Tx,actor:Actor,yearId:string,gradeId:string){
  if(actor.role==="ADMIN")return;
  if(actor.role!=="TEACHER"||actor.teacherProfile?.status!=="ACTIVE"||
    !await tx.centreStaffAssignment.findUnique({where:{yearId_gradeId_teacherId:{yearId,gradeId,teacherId:actor.id}},select:{id:true}}))
    fail("Grade is not assigned to you",403);
}
async function lock(tx:Tx,key:string){await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 918273))`}
function pastOrToday(value:string){if(value>indiaDay())fail("Future records cannot be marked")}
export async function centreAction(tx:Tx,actor:Actor,body:unknown) {
  const action=z.object({action:z.string()}).parse(body).action;
  switch(action){
    case "createYear": {
      admin(actor);const b=z.object({name:text,startsOn:day,endsOn:day}).parse(body);
      const startsOn=date(b.startsOn),endsOn=date(b.endsOn);if(endsOn<startsOn)fail("Invalid year dates");
      return tx.centreAcademicYear.create({data:{name:b.name,startsOn,endsOn}});
    }
    case "createGrade": {
      admin(actor);const b=z.object({name:text,sortOrder:z.number().int().min(0).max(999)}).parse(body);
      return tx.centreGrade.create({data:b});
    }
    case "enroll": {
      admin(actor);const b=z.object({yearId:id,gradeId:id,studentId:id,startsOn:day,isAdmission:z.boolean().default(true)}).parse(body);
      const d=await yearDay(tx,b.yearId,b.startsOn);
      await lock(tx,"centre-enroll:"+b.studentId+":"+b.yearId);
      const user=await tx.user.findFirst({where:{id:b.studentId,role:"STUDENT",studentStatus:"ACTIVE",isActive:true},select:{id:true}});
      if(!user)fail("Active student required");
      const exists=await tx.centreEnrollment.findFirst({where:{studentId:b.studentId,yearId:b.yearId,OR:[{endsOn:null},{endsOn:{gt:d}}]},select:{id:true}});
      if(exists)fail("Student already has an overlapping grade enrollment",409);
      const row=await tx.centreEnrollment.create({data:{yearId:b.yearId,gradeId:b.gradeId,studentId:b.studentId,startsOn:d,isAdmission:b.isAdmission}});
      await tx.centreAudit.create({data:audit(actor,"enrollment",row.id,"CREATE",undefined,row)});return row;
    }
    case "closeEnrollment": {
      admin(actor);const b=z.object({enrollmentId:id,endsOn:day,reason:text}).parse(body);
      const row=await tx.centreEnrollment.findUnique({where:{id:b.enrollmentId}});if(!row)fail("Enrollment not found",404);
      await lock(tx,"centre-enroll:"+row.studentId+":"+row.yearId);
      const current=await tx.centreEnrollment.findUniqueOrThrow({where:{id:row.id}});
      const end=date(b.endsOn);if(end<=current.startsOn||current.endsOn)fail("Enrollment already closed or invalid end date",409);
      const updated=await tx.centreEnrollment.update({where:{id:row.id},data:{endsOn:end}});
      await tx.centreAudit.create({data:audit(actor,"enrollment",row.id,"CLOSE",row,updated,b.reason)});return updated;
    }
    case "assignTeacher": {
      admin(actor);const b=z.object({yearId:id,gradeId:id,teacherId:id}).parse(body);
      if(!await tx.user.findFirst({where:{id:b.teacherId,role:"TEACHER",isActive:true,teacherProfile:{status:"ACTIVE"}},select:{id:true}}))fail("Active teacher required");
      return tx.centreStaffAssignment.upsert({where:{yearId_gradeId_teacherId:b},create:b,update:{}});
    }
    case "removeTeacher": {
      admin(actor);const b=z.object({yearId:id,gradeId:id,teacherId:id}).parse(body);
      await tx.centreStaffAssignment.deleteMany({where:b});return {ok:true};
    }
    case "studentAttendance": {
      const b=z.object({yearId:id,gradeId:id,day,reason:z.string().trim().max(500).optional(),
        rows:z.array(z.object({enrollmentId:id,status:studentStatus,remarks:z.string().trim().max(500).optional()})).min(1).max(500)}).parse(body);
      await gradeAccess(tx,actor,b.yearId,b.gradeId);pastOrToday(b.day);
      const d=await yearDay(tx,b.yearId,b.day);
      if(new Set(b.rows.map(r=>r.enrollmentId)).size!==b.rows.length)fail("Duplicate student");
      await lock(tx,"centre-att:"+b.yearId+":"+b.gradeId+":"+b.day);
      const allowed=await tx.centreEnrollment.findMany({where:{...rosterWhere(b.yearId,d,b.gradeId),id:{in:b.rows.map(r=>r.enrollmentId)}},select:{id:true}});
      if(allowed.length!==b.rows.length)fail("Student is outside the selected grade or date",403);
      const previous=await tx.centreStudentAttendance.findMany({where:{day:d,enrollmentId:{in:allowed.map(a=>a.id)}}});
      const old=new Map(previous.map(r=>[r.enrollmentId,r]));
      const changes=b.rows.filter(r=>old.get(r.enrollmentId)?.status!==r.status || (old.get(r.enrollmentId)?.remarks||"")!==(r.remarks||""));
      if(!changes.length)return {updated:0};
      await tx.$executeRaw(Prisma.sql`INSERT INTO "CentreStudentAttendance" (id,"enrollmentId",day,status,remarks,"markedById","updatedAt")
        VALUES ${Prisma.join(changes.map(r=>Prisma.sql`(${randomUUID()},${r.enrollmentId},${d}::date,${r.status}::"AttendanceStatus",${r.remarks||null},${actor.id},NOW())`))}
        ON CONFLICT ("enrollmentId",day) DO UPDATE SET status=EXCLUDED.status,remarks=EXCLUDED.remarks,"markedById"=EXCLUDED."markedById","updatedAt"=NOW()`);
      await tx.centreAudit.createMany({data:changes.map(r=>audit(actor,"studentAttendance",r.enrollmentId+":"+b.day,"SAVE",old.get(r.enrollmentId),r,b.reason))});
      return {updated:changes.length};
    }
    case "staffAttendance": {
      admin(actor);const b=z.object({day,rows:z.array(z.object({staffId:id,status:staffStatus,checkIn:z.string().datetime({offset:true}).nullable().optional(),checkOut:z.string().datetime({offset:true}).nullable().optional(),remarks:z.string().trim().max(500).optional()})).min(1).max(500)}).parse(body);
      pastOrToday(b.day);const d=date(b.day);await lock(tx,"centre-staff:"+b.day);
      if(new Set(b.rows.map(r=>r.staffId)).size!==b.rows.length)fail("Duplicate staff member");
      const staff=await tx.user.count({where:{id:{in:b.rows.map(r=>r.staffId)},isActive:true,role:{in:["ADMIN","TEACHER"]}}});
      if(staff!==b.rows.length)fail("Invalid staff member");
      for(const r of b.rows){for(const t of [r.checkIn,r.checkOut])if(t&&(new Date(t)<indiaBounds(b.day).start||new Date(t)>=indiaBounds(b.day).end))fail("Time is outside the selected day");
        if(r.checkIn&&r.checkOut&&new Date(r.checkOut)<new Date(r.checkIn))fail("Check-out precedes check-in");}
      const old=await tx.centreStaffAttendance.findMany({where:{day:d,staffId:{in:b.rows.map(r=>r.staffId)}}});
      await tx.$executeRaw(Prisma.sql`INSERT INTO "CentreStaffAttendance" (id,"staffId",day,status,"checkIn","checkOut",remarks,"markedById","updatedAt")
        VALUES ${Prisma.join(b.rows.map(r=>Prisma.sql`(${randomUUID()},${r.staffId},${d}::date,${r.status}::"CentreStaffStatus",${r.checkIn?new Date(r.checkIn):null}::timestamp,${r.checkOut?new Date(r.checkOut):null}::timestamp,${r.remarks||null},${actor.id},NOW())`))}
        ON CONFLICT ("staffId",day) DO UPDATE SET status=EXCLUDED.status,"checkIn"=EXCLUDED."checkIn","checkOut"=EXCLUDED."checkOut",remarks=EXCLUDED.remarks,"markedById"=EXCLUDED."markedById","updatedAt"=NOW()`);
      await tx.centreAudit.createMany({data:b.rows.map(r=>audit(actor,"staffAttendance",r.staffId+":"+b.day,"SAVE",old.find(o=>o.staffId===r.staffId),r))});return {updated:b.rows.length};
    }
    case "createPlan": {
      admin(actor);const b=z.object({yearId:id,gradeId:id,name:text,installments:z.array(z.object({label:text,dueOn:day,amount:amount.refine(n=>n>0)})).min(1).max(24)}).parse(body);
      const year=await tx.centreAcademicYear.findUnique({where:{id:b.yearId}});if(!year)fail("Academic year not found");
      const installments=b.installments.map((i,sortOrder)=>{const dueOn=date(i.dueOn);if(dueOn<year.startsOn||dueOn>year.endsOn)fail("Installment due date is outside academic year");return {...i,dueOn,sortOrder}});
      const plan=await tx.centreFeePlan.create({data:{yearId:b.yearId,gradeId:b.gradeId,name:b.name,installments:{create:installments}},include:{installments:true}});
      await tx.centreAudit.create({data:audit(actor,"feePlan",plan.id,"CREATE",undefined,plan)});return plan;
    }
    case "assignFees": {
      admin(actor);const b=z.object({planId:id,enrollmentIds:z.array(id).min(1).max(500)}).parse(body);
      const plan=await tx.centreFeePlan.findUnique({where:{id:b.planId},include:{installments:true}});if(!plan)fail("Plan not found",404);
      const ids=[...new Set(b.enrollmentIds)];
      const rows=await tx.centreEnrollment.findMany({where:{id:{in:ids},yearId:plan.yearId,gradeId:plan.gradeId},select:{id:true}});
      if(rows.length!==ids.length)fail("Enrollment does not match plan");
      return tx.centreFeeAssignment.createMany({data:rows.flatMap(r=>plan.installments.map(i=>({enrollmentId:r.id,installmentId:i.id,amount:i.amount}))),skipDuplicates:true});
    }
    case "concession": {
      admin(actor);const b=z.object({assignmentId:id,concession:amount,reason:text,effectiveOn:day.optional()}).parse(body);
      await lock(tx,"centre-payment:"+b.assignmentId);
      const a=await tx.centreFeeAssignment.findUnique({where:{id:b.assignmentId}});if(!a)fail("Assignment not found",404);
      const paid=await tx.centrePayment.aggregate({where:{assignmentId:a.id,reversal:null},_sum:{amount:true}});
      if(b.concession>a.amount-(paid._sum.amount||0))fail("Concession exceeds remaining balance");
      const effectiveOn=date(b.effectiveOn||indiaDay());pastOrToday(isoDay(effectiveOn));
      const last=await tx.centreConcession.findFirst({where:{assignmentId:a.id},orderBy:{revision:"desc"}});
      await tx.centreConcession.create({data:{assignmentId:a.id,revision:(last?.revision||0)+1,amount:b.concession,effectiveOn,reason:b.reason,actorId:actor.id}});
      const current=await tx.centreConcession.findFirst({where:{assignmentId:a.id},orderBy:[{effectiveOn:"desc"},{revision:"desc"}]});
      const updated=await tx.centreFeeAssignment.update({where:{id:a.id},data:{concession:current?.amount||0,concessionReason:current?.reason||null}});
      await tx.centreAudit.create({data:audit(actor,"feeAssignment",a.id,"CONCESSION",a,updated,b.reason)});return updated;
    }
    case "payment": {
      admin(actor);const b=z.object({assignmentId:id,requestKey:z.string().uuid(),amount:amount.refine(n=>n>0),mode:z.enum(["CASH","UPI","BANK","OTHER"]),account:z.enum(["CASH","BANK","OTHER"]),reference:z.string().trim().max(160).optional(),paidOn:day}).parse(body);
      pastOrToday(b.paidOn);const paidOn=date(b.paidOn);
      await lock(tx,"centre-payment:"+b.assignmentId);
      const existing=await tx.centrePayment.findUnique({where:{requestKey:b.requestKey}});
      if(existing){if(existing.assignmentId!==b.assignmentId||existing.amount!==b.amount||existing.mode!==b.mode||existing.account!==b.account||isoDay(existing.paidOn)!==b.paidOn||(existing.reference||"")!==(b.reference||""))fail("Request key already used",409);return existing}
      const a=await tx.centreFeeAssignment.findUnique({where:{id:b.assignmentId},include:{enrollment:true}});if(!a)fail("Fee assignment not found",404);
      const paid=await tx.centrePayment.aggregate({where:{assignmentId:a.id,reversal:null},_sum:{amount:true}});
      if(b.amount>a.amount-a.concession-(paid._sum.amount||0))fail("Payment exceeds outstanding balance",409);
      const p=await tx.centrePayment.create({data:{assignmentId:a.id,requestKey:b.requestKey,receiptNo:"SBA-"+randomUUID().toUpperCase(),amount:b.amount,mode:b.mode,account:b.account,reference:b.reference||null,paidOn,createdById:actor.id}});
      await tx.financeTransaction.create({data:{type:"INCOME",category:"CENTRE_FEE",amount:p.amount,transactionDate:indiaBounds(b.paidOn).start,description:"Fee receipt "+p.receiptNo,reference:b.reference||p.receiptNo,relatedStudentId:a.enrollment.studentId,createdById:actor.id,sourceKey:"fee:"+p.id,paymentAccount:b.account}});
      await tx.centreAudit.create({data:audit(actor,"payment",p.id,"CREATE",undefined,p)});return p;
    }
    case "reversePayment": {
      admin(actor);const b=z.object({paymentId:id,reason:text,reversedOn:day}).parse(body);pastOrToday(b.reversedOn);
      const p=await tx.centrePayment.findUnique({where:{id:b.paymentId},include:{assignment:{include:{enrollment:true}}}});if(!p)fail("Payment not found",404);
      await lock(tx,"centre-payment:"+p.assignmentId);
      if(await tx.centrePaymentReversal.findUnique({where:{paymentId:p.id}}))fail("Payment already reversed",409);
      const reversedOn=date(b.reversedOn);if(reversedOn<p.paidOn)fail("Reversal precedes payment");
      const r=await tx.centrePaymentReversal.create({data:{paymentId:p.id,reason:b.reason,reversedOn,actorId:actor.id}});
      await tx.financeTransaction.create({data:{type:"EXPENSE",category:"CENTRE_FEE_REVERSAL",amount:p.amount,transactionDate:indiaBounds(b.reversedOn).start,description:"Reversal "+p.receiptNo+": "+b.reason,relatedStudentId:p.assignment.enrollment.studentId,createdById:actor.id,sourceKey:"fee-reversal:"+r.id,paymentAccount:p.account}});
      await tx.centreAudit.create({data:audit(actor,"payment",p.id,"REVERSE",p,r,b.reason)});return r;
    }
    case "opening": {
      admin(actor);const b=z.object({effectiveOn:day,amount:z.number().int().min(-10000000).max(10000000),account:z.enum(["TOTAL","CASH","BANK","OTHER"]).default("TOTAL"),evidence:text}).parse(body);
      const effectiveOn=date(b.effectiveOn);pastOrToday(b.effectiveOn);
      const r=await tx.centreOpeningBalance.create({data:{effectiveOn,account:b.account,amount:b.amount,evidence:b.evidence,verifiedById:actor.id}});
      await tx.centreAudit.create({data:audit(actor,"openingBalance",r.id,"VERIFY",undefined,r,b.evidence)});return r;
    }
    case "generateReport": {
      admin(actor);const b=z.object({yearId:id,day,remarks:z.string().trim().max(2000).default(""),reason:z.string().trim().max(500).optional()}).parse(body);
      const d=await yearDay(tx,b.yearId,b.day);await lock(tx,"centre-report:"+b.yearId+":"+b.day);
      const existing=await tx.centreReport.findUnique({where:{yearId_day:{yearId:b.yearId,day:d}}});
      if(existing?.status==="PUBLISHED")fail("Reopen the published report before generating a correction",409);
      const snapshot=await reportSnapshot(tx,b.yearId,b.day,b.remarks);
      const preparer=await tx.user.findUnique({where:{id:actor.id},select:{name:true}});
      const version=existing?existing.currentVersion+1:1;
      const report=existing?await tx.centreReport.update({where:{id:existing.id},data:{currentVersion:version}}):await tx.centreReport.create({data:{yearId:b.yearId,day:d}});
      await tx.centreReportVersion.create({data:{reportId:report.id,version,snapshot:JSON.parse(JSON.stringify({...snapshot,preparedBy:preparer?.name||(actor.id==="SYSTEM"?"SunniBrothers Academy automation":actor.id)})),preparedById:actor.id,correctionReason:b.reason||null}});
      await tx.centreAudit.create({data:audit(actor,"report",report.id,"GENERATE",existing,{version},b.reason)});return report;
    }
    case "publishReport": {
      admin(actor);const b=z.object({reportId:id}).parse(body);
      const initial=await tx.centreReport.findUnique({where:{id:b.reportId}});if(!initial)fail("Report not found",404);
      await lock(tx,"centre-report:"+initial.yearId+":"+isoDay(initial.day));
      const r=await tx.centreReport.findUnique({where:{id:b.reportId}});if(!r||r.status!=="DRAFT")fail("Draft not found",409);
      await tx.centreReportVersion.update({where:{reportId_version:{reportId:r.id,version:r.currentVersion}},data:{publishedAt:new Date(),publishedById:actor.id}});
      const updated=await tx.centreReport.update({where:{id:r.id},data:{status:"PUBLISHED"}});
      await tx.centreAudit.create({data:audit(actor,"report",r.id,"PUBLISH",r,updated)});return updated;
    }
    case "reopenReport": {
      admin(actor);const b=z.object({reportId:id,reason:text}).parse(body);
      const initial=await tx.centreReport.findUnique({where:{id:b.reportId}});if(!initial)fail("Report not found",404);
      await lock(tx,"centre-report:"+initial.yearId+":"+isoDay(initial.day));
      const r=await tx.centreReport.findUnique({where:{id:b.reportId}});if(!r||r.status!=="PUBLISHED")fail("Published report not found",409);
      const previous=await tx.centreReportVersion.findUniqueOrThrow({where:{reportId_version:{reportId:r.id,version:r.currentVersion}}});
      await tx.centreReportVersion.create({data:{reportId:r.id,version:r.currentVersion+1,snapshot:previous.snapshot as Prisma.InputJsonValue,preparedById:actor.id,correctionReason:b.reason}});
      const updated=await tx.centreReport.update({where:{id:r.id},data:{status:"DRAFT",currentVersion:r.currentVersion+1}});
      await tx.centreAudit.create({data:audit(actor,"report",r.id,"REOPEN",r,updated,b.reason)});return updated;
    }
    default:return fail("Unknown action");
  }
}

export async function reportSnapshot(tx:Tx,yearId:string,day:string,remarks:string) {
  const summary=await centreSummary(tx,yearId,day,true),{date:d,start,end}=indiaBounds(day);
  const roster=rosterWhere(yearId,d);
  const [students,staff,fees,receipts,ledger,admissions]=await centreQueries([
    ()=>tx.centreEnrollment.findMany({where:roster,select:{id:true,student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}},attendance:{where:{day:d},select:{status:true,remarks:true}}}}),
    ()=>tx.user.findMany({where:{isActive:true,OR:[{role:"ADMIN"},{role:"TEACHER",teacherProfile:{status:"ACTIVE"}}]},select:{name:true,role:true,centreStaffAttendance:{where:{day:d}}}}),
    ()=>tx.centreFeeAssignment.findMany({where:{enrollment:roster},include:{enrollment:{select:{student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}}}},installment:{select:{label:true,dueOn:true}},concessions:{where:{effectiveOn:{lte:d}},orderBy:[{effectiveOn:"desc"},{revision:"desc"}],take:1},payments:{where:{paidOn:{lte:d}},include:{reversal:true}}}}),
    ()=>tx.centrePayment.findMany({where:{assignment:{enrollment:{yearId}},OR:[{paidOn:d},{reversal:{reversedOn:d}}]},include:{reversal:true,assignment:{select:{enrollment:{select:{student:{select:{name:true,studentNumber:true}}}}}}}}),
    ()=>tx.financeTransaction.findMany({where:{transactionDate:{gte:start,lt:end}},select:{type:true,category:true,amount:true,description:true,paymentAccount:true}}),
    ()=>tx.centreEnrollment.findMany({where:{yearId,startsOn:d,isAdmission:true},select:{student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}}}}),
  ],true);
  return {summary,remarks,preparedFor:day,
    students:students.map(s=>({name:s.student.name,number:s.student.studentNumber,grade:s.grade.name,status:s.attendance[0]?.status||"UNMARKED",remarks:s.attendance[0]?.remarks||""})),
    staff:staff.map(s=>({name:s.name,status:s.centreStaffAttendance[0]?.status||"UNMARKED",checkIn:s.centreStaffAttendance[0]?.checkIn||null,checkOut:s.centreStaffAttendance[0]?.checkOut||null,remarks:s.centreStaffAttendance[0]?.remarks||null})),
    fees:fees.map(f=>({name:f.enrollment.student.name,number:f.enrollment.student.studentNumber,grade:f.enrollment.grade.name,installment:f.installment.label,dueOn:isoDay(f.installment.dueOn),amount:f.amount,concession:f.concessions[0]?.amount||0,received:f.payments.filter(p=>!p.reversal||p.reversal.reversedOn>d).reduce((n,p)=>n+p.amount,0)})),
    receipts:receipts.flatMap(p=>[
      ...(isoDay(p.paidOn)===day?[{receipt:p.receiptNo,name:p.assignment.enrollment.student.name,amount:p.amount,mode:p.mode,reversed:false}]:[]),
      ...(p.reversal&&isoDay(p.reversal.reversedOn)===day?[{receipt:p.receiptNo,name:p.assignment.enrollment.student.name,amount:-p.amount,mode:p.mode,reversed:true}]:[])
    ]),ledger,admissions};
}
