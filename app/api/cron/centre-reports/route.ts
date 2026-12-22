import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { indiaDay, dateOnly } from "@/lib/centre/dates";
import { ensureDailyDraft, previousIndiaDay } from "@/lib/centre/automation";

export const dynamic="force-dynamic";
export const maxDuration=60;
function authorized(header:string|null,secret:string){
  const actual=Buffer.from(header||""),expected=Buffer.from("Bearer "+secret);
  return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export async function GET(req:Request){
  const secret=process.env.CRON_SECRET;
  if(process.env.CENTRE_AUTO_REPORTS_ENABLED!=="1"||!secret||!authorized(req.headers.get("authorization"),secret))
    return NextResponse.json({error:"Forbidden"},{status:403,headers:{"Cache-Control":"no-store"}});
  const day=previousIndiaDay(indiaDay()),d=dateOnly(day),db=getPrisma();
  const years=await db.centreAcademicYear.findMany({where:{startsOn:{lte:d},endsOn:{gte:d},enrollments:{some:{startsOn:{lte:d},OR:[{endsOn:null},{endsOn:{gt:d}}]}}},select:{id:true}});
  let created=0;
  for(const year of years){
    const result=await db.$transaction(tx=>ensureDailyDraft(tx,year.id,day),{timeout:55000,maxWait:10000});
    if(result.created)created++;
  }
  return NextResponse.json({day,created},{headers:{"Cache-Control":"no-store"}});
}
