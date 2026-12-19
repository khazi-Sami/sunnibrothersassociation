import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { sheetsBlob, type Sheet } from "@/lib/centre/export";
import { csvZipContent, escapeSpreadsheetCell, exportAccess, feeBalance, parseExportFilters, type ExportFilters } from "@/lib/admin/exportSecurity";

/* eslint-disable @typescript-eslint/no-explicit-any */

export const runtime = "nodejs";
export const maxDuration = 60;

const DATASETS = ["students", "enrollments", "courseAssignments", "onlineAttendance", "physicalAttendance", "fees", "feeTransactions", "concessions", "staff", "staffAttendance", "reports", "imports"] as const;
type Dataset = typeof DATASETS[number];
type Filters = ExportFilters;
type Row = Record<string, string | number | boolean | null>;
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const date = (v: Date | null | undefined) => v?.toISOString() ?? "";
const sheetNames: Record<Dataset, string> = { students:"Students", enrollments:"Enrollments", courseAssignments:"Course Assignments", onlineAttendance:"Online Attendance", physicalAttendance:"Physical Attendance", fees:"Fee Assignments", feeTransactions:"Fee Transactions", concessions:"Concessions", staff:"Staff", staffAttendance:"Staff Attendance", reports:"EOD Reports", imports:"Import History" };
const MAX_EXPORT_ROWS = 20_000;
const studentStatuses=["PENDING_APPROVAL","ACTIVE","REJECTED","SUSPENDED"];
const attendanceStatuses=["PRESENT","ABSENT","LATE","EXCUSED","UNMARKED"];
const teacherStatuses=["PENDING","ACTIVE","INACTIVE"];
const staffAttendanceStatuses=["PRESENT","ABSENT","LATE","LEAVE","HOLIDAY","UNMARKED"];
const reportStatuses=["DRAFT","PUBLISHED"];
const importStatuses=["PREVIEWED","NEEDS_REVIEW","COMMITTED","COMMITTED_WITH_ERRORS"];

const dayRange=(f:Filters)=>({...(f.from?{gte:new Date(`${f.from}T00:00:00.000Z`)}:{}),...(f.to?{lte:new Date(`${f.to}T23:59:59.999Z`)}:{})});

