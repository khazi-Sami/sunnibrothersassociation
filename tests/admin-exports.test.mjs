import assert from "node:assert/strict";
import test from "node:test";
import { exportAccess, parseExportFilters, feeBalance, escapeSpreadsheetCell, csvContent, csvZipContent } from "../lib/admin/exportSecurity.ts";
import { rowsFor, FIELDS, flatten } from "../app/api/admin/exports/route.ts";
import { sheetsBlob } from "../lib/centre/export.ts";
import { unzipSync, strFromU8 } from "fflate";

test("export authorization permits only admins and distinguishes unauthenticated requests",()=>{
  assert.equal(exportAccess({role:"ADMIN"}),null);
  assert.deepEqual(exportAccess(null),{status:401,error:"Unauthorized"});
  assert.deepEqual(exportAccess({role:"TEACHER"}),{status:403,error:"Administrator access required"});
  assert.deepEqual(exportAccess({role:"STUDENT"}),{status:403,error:"Administrator access required"});
});

test("export filter parsing preserves academic, date, grade, course, status and student selections",()=>{
  const filters=parseExportFilters(new URLSearchParams("yearId=year-demo&from=2026-03-01&to=2026-03-31&gradeId=grade-demo&courseId=course-demo&status=ACTIVE&studentId=student-demo"));
  assert.deepEqual(filters,{yearId:"year-demo",from:"2026-03-01",to:"2026-03-31",gradeId:"grade-demo",courseId:"course-demo",studentId:"student-demo",status:"ACTIVE"});
  assert.throws(()=>parseExportFilters(new URLSearchParams("from=2026-02-30")),/start date|end date/i);
  assert.throws(()=>parseExportFilters(new URLSearchParams("from=2026-04-01&to=2026-03-31")),/on or before/);
});

test("query builders apply date, academic year, grade, course, status and student filters",async()=>{
  const calls=[];
  const db=new Proxy({}, {get:(_target,model)=>model==="$queryRaw"?async args=>{calls.push({model,args});return [];}:{findMany:async args=>{calls.push({model,args});return [];}}});
  const f=parseExportFilters(new URLSearchParams("yearId=y&from=2026-01-02&to=2026-01-07&gradeId=g&courseId=c&studentId=s&status=PRESENT"));
  await rowsFor(db,"students",f); await rowsFor(db,"enrollments",f); await rowsFor(db,"courseAssignments",f); await rowsFor(db,"onlineAttendance",f); await rowsFor(db,"physicalAttendance",f); await rowsFor(db,"staff",f); await rowsFor(db,"staffAttendance",f); await rowsFor(db,"reports",f); await rowsFor(db,"imports",f);
  const byModel=Object.fromEntries(calls.filter(c=>c.model!=="user").map(c=>[c.model,c.args.where]));
  const studentWhere=calls.find(c=>c.model==="user"&&c.args.where.role==="STUDENT").args.where;
  const staffWhere=calls.find(c=>c.model==="user"&&c.args.where.role?.in).args.where;
  assert.equal(studentWhere.role,"STUDENT"); assert.equal(studentWhere.studentStatus,undefined); assert.equal(studentWhere.id,"s"); assert.equal(studentWhere.centreEnrollments.some.yearId,"y"); assert.equal(studentWhere.enrollments.some.courseId,"c");
  assert.equal(byModel.centreEnrollment.yearId,"y"); assert.equal(byModel.centreEnrollment.gradeId,"g"); assert.equal(byModel.centreEnrollment.studentId,"s"); assert.equal(byModel.centreEnrollment.startsOn.gte.toISOString(),"2026-01-02T00:00:00.000Z");
  assert.equal(byModel.enrollment.courseId,"c"); assert.equal(byModel.enrollment.student.centreEnrollments.some.gradeId,"g");
  assert.equal(byModel.classAttendance.class.courseId,"c"); assert.equal(byModel.classAttendance.status,"PRESENT"); assert.equal(byModel.classAttendance.studentId,"s"); assert.equal(byModel.classAttendance.joinedAt.lte.toISOString(),"2026-01-07T23:59:59.999Z");
  const physicalQuery=calls.find(call=>call.model==="$queryRaw").args;
  assert.match(physicalQuery.sql,/attendance_days/); assert.match(physicalQuery.sql,/attendance\.status/);
  for(const value of ["y","g","s","2026-01-02","2026-01-07","PRESENT"])assert.ok(physicalQuery.values.includes(value),`physical attendance query includes ${value}`);
  assert.equal(staffWhere.teacherProfile,undefined); assert.equal(byModel.centreStaffAttendance.status,"PRESENT");
  assert.equal(byModel.centreReportVersion.report.yearId,"y"); assert.equal(byModel.centreReportVersion.report.status,undefined); assert.equal(byModel.adminImportBatch.status,undefined);
  const statusCalls=[]; const statusDb=new Proxy({}, {get:(_target,model)=>({findMany:async args=>{statusCalls.push({model,args});return [];}})});
  await rowsFor(statusDb,"reports",parseExportFilters(new URLSearchParams("status=DRAFT"))); await rowsFor(statusDb,"imports",parseExportFilters(new URLSearchParams("status=COMMITTED_WITH_ERRORS"))); await rowsFor(statusDb,"staff",parseExportFilters(new URLSearchParams("status=ACTIVE"))); await rowsFor(statusDb,"staffAttendance",parseExportFilters(new URLSearchParams("status=LEAVE")));
  assert.equal(statusCalls.find(call=>call.model==="centreReportVersion").args.where.report.status,"DRAFT"); assert.equal(statusCalls.find(call=>call.model==="adminImportBatch").args.where.status,"COMMITTED_WITH_ERRORS");
  assert.equal(statusCalls.find(call=>call.model==="user").args.where.teacherProfile.status,"ACTIVE"); assert.equal(statusCalls.find(call=>call.model==="centreStaffAttendance").args.where.status,"LEAVE");
});

