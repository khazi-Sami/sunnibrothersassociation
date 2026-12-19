import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { CentreError, centreAction } from "@/lib/centre/actions";
import { centreSummary, rosterWhere } from "@/lib/centre/data";
import { dateOnly, indiaDay } from "@/lib/centre/dates";

const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
function failure(error:unknown) {
  if(error instanceof CentreError)return reply({error:error.message},error.status);
  if(error instanceof ZodError)return reply({error:"Invalid request",details:error.issues.map(i=>i.path.join("."))},400);
  if(error instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2003","P2025"].includes(error.code))return reply({error:"Record already exists or is in use"},409);
  if(error instanceof Error && ["Invalid date","Date is outside the academic year"].includes(error.message))return reply({error:error.message},400);
  console.error("Centre request failed",error instanceof Error?error.message:"Unknown error");
  return reply({error:"Unable to complete centre request"},500);
}
export async function GET(req:Request) {
  const actor=await getCurrentDatabaseUser();if(!actor)return reply({error:"Unauthorized"},401);
  const p=new URL(req.url).searchParams,view=p.get("view")||"bootstrap",yearId=p.get("yearId")||"",gradeId=p.get("gradeId")||"";
  const day=p.get("day")||indiaDay(),q=(p.get("q")||"").trim().slice(0,100);
  const db=getPrisma();
  try {
    if(view==="mine"){
      if(actor.role!=="STUDENT")return reply({error:"Forbidden"},403);
      const rows=await db.centreStudentAttendance.findMany({where:{enrollment:{studentId:actor.id}},orderBy:{day:"desc"},take:100,include:{enrollment:{include:{grade:true,year:true}}}});
      return reply({rows});
    }
    if(actor.role!=="ADMIN" && !(actor.role==="TEACHER"&&actor.teacherProfile?.status==="ACTIVE"))return reply({error:"Forbidden"},403);
    if(view==="adminOverview"){
      if(actor.role!=="ADMIN")return reply({error:"Forbidden"},403);
      const selectedDate=dateOnly(day);
      const years=await db.centreAcademicYear.findMany({orderBy:{startsOn:"desc"},select:{id:true,name:true,startsOn:true,endsOn:true}});
      const year=years.find(item=>item.id===yearId)||years.find(item=>selectedDate>=item.startsOn&&selectedDate<=item.endsOn)||years[0]||null;
      const dateInYear=Boolean(year&&selectedDate>=year.startsOn&&selectedDate<=year.endsOn);
      const summary=year&&dateInYear?await centreSummary(db,year.id,day):null;
      return reply({years,yearId:year?.id||"",date:day,dateInYear,summary});
    }
    if(view==="bootstrap"){
      const [years,grades]=await Promise.all([
        db.centreAcademicYear.findMany({orderBy:{startsOn:"desc"}}),
        db.centreGrade.findMany({where:actor.role==="ADMIN"?{}:{staffAssignments:{some:{teacherId:actor.id}}},orderBy:[{sortOrder:"asc"},{name:"asc"}],include:{staffAssignments:{...(actor.role==="ADMIN"?{}:{where:{teacherId:actor.id}}),select:{yearId:true,teacherId:true,teacher:{select:{name:true}}}}}}),
      ]);
      return reply({years,grades,role:actor.role,day:indiaDay()});
    }
    if(view==="register"){
      if(actor.role!=="ADMIN"&&!await db.centreStaffAssignment.findUnique({where:{yearId_gradeId_teacherId:{yearId,gradeId,teacherId:actor.id}}}))return reply({error:"Grade not assigned"},403);
      const d=dateOnly(day);
      const where:Prisma.CentreEnrollmentWhereInput={...rosterWhere(yearId,d,gradeId),...(q?{student:{OR:[{name:{contains:q,mode:"insensitive"}},{studentNumber:{contains:q,mode:"insensitive"}}]}}:{})};
      const [total,rows]=await Promise.all([db.centreEnrollment.count({where}),db.centreEnrollment.findMany({where,orderBy:[{student:{name:"asc"}},{id:"asc"}],skip:Math.max(0,Math.min(100000,Number(p.get("offset"))||0)),take:100,select:{id:true,student:{select:{id:true,name:true,studentNumber:true}},attendance:{where:{day:d},select:{status:true,remarks:true}}}})]);
      return reply({rows,total});
    }
    if(view==="history"){
      if(actor.role!=="ADMIN"&&!await db.centreStaffAssignment.findUnique({where:{yearId_gradeId_teacherId:{yearId,gradeId,teacherId:actor.id}}}))return reply({error:"Grade not assigned"},403);
      const where:Prisma.CentreStudentAttendanceWhereInput={enrollment:{yearId,gradeId,...(p.get("studentId")?{studentId:p.get("studentId")!}:{})},day:{gte:dateOnly(p.get("from")||day),lte:dateOnly(day)}};
      const [total,rows]=await Promise.all([db.centreStudentAttendance.count({where}),db.centreStudentAttendance.findMany({where,orderBy:[{day:"desc"},{id:"asc"}],skip:Math.max(0,Math.min(100000,Number(p.get("offset"))||0)),take:100,include:{enrollment:{select:{student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}}}}}})]);
      return reply({rows,total});
    }
    if(view==="audit"&&actor.role==="TEACHER"){
      const entityId=p.get("id")||"",type=p.get("type");
      const enrollmentId=entityId.split(":")[0];
      const enrollment=type==="studentAttendance"?await db.centreEnrollment.findUnique({where:{id:enrollmentId},select:{yearId:true,gradeId:true}}):null;
      if(!enrollment||!await db.centreStaffAssignment.findUnique({where:{yearId_gradeId_teacherId:{...enrollment,teacherId:actor.id}}}))return reply({error:"Forbidden"},403);
      const rows=await db.centreAudit.findMany({where:{entityType:"studentAttendance",entityId},orderBy:{createdAt:"desc"},take:100});
      return reply({rows});
    }
    if(actor.role!=="ADMIN")return reply({error:"Forbidden"},403);
    if(view==="summary")return reply(await centreSummary(db,yearId,day));
    if(view==="people"){
      const role=p.get("role")==="TEACHER"?"TEACHER":"STUDENT";
      const rows=await db.user.findMany({where:{role,isActive:true,...(role==="STUDENT"?{studentStatus:"ACTIVE"}:{}),...(q?{OR:[{name:{contains:q,mode:"insensitive"}},{studentNumber:{contains:q,mode:"insensitive"}}]}:{})},select:{id:true,name:true,studentNumber:true,role:true},orderBy:{name:"asc"},take:500});
      return reply({rows});
    }
    if(view==="enrollments"){
      const rows=await db.centreEnrollment.findMany({where:{yearId,...(gradeId?{gradeId}:{}),...(q?{student:{name:{contains:q,mode:"insensitive"}}}:{})},take:100,skip:Math.max(0,Math.min(100000,Number(p.get("offset"))||0)),orderBy:[{startsOn:"desc"},{id:"asc"}],include:{student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}}}});
      const total=await db.centreEnrollment.count({where:{yearId,...(gradeId?{gradeId}:{}),...(q?{student:{name:{contains:q,mode:"insensitive"}}}:{})}});
      return reply({rows,total});
    }
    if(view==="staff"){
      const d=dateOnly(day);
      const rows=await db.user.findMany({where:{isActive:true,OR:[{role:"ADMIN"},{role:"TEACHER",teacherProfile:{status:"ACTIVE"}}]},select:{id:true,name:true,role:true,centreStaffAttendance:{where:{day:d}}},orderBy:{name:"asc"},take:500});
      return reply({rows});
    }
    if(view==="staffHistory"){
      const where:Prisma.CentreStaffAttendanceWhereInput={day:{gte:dateOnly(p.get("from")||day),lte:dateOnly(day)}};
      const [total,rows]=await Promise.all([db.centreStaffAttendance.count({where}),db.centreStaffAttendance.findMany({where,include:{staff:{select:{name:true,role:true}}},orderBy:[{day:"desc"},{id:"asc"}],skip:Math.max(0,Math.min(100000,Number(p.get("offset"))||0)),take:100})]);
      return reply({rows,total});
    }
    if(view==="fees"){
      const feeWhere:Prisma.CentreFeeAssignmentWhereInput={enrollment:{yearId,...(gradeId?{gradeId}:{}),...(q?{student:{name:{contains:q,mode:"insensitive"}}}:{})}};
      const [plans,rows,total]=await Promise.all([
        db.centreFeePlan.findMany({where:{yearId},include:{grade:true,installments:{orderBy:{sortOrder:"asc"}}}}),
        db.centreFeeAssignment.findMany({where:feeWhere,include:{enrollment:{include:{student:{select:{name:true,studentNumber:true}},grade:{select:{name:true}}}},installment:true,payments:{include:{reversal:true},orderBy:{paidOn:"desc"}}},orderBy:{id:"asc"},skip:Math.max(0,Math.min(100000,Number(p.get("offset"))||0)),take:100}),
        db.centreFeeAssignment.count({where:feeWhere}),
      ]);
      return reply({plans,rows,total});
    }
    if(view==="receipt"){
      const row=await db.centrePayment.findUnique({where:{id:p.get("id")||""},include:{reversal:true,assignment:{include:{installment:true,enrollment:{include:{student:{select:{name:true,studentNumber:true}},grade:true,year:true}}}}}});
      return row?reply({row}):reply({error:"Receipt not found"},404);
    }
    if(view==="finance"){
      const rows=await db.financeTransaction.findMany({where:{transactionDate:{lt:new Date(dateOnly(day).getTime()+86400000)}},orderBy:{transactionDate:"desc"},take:100,select:{id:true,type:true,category:true,amount:true,transactionDate:true,description:true,paymentAccount:true,sourceKey:true}});
      return reply({rows});
    }
    if(view==="reports"){
      const reportId=p.get("id");
      if(reportId){
        const report=await db.centreReport.findUnique({where:{id:reportId},include:{versions:{orderBy:{version:"desc"}}}});
        return report?reply({report}):reply({error:"Report not found"},404);
      }
      const reports=await db.centreReport.findMany({where:{yearId},orderBy:{day:"desc"},take:366,include:{versions:{select:{version:true,createdAt:true,preparedById:true,publishedAt:true,correctionReason:true},orderBy:{version:"desc"}}}});
      return reply({reports});
    }
    if(view==="audit"){
      const rows=await db.centreAudit.findMany({where:{entityType:p.get("type")||"",entityId:p.get("id")||""},orderBy:{createdAt:"desc"},take:100});
      return reply({rows});
    }
    return reply({error:"Unknown view"},400);
  }catch(error){return failure(error)}
}
export async function POST(req:Request) {
  if(req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Invalid origin"},403);
  const actor=await getCurrentDatabaseUser();if(!actor)return reply({error:"Unauthorized"},401);
  try {
    const body=await req.json().catch(()=>null);
    const result=await getPrisma().$transaction(tx=>centreAction(tx,actor,body),{timeout:30000,maxWait:10000});
    return reply({result});
  }catch(error){return failure(error)}
}
