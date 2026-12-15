import type { Prisma } from "@prisma/client";
import { indiaBounds, isoDay, monthStart } from "./dates";

export function rosterWhere(yearId: string, day: Date, gradeId?: string): Prisma.CentreEnrollmentWhereInput {
  return {yearId,...(gradeId?{gradeId}:{}),startsOn:{lte:day},OR:[{endsOn:null},{endsOn:{gt:day}}]};
}

type Db = Prisma.TransactionClient;
export async function centreQueries<T extends (()=>unknown)[]>(tasks:[...T],serial=false):Promise<{[K in keyof T]:Awaited<ReturnType<T[K]>>}>{
  type Results={[K in keyof T]:Awaited<ReturnType<T[K]>>};
  if(!serial)return Promise.all(tasks.map(task=>task())) as Promise<Results>;
  const results:unknown[]=[];
  for(const task of tasks)results.push(await task());
  return results as Results;
}
export async function centreSummary(db: Db, yearId: string, dayString: string, serial=false) {
  const {start,end,date}=indiaBounds(dayString);
  const year=await db.centreAcademicYear.findUnique({where:{id:yearId}});
  if(!year || date<year.startsOn || date>year.endsOn) throw new Error("Date is outside the academic year");
  const month=indiaBounds(monthStart(dayString)).start;
  const yearStart=indiaBounds(isoDay(year.startsOn)).start;
  const roster=rosterWhere(yearId,date);
  const [strength,attendance,staff,staffTotal,admissions,fees,receipts,finance,opening]=await centreQueries([
    ()=>db.centreEnrollment.groupBy({by:["gradeId"],where:roster,_count:{_all:true}}),
    ()=>db.$queryRaw<{gradeId:string;status:"PRESENT"|"ABSENT"|"LATE"|"EXCUSED"|"UNMARKED";count:bigint}[]>`
      SELECT e."gradeId",a.status,COUNT(*) AS count FROM "CentreStudentAttendance" a
      JOIN "CentreEnrollment" e ON e.id=a."enrollmentId"
      WHERE a.day=${date} AND e."yearId"=${yearId} AND e."startsOn" <= ${date} AND (e."endsOn" IS NULL OR e."endsOn" > ${date})
      GROUP BY e."gradeId",a.status
    `,
    ()=>db.centreStaffAttendance.groupBy({by:["status"],where:{day:date,staff:{isActive:true,OR:[{role:"ADMIN"},{role:"TEACHER",teacherProfile:{status:"ACTIVE"}}]}},_count:{_all:true}}),
    ()=>db.user.count({where:{isActive:true,OR:[{role:"ADMIN"},{role:"TEACHER",teacherProfile:{status:"ACTIVE"}}]}}),
    ()=>db.centreEnrollment.groupBy({by:["gradeId"],where:{yearId,startsOn:date,isAdmission:true},_count:{_all:true}}),
    ()=>db.$queryRaw<{installmentId:string;label:string;gradeId:string;paid:bigint;partial:bigint;pending:bigint;outstanding:bigint}[]>`
      WITH balances AS (
        SELECT a.id,a."installmentId",p."gradeId",i.label,a.amount-COALESCE(con.amount,0) AS due,
          COALESCE(SUM(CASE WHEN pay."paidOn" <= ${date} AND (rev.id IS NULL OR rev."reversedOn" > ${date}) THEN pay.amount ELSE 0 END),0) AS received
        FROM "CentreFeeAssignment" a JOIN "CentreEnrollment" e ON e.id=a."enrollmentId"
        JOIN "CentreInstallment" i ON i.id=a."installmentId" JOIN "CentreFeePlan" p ON p.id=i."planId"
        LEFT JOIN LATERAL (SELECT c.amount FROM "CentreConcession" c WHERE c."assignmentId"=a.id AND c."effectiveOn" <= ${date} ORDER BY c."effectiveOn" DESC,c.revision DESC LIMIT 1) con ON true
        LEFT JOIN "CentrePayment" pay ON pay."assignmentId"=a.id
        LEFT JOIN "CentrePaymentReversal" rev ON rev."paymentId"=pay.id
        WHERE e."yearId"=${yearId} AND e."startsOn" <= ${date} AND (e."endsOn" IS NULL OR e."endsOn" > ${date})
        GROUP BY a.id,p."gradeId",i.label,con.amount
      ) SELECT "installmentId",label,"gradeId",
        COUNT(*) FILTER (WHERE received >= due) AS paid,
        COUNT(*) FILTER (WHERE received > 0 AND received < due) AS partial,
        COUNT(*) FILTER (WHERE received = 0 AND due > 0) AS pending,
        COALESCE(SUM(GREATEST(due-received,0)),0) AS outstanding
      FROM balances GROUP BY "installmentId",label,"gradeId" ORDER BY label
    `,
    ()=>db.$queryRaw<{daily:bigint;monthly:bigint;yearly:bigint}[]>`
      SELECT
        COALESCE(SUM(CASE WHEN d >= ${start} THEN amount ELSE 0 END),0) AS daily,
        COALESCE(SUM(CASE WHEN d >= ${month} THEN amount ELSE 0 END),0) AS monthly,
        COALESCE(SUM(CASE WHEN d >= ${yearStart} THEN amount ELSE 0 END),0) AS yearly
      FROM (
        SELECT p."paidOn" AS d,p.amount FROM "CentrePayment" p
        JOIN "CentreFeeAssignment" a ON a.id=p."assignmentId" JOIN "CentreEnrollment" e ON e.id=a."enrollmentId" WHERE e."yearId"=${yearId}
        UNION ALL
        SELECT r."reversedOn" AS d,-p.amount FROM "CentrePaymentReversal" r JOIN "CentrePayment" p ON p.id=r."paymentId"
        JOIN "CentreFeeAssignment" a ON a.id=p."assignmentId" JOIN "CentreEnrollment" e ON e.id=a."enrollmentId" WHERE e."yearId"=${yearId}
      ) x WHERE d <= ${date} AND d >= ${year.startsOn}
    `,
    ()=>db.financeTransaction.groupBy({by:["type"],where:{transactionDate:{gte:start,lt:end}},_sum:{amount:true}}),
    ()=>db.centreOpeningBalance.findMany({where:{effectiveOn:{lte:date}},orderBy:{effectiveOn:"desc"},distinct:["account"]}),
  ],serial);
  const gradeIds=strength.map(x=>x.gradeId);
  const grades=await db.centreGrade.findMany({where:{id:{in:gradeIds}},orderBy:[{sortOrder:"asc"},{name:"asc"}]});
  const byGrade=grades.map(g=>{
    const total=strength.find(s=>s.gradeId===g.id)?._count._all||0;
    const c={PRESENT:0,ABSENT:0,LATE:0,EXCUSED:0,UNMARKED:0};
    for(const row of attendance) if(row.gradeId===g.id) c[row.status]+=Number(row.count);
    c.UNMARKED+=Math.max(0,total-Object.values(c).reduce((a,b)=>a+b,0));
    return {id:g.id,name:g.name,total,...c,percentage:total?Math.round((c.PRESENT+c.LATE)*1000/total)/10:0};
  });
  const totals=byGrade.reduce((a,g)=>({total:a.total+g.total,PRESENT:a.PRESENT+g.PRESENT,ABSENT:a.ABSENT+g.ABSENT,LATE:a.LATE+g.LATE,EXCUSED:a.EXCUSED+g.EXCUSED,UNMARKED:a.UNMARKED+g.UNMARKED}),{total:0,PRESENT:0,ABSENT:0,LATE:0,EXCUSED:0,UNMARKED:0});
  const staffCounts={PRESENT:0,ABSENT:0,LATE:0,LEAVE:0,HOLIDAY:0,UNMARKED:0};
  for(const s of staff) staffCounts[s.status]+=s._count._all;
  staffCounts.UNMARKED+=Math.max(0,staffTotal-staff.reduce((n,s)=>n+s._count._all,0));
  const balances:Record<string,number|null>={TOTAL:null,CASH:null,BANK:null,OTHER:null};
  for(const balance of opening){
    const start=indiaBounds(isoDay(balance.effectiveOn)).start;
    const ledger=await db.financeTransaction.groupBy({by:["type","paymentAccount"],where:{transactionDate:{gte:start,lt:end}},_sum:{amount:true}});
    if(balance.account!=="TOTAL"&&ledger.some(l=>!l.paymentAccount)){balances[balance.account]=null;continue}
    balances[balance.account]=balance.amount+ledger.filter(l=>balance.account==="TOTAL"||l.paymentAccount===balance.account).reduce((n,l)=>n+(l.type==="INCOME"?1:-1)*(l._sum.amount||0),0);
  }
  const totalOpening=opening.find(o=>o.account==="TOTAL");
  return {day:dayString,yearId,yearName:year.name,grades:byGrade,totals:{...totals,percentage:totals.total?Math.round((totals.PRESENT+totals.LATE)*1000/totals.total)/10:0},
    staff:staffCounts,admissions:admissions.reduce((n,a)=>n+a._count._all,0),
    fees:fees.map(f=>({...f,paid:Number(f.paid),partial:Number(f.partial),pending:Number(f.pending),outstanding:Number(f.outstanding)})),
    receipts:{daily:Number(receipts[0]?.daily||0),monthly:Number(receipts[0]?.monthly||0),yearly:Number(receipts[0]?.yearly||0)},
    finance:{income:finance.find(f=>f.type==="INCOME")?._sum.amount||0,expenses:finance.find(f=>f.type==="EXPENSE")?._sum.amount||0,opening:totalOpening?.amount??null,available:balances.TOTAL,accounts:balances}};
}
export type CentreSummary = Awaited<ReturnType<typeof centreSummary>>;