test("row limits stop oversized exports before returning unbounded results",async()=>{
  const db=new Proxy({}, {get:()=>({findMany:async()=>[
    {id:"s1",studentNumber:"SBA-001",name:"Fictional one",email:"one@example.test",studentStatus:"ACTIVE",isActive:true,createdAt:new Date(),studentProfile:null},
    {id:"s2",studentNumber:"SBA-002",name:"Fictional two",email:"two@example.test",studentStatus:"ACTIVE",isActive:true,createdAt:new Date(),studentProfile:null}
  ]})});
  await assert.rejects(rowsFor(db,"students",{},1),/row total limit/);
});

test("CSV ZIP and multi-sheet XLSX preserve headers, values and formula escaping",async()=>{
  const fields=["studentId","name","amount"];
  const rows=[{studentId:"SBA-001",name:"=HYPERLINK(\"https://bad.test\")",amount:25}];
  const content=csvContent(fields,rows);
  assert.match(content,/studentId,name,amount/); assert.match(content,/SBA-001/); assert.match(content,/\'=HYPERLINK/);
  for(const expression of ["=2+2","+SUM(A1)","@cmd","\t=1+1","-1+2"])assert.equal(escapeSpreadsheetCell(expression),`'${expression}`);
  const zip=csvZipContent({generatedAt:"2026-12-19T00:00:00.000Z",filters:{yearId:"year-demo"},datasets:["Student profiles"]},[{id:"students",fields,rows}]);
  const csvFiles=unzipSync(zip); const csv=strFromU8(csvFiles["students.csv"]);
  assert.equal(csv.split("\r\n")[0],"studentId,name,amount"); assert.match(csv,/SBA-001/); assert.match(csv,/\'=HYPERLINK/);
  assert.match(strFromU8(csvFiles["export-manifest.csv"]),/Student profiles/); assert.match(strFromU8(csvFiles["export-manifest.csv"]),/year-demo/);
  const workbook=await sheetsBlob([{name:"Export Info",rows:[["Generated at","2026-12-19T00:00:00.000Z"]]},{name:"Students",rows:[fields,fields.map(key=>escapeSpreadsheetCell(rows[0][key]))]},{name:"Fee Transactions",rows:[["receipt","netAmount"],["R-1",0]]}]);
  const parts=unzipSync(new Uint8Array(await workbook.arrayBuffer()));
  const xml=strFromU8(parts["xl/worksheets/sheet1.xml"]);
  const workbookXml=strFromU8(parts["xl/workbook.xml"]);
  assert.match(workbookXml,/Export Info/); assert.match(workbookXml,/Students/); assert.match(workbookXml,/Fee Transactions/);
  const studentsXml=strFromU8(parts["xl/worksheets/sheet2.xml"]);
  assert.match(studentsXml,/studentId/); assert.match(studentsXml,/SBA-001/); assert.match(studentsXml,/'=HYPERLINK/); assert.match(xml,/Generated at/);
});

test("fee reversal is excluded from net receipts and fee balance; concessions are applied once",()=>{
  const result=feeBalance(1000,100,[{amount:500,reversal:{reason:"duplicate"}},{amount:300,reversal:null}]);
  assert.deepEqual(result,{netPaid:300,balance:600});
  const row=flatten("fees",{id:"assignment",amount:1000,concession:100,payments:[{amount:500,reversal:{}},{amount:300,reversal:null}],enrollment:{student:{id:"s",studentNumber:"SBA-001",name:"Fictional Student"},year:{name:"Demo"},grade:{name:"Grade 8"}},installment:{plan:{name:"Plan"},label:"Term 1",dueOn:new Date("2026-01-01T00:00:00Z")}});
  assert.equal(row.netPaid,300); assert.equal(row.balance,600);
  const payment=flatten("feeTransactions",{receiptNo:"R-1",amount:500,reversal:{reason:"duplicate",reversedOn:new Date("2026-01-02T00:00:00Z")},assignment:{enrollment:{student:{name:"Fictional Student",studentNumber:"SBA-001"}},installment:{label:"Term 1"}},paidOn:new Date("2026-01-01T00:00:00Z"),mode:"CASH",account:"CASH"});
  assert.equal(payment.entryType,"PAYMENT_REVERSED"); assert.equal(payment.amount,500); assert.equal(payment.netAmount,0);
});

test("export field maps and serialization exclude authentication secrets and internal import payloads",()=>{
  const serialized=JSON.stringify(FIELDS);
  for(const forbidden of ["password","tokenHash","sessionVersion","encryptedRefreshToken","GOOGLE_CLIENT_SECRET","DATABASE_URL"])assert.equal(serialized.includes(forbidden),false);
  const row=flatten("imports",{id:"batch",kind:"STUDENTS",filename:"fictional.xlsx",status:"PREVIEWED",totalRows:1,validRows:0,errorRows:1,committedRows:0,createdAt:new Date(),committedAt:null,rowErrors:[{rowNumber:2,field:"email",message:"Invalid address",password:"must not export"}],plan:{credential:"secret"}});
  assert.match(row.rowErrors,/Invalid address/); assert.equal(row.rowErrors.includes("must not export"),false); assert.equal(Object.hasOwn(row,"plan"),false);
  const student=flatten("students",{id:"s",studentNumber:"SBA-001",name:"Fictional student",email:"student@example.test",password:"hash",passwordHash:"hash",token:"token",session:{secret:"secret"},studentStatus:"ACTIVE",isActive:true,createdAt:new Date(),studentProfile:{guardianName:"Fictional guardian"}});
  for(const forbiddenField of ["password","passwordHash","token","session","secret"])assert.equal(Object.hasOwn(student,forbiddenField),false);
  assert.equal(student.stableStudentId,"SBA-001"); assert.equal(student.guardianName,"Fictional guardian");
});
