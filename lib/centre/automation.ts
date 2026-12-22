import type { Prisma } from "@prisma/client";
import { centreAction } from "./actions";
import { dateOnly } from "./dates";

export function previousIndiaDay(today:string){
  const d=dateOnly(today);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);
}

// The same lock protects manual generation and scheduled generation.
export async function ensureDailyDraft(tx:Prisma.TransactionClient,yearId:string,day:string,actor={id:"SYSTEM",role:"ADMIN"}){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"centre-report:"+yearId+":"+day}, 918273))`;
  const existing=await tx.centreReport.findUnique({where:{yearId_day:{yearId,day:dateOnly(day)}}});
  if(existing)return {created:false,id:existing.id};
  const report=await centreAction(tx,actor,{action:"generateReport",yearId,day,remarks:"Automatically generated draft. Review before publishing."}) as {id:string};
  return {created:true,id:report.id};
}