export async function rowsFor(db: ReturnType<typeof getPrisma>, dataset: Dataset, f: Filters, rowLimit = MAX_EXPORT_ROWS): Promise<Row[]> {
  const pageSize=500; let skip=0; const out: Row[]=[]; const d=db as any;
  while(true){
    let rows: any[]=[]; let rowsAreFlattened=false;
    switch(dataset){
      case "students": rows=await d.user.findMany({where:{role:"STUDENT",...(studentStatuses.includes(f.status||"")?{studentStatus:f.status}:{}),...(f.studentId?{id:f.studentId}:{}),...(f.yearId||f.gradeId?{centreEnrollments:{some:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{})}}}:{}),...(f.courseId?{enrollments:{some:{courseId:f.courseId}}}:{}),...(f.from||f.to?{createdAt:dayRange(f)}:{})},orderBy:{id:"asc"},skip,take:pageSize,select:{id:true,studentNumber:true,name:true,email:true,studentStatus:true,isActive:true,createdAt:true,studentProfile:{select:{fullName:true,phone:true,address:true,state:true,country:true,postalCode:true,guardianName:true,guardianPhone:true,guardianRelationship:true,schoolOrCollege:true,gradeOrClass:true,city:true}}}}); break;
      case "enrollments": rows=await d.centreEnrollment.findMany({where:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{}),...(f.studentId?{studentId:f.studentId}:{}),...(f.from||f.to?{startsOn:dayRange(f)}:{}),...(f.status==="ACTIVE"?{endsOn:null}:f.status==="ENDED"?{endsOn:{not:null}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{year:{select:{name:true}},grade:{select:{name:true}},student:{select:{id:true,studentNumber:true,name:true}}}}); break;
      case "courseAssignments": rows=await d.enrollment.findMany({where:{...(f.studentId?{studentId:f.studentId}:{}),...(f.courseId?{courseId:f.courseId}:{}),...(f.from||f.to?{createdAt:dayRange(f)}:{}),...(f.yearId||f.gradeId?{student:{centreEnrollments:{some:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{})}}}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{student:{select:{id:true,studentNumber:true,name:true}},course:{select:{id:true,title:true}},}}); break;
      case "onlineAttendance": rows=await d.classAttendance.findMany({where:{...(f.studentId?{studentId:f.studentId}:{}),...(f.courseId?{class:{courseId:f.courseId}}:{}),...(f.from||f.to?{joinedAt:dayRange(f)}:{}),...(attendanceStatuses.includes(f.status||"")?{status:f.status}:{}),...(f.yearId||f.gradeId?{student:{centreEnrollments:{some:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{})}}}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{student:{select:{id:true,studentNumber:true,name:true}},class:{select:{title:true,scheduledAt:true,course:{select:{title:true}}}}}}); break;
      case "physicalAttendance": {
        const dayFilters = Prisma.sql`
          ${f.from ? Prisma.sql`AND mark.day >= ${f.from}::date` : Prisma.empty}
          ${f.to ? Prisma.sql`AND mark.day <= ${f.to}::date` : Prisma.empty}
          ${f.yearId ? Prisma.sql`AND markedEnrollment."yearId" = ${f.yearId}` : Prisma.empty}
          ${f.gradeId ? Prisma.sql`AND markedEnrollment."gradeId" = ${f.gradeId}` : Prisma.empty}
          ${f.studentId ? Prisma.sql`AND markedEnrollment."studentId" = ${f.studentId}` : Prisma.empty}
        `;
        const rosterFilters = Prisma.sql`
          ${f.yearId ? Prisma.sql`AND year.id = ${f.yearId}` : Prisma.empty}
          ${f.gradeId ? Prisma.sql`AND grade.id = ${f.gradeId}` : Prisma.empty}
          ${f.studentId ? Prisma.sql`AND student.id = ${f.studentId}` : Prisma.empty}
          ${f.status === "UNMARKED" ? Prisma.sql`AND (attendance.id IS NULL OR attendance.status = 'UNMARKED'::"AttendanceStatus")` : attendanceStatuses.includes(f.status || "") ? Prisma.sql`AND attendance.status = ${f.status}::"AttendanceStatus"` : Prisma.empty}
        `;
        rows = await d.$queryRaw(Prisma.sql`
          WITH attendance_days AS (
            SELECT DISTINCT mark.day
            FROM "CentreStudentAttendance" mark
            JOIN "CentreEnrollment" markedEnrollment ON markedEnrollment.id = mark."enrollmentId"
            WHERE true ${dayFilters}
          )
          SELECT attendance.id AS "attendanceId", attendanceDays.day,
            student.id AS "studentId", student."studentNumber" AS "stableStudentId", student.name AS student,
            year.name AS "academicYear", grade.name AS grade,
            COALESCE(attendance.status::text, 'UNMARKED') AS status, attendance.remarks
          FROM attendance_days attendanceDays
          JOIN "CentreAcademicYear" year ON year."startsOn" <= attendanceDays.day AND year."endsOn" >= attendanceDays.day
          JOIN "CentreEnrollment" enrollment ON enrollment."yearId" = year.id
            AND enrollment."startsOn" <= attendanceDays.day
            AND (enrollment."endsOn" IS NULL OR enrollment."endsOn" > attendanceDays.day)
          JOIN "CentreGrade" grade ON grade.id = enrollment."gradeId"
          JOIN "User" student ON student.id = enrollment."studentId"
          LEFT JOIN "CentreStudentAttendance" attendance ON attendance."enrollmentId" = enrollment.id AND attendance.day = attendanceDays.day
          WHERE true ${rosterFilters}
          ORDER BY attendanceDays.day ASC, enrollment.id ASC
          LIMIT ${pageSize} OFFSET ${skip}
        `);
        rowsAreFlattened = true;
        break;
      }
      case "fees": rows=await d.centreFeeAssignment.findMany({where:{...(f.yearId||f.gradeId||f.studentId?{enrollment:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{}),...(f.studentId?{studentId:f.studentId}:{})}}:{}),...(f.from||f.to?{installment:{dueOn:dayRange(f)}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{enrollment:{include:{student:{select:{id:true,studentNumber:true,name:true}},grade:{select:{name:true}},year:{select:{name:true}}}},installment:{select:{label:true,dueOn:true,plan:{select:{name:true}}}},payments:{include:{reversal:true}},concessions:true}}); break;
      case "feeTransactions": rows=await d.centrePayment.findMany({where:{...(f.from||f.to?{paidOn:dayRange(f)}:{}),...(f.yearId||f.gradeId||f.studentId?{assignment:{enrollment:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{}),...(f.studentId?{studentId:f.studentId}:{})}}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{reversal:true,assignment:{include:{enrollment:{include:{student:{select:{studentNumber:true,name:true}}}},installment:{select:{label:true}}}}}}); break;
      case "concessions": rows=await d.centreConcession.findMany({where:{...(f.from||f.to?{effectiveOn:dayRange(f)}:{}),...(f.yearId||f.gradeId||f.studentId?{assignment:{enrollment:{...(f.yearId?{yearId:f.yearId}:{}),...(f.gradeId?{gradeId:f.gradeId}:{}),...(f.studentId?{studentId:f.studentId}:{})}}}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{assignment:{include:{enrollment:{include:{student:{select:{studentNumber:true,name:true}},grade:{select:{name:true}},year:{select:{name:true}}}},installment:{select:{label:true}}}}}}); break;
      case "staff": rows=await d.user.findMany({where:{role:{in:["ADMIN","TEACHER"]},...(teacherStatuses.includes(f.status||"")?{teacherProfile:{status:f.status}}:{})},orderBy:{id:"asc"},skip,take:pageSize,select:{id:true,name:true,email:true,role:true,isActive:true,teacherProfile:{select:{fullName:true,phone:true,city:true,qualifications:true,teachingExperience:true,subjects:true,languages:true,status:true}}}}); break;
      case "staffAttendance": rows=await d.centreStaffAttendance.findMany({where:{...(f.from||f.to?{day:dayRange(f)}:{}),...(staffAttendanceStatuses.includes(f.status||"")?{status:f.status}:{})},orderBy:{id:"asc"},skip,take:pageSize,include:{staff:{select:{id:true,name:true,role:true}}}}); break;
      case "reports": {const reportWhere={...(f.from||f.to?{day:dayRange(f)}:{}),...(f.yearId?{yearId:f.yearId}:{}),...(reportStatuses.includes(f.status||"")?{status:f.status}:{})};rows=await d.centreReportVersion.findMany({where:Object.keys(reportWhere).length?{report:reportWhere}:{},orderBy:{id:"asc"},skip,take:pageSize,include:{report:{select:{day:true,status:true,year:{select:{name:true}}}}}});break;}
      case "imports": rows=await d.adminImportBatch.findMany({where:{...(f.from||f.to?{createdAt:dayRange(f)}:{}),...(importStatuses.includes(f.status||"")?{status:f.status}:{})},orderBy:{id:"asc"},skip,take:pageSize,select:{id:true,kind:true,filename:true,status:true,totalRows:true,validRows:true,errorRows:true,committedRows:true,createdAt:true,committedAt:true,rowErrors:true}}); break;
    }
    for(const x of rows){const record=rowsAreFlattened?{...x,day:date(x.day),attendanceId:x.attendanceId||""}:flatten(dataset,x);if(dataset==="fees"&&(f.status==="PAID"||f.status==="OUTSTANDING"||f.status==="PENDING")&&((Number(record.balance)===0)!==(f.status==="PAID")))continue;out.push(record);if(out.length>rowLimit)throw new Error(`Export exceeds the ${MAX_EXPORT_ROWS.toLocaleString()} row total limit. Narrow the filters and try again.`);}
    if(rows.length<pageSize)break;
    skip+=pageSize;
  }
  return out;
}
export function flatten(k:Dataset,x:any):Row {
  switch(k){
    case "students": return {studentId:x.id,stableStudentId:x.studentNumber,name:x.studentProfile?.fullName||x.name,email:x.email,status:x.studentStatus,active:x.isActive,guardianName:x.studentProfile?.guardianName,guardianRelationship:x.studentProfile?.guardianRelationship,guardianPhone:x.studentProfile?.guardianPhone,phone:x.studentProfile?.phone,address:x.studentProfile?.address,city:x.studentProfile?.city,state:x.studentProfile?.state,country:x.studentProfile?.country,postalCode:x.studentProfile?.postalCode,school:x.studentProfile?.schoolOrCollege,grade:x.studentProfile?.gradeOrClass,createdAt:date(x.createdAt)};
    case "enrollments": return {enrollmentId:x.id,studentId:x.student.id,stableStudentId:x.student.studentNumber,student:x.student.name,academicYear:x.year.name,grade:x.grade.name,startsOn:date(x.startsOn),endsOn:date(x.endsOn),endReason:x.endReason,isAdmission:x.isAdmission};
    case "courseAssignments": return {assignmentId:x.id,studentId:x.student.id,stableStudentId:x.student.studentNumber,student:x.student.name,courseId:x.course.id,course:x.course.title,assignedAt:date(x.createdAt),recordType:"CURRENT"};
    case "onlineAttendance": return {classId:x.classId,studentId:x.student.id,stableStudentId:x.student.studentNumber,student:x.student.name,course:x.class.course.title,classTitle:x.class.title,scheduledAt:date(x.class.scheduledAt),joinedAt:date(x.joinedAt),joinClickedAt:date(x.joinClickedAt),leftAt:date(x.leftAt),status:x.status};
    case "physicalAttendance": return {attendanceId:x.id,day:date(x.day),studentId:x.enrollment.student.id,stableStudentId:x.enrollment.student.studentNumber,student:x.enrollment.student.name,academicYear:x.enrollment.year.name,grade:x.enrollment.grade.name,status:x.status,remarks:x.remarks};
    case "fees": {const balance=feeBalance(x.amount,x.concession,x.payments||[]);return {assignmentId:x.id,studentId:x.enrollment.student.id,stableStudentId:x.enrollment.student.studentNumber,student:x.enrollment.student.name,academicYear:x.enrollment.year.name,grade:x.enrollment.grade.name,plan:x.installment.plan.name,installment:x.installment.label,dueOn:date(x.installment.dueOn),amount:x.amount,concession:x.concession,...balance};}
    case "feeTransactions": return {receipt:x.receiptNo,student:x.assignment.enrollment.student.name,stableStudentId:x.assignment.enrollment.student.studentNumber,installment:x.assignment.installment.label,amount:x.amount,netAmount:x.reversal?0:x.amount,mode:x.mode,account:x.account,reference:x.reference,paidOn:date(x.paidOn),entryType:x.reversal?"PAYMENT_REVERSED":"PAYMENT",reversalReason:x.reversal?.reason||"",reversedOn:date(x.reversal?.reversedOn)};
    case "concessions": return {assignmentId:x.assignmentId,student:x.assignment.enrollment.student.name,stableStudentId:x.assignment.enrollment.student.studentNumber,academicYear:x.assignment.enrollment.year.name,grade:x.assignment.enrollment.grade.name,installment:x.assignment.installment.label,revision:x.revision,amount:x.amount,effectiveOn:date(x.effectiveOn),reason:x.reason,createdAt:date(x.createdAt)};
    case "staff": return {staffId:x.id,name:x.teacherProfile?.fullName||x.name,email:x.email,role:x.role,active:x.isActive,phone:x.teacherProfile?.phone,city:x.teacherProfile?.city,qualifications:x.teacherProfile?.qualifications,experience:x.teacherProfile?.teachingExperience,subjects:(x.teacherProfile?.subjects||[]).join("; "),languages:(x.teacherProfile?.languages||[]).join("; "),status:x.teacherProfile?.status||""};
    case "staffAttendance": return {staffId:x.staff.id,staff:x.staff.name,role:x.staff.role,day:date(x.day),status:x.status,checkIn:date(x.checkIn),checkOut:date(x.checkOut),remarks:x.remarks};
    case "reports": return {reportDay:date(x.report.day),academicYear:x.report.year.name,status:x.report.status,version:x.version,preparedById:x.preparedById,correctionReason:x.correctionReason,createdAt:date(x.createdAt),publishedAt:date(x.publishedAt),snapshot:JSON.stringify(x.snapshot)};
    case "imports": {const errors=Array.isArray(x.rowErrors)?x.rowErrors.map((issue:any)=>({rowNumber:Number.isInteger(issue?.rowNumber)?issue.rowNumber:null,field:typeof issue?.field==="string"?issue.field.slice(0,100):"",message:typeof issue?.message==="string"?issue.message.slice(0,500):""})):[];return {batchId:x.id,kind:x.kind,filename:x.filename,status:x.status,totalRows:x.totalRows,validRows:x.validRows,errorRows:x.errorRows,committedRows:x.committedRows,createdAt:date(x.createdAt),committedAt:date(x.committedAt),rowErrors:JSON.stringify(errors)};}
  }
}
export const FIELDS:Record<Dataset,string[]>={students:["studentId","stableStudentId","name","email","status","active","guardianName","guardianRelationship","guardianPhone","phone","address","city","state","country","postalCode","school","grade","createdAt"],enrollments:["enrollmentId","studentId","stableStudentId","student","academicYear","grade","startsOn","endsOn","endReason","isAdmission"],courseAssignments:["assignmentId","studentId","stableStudentId","student","courseId","course","assignedAt","recordType"],onlineAttendance:["classId","studentId","stableStudentId","student","course","classTitle","scheduledAt","joinedAt","joinClickedAt","leftAt","status"],physicalAttendance:["attendanceId","day","studentId","stableStudentId","student","academicYear","grade","status","remarks"],fees:["assignmentId","studentId","stableStudentId","student","academicYear","grade","plan","installment","dueOn","amount","concession","netPaid","balance"],feeTransactions:["receipt","student","stableStudentId","installment","amount","netAmount","mode","account","reference","paidOn","entryType","reversalReason","reversedOn"],concessions:["assignmentId","student","stableStudentId","academicYear","grade","installment","revision","amount","effectiveOn","reason","createdAt"],staff:["staffId","name","email","role","active","phone","city","qualifications","experience","subjects","languages","status"],staffAttendance:["staffId","staff","role","day","status","checkIn","checkOut","remarks"],reports:["reportDay","academicYear","status","version","preparedById","correctionReason","createdAt","publishedAt","snapshot"],imports:["batchId","kind","filename","status","totalRows","validRows","errorRows","committedRows","createdAt","committedAt","rowErrors"]};
const cols=(rows:Row[],dataset:Dataset)=>rows.length?Object.keys(rows[0]):FIELDS[dataset];
const MAX_TOTAL_EXPORT_ROWS=20_000;
async function collect(db:ReturnType<typeof getPrisma>,datasets:Dataset[],filters:Filters){const pairs:Array<readonly [Dataset,Row[]]>=[];let remaining=MAX_TOTAL_EXPORT_ROWS;for(const key of datasets){const rows=await rowsFor(db,key,filters,remaining);pairs.push([key,rows]);remaining-=rows.length;}return pairs;}
async function admin(){const user=await getCurrentDatabaseUser();const denied=exportAccess(user);if(denied)return {response:reply({error:denied.error},denied.status)};return {user:user!};}

export async function GET(request:Request){const auth=await admin();if(auth.response)return auth.response;const p=new URL(request.url).searchParams;const datasets=p.getAll("dataset").filter((x):x is Dataset=>DATASETS.includes(x as Dataset));if(!datasets.length||datasets.length>DATASETS.length)return reply({error:"Choose one or more supported datasets."},400);let filters:Filters;try{filters=parseExportFilters(p)}catch(e){return reply({error:e instanceof Error?e.message:"Invalid filters."},400)}try{const pairs=await collect(getPrisma(),[...new Set(datasets)],filters);return reply({generatedAt:new Date().toISOString(),filters,datasets:pairs.map(([key,rows])=>({id:key,label:sheetNames[key],rowCount:rows.length,fields:cols(rows,key),preview:rows.slice(0,5)}))});}catch(e){return reply({error:e instanceof Error?e.message:"Unable to prepare export."},413)}}
export async function POST(request:Request){const auth=await admin();if(auth.response)return auth.response;const body=await request.json().catch(()=>null);const datasets:Dataset[]=Array.isArray(body?.datasets)?body.datasets.filter((x:unknown):x is Dataset=>typeof x==="string"&&DATASETS.includes(x as Dataset)):[];if(!datasets.length||datasets.length>DATASETS.length||new Set(datasets).size!==datasets.length)return reply({error:"Choose one or more unique datasets."},400);if(body?.format!=="xlsx"&&body?.format!=="csv")return reply({error:"Choose XLSX or CSV."},400);let filters:Filters;try{filters=parseExportFilters(new URLSearchParams(Object.entries(body.filters||{}).filter(([,v])=>typeof v==="string") as [string,string][]))}catch(e){return reply({error:e instanceof Error?e.message:"Invalid filters."},400)}let pairs:Awaited<ReturnType<typeof collect>>;try{pairs=await collect(getPrisma(),datasets,filters)}catch(e){return reply({error:e instanceof Error?e.message:"Unable to prepare export."},413)}const timestamp=new Date();await getPrisma().centreAudit.create({data:{actorId:auth.user.id,entityType:"adminExport",entityId:randomUUID(),action:"GENERATED",after:{datasets,filters,format:body.format},createdAt:timestamp}});if(body.format==="xlsx"){const sheets:Sheet[]=[{name:"Export Info",rows:[["Generated at",timestamp.toISOString()],["Filters",JSON.stringify(filters)],["Datasets",datasets.map((x:Dataset)=>sheetNames[x]).join(", ")]]},...pairs.map(([key,rows])=>{const fields=cols(rows,key);return {name:sheetNames[key],rows:[fields,...rows.map(row=>fields.map(field=>typeof row[field]==="number"?row[field] as number:escapeSpreadsheetCell(row[field])))]}})];const blob=await sheetsBlob(sheets);return new Response(blob,{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=sba-admin-export.xlsx","Cache-Control":"private, no-store"}})}const zip=csvZipContent({generatedAt:timestamp.toISOString(),filters,datasets:datasets.map(x=>sheetNames[x])},pairs.map(([key,rows])=>({id:key,fields:cols(rows,key),rows})));const bodyBytes=new ArrayBuffer(zip.byteLength);new Uint8Array(bodyBytes).set(zip);return new Response(bodyBytes,{headers:{"Content-Type":"application/zip","Content-Disposition":"attachment; filename=sba-admin-export.zip","Cache-Control":"private, no-store"}});}
