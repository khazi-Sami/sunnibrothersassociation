/* eslint-disable @typescript-eslint/no-unused-vars */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
const schema = z.object({ id: z.string().optional(), requestKey:z.string().uuid().optional(), type: z.enum(["INCOME", "EXPENSE"]), category: z.string().trim().min(2).max(80), amount: z.number().int().positive(), transactionDate: z.string().datetime(), description: z.string().trim().min(2).max(500), reference: z.string().trim().max(160).nullable().optional(), paymentAccount: z.enum(["CASH","BANK","OTHER"]).nullable().optional() });
async function admin() { const user = await getCurrentDatabaseUser(); return user?.role === "ADMIN" ? user : null; }
export async function GET(req: Request) { if (!await admin()) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); const p = new URL(req.url).searchParams; const type = p.get("type"); const category = p.get("category"); const q = p.get("q")?.trim(); const from = p.get("from"); const to = p.get("to"); const transactions = await getPrisma().financeTransaction.findMany({ where: { ...(type === "INCOME" || type === "EXPENSE" ? { type } : {}), ...(category ? { category } : {}), ...(q ? { OR: [{ description: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }] } : {}), ...(from || to ? { transactionDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) }, orderBy: { transactionDate: "desc" } }); return NextResponse.json({ transactions }); }
export async function POST(req: Request) { const actor = await admin(); if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); const parsed = schema.safeParse(await req.json().catch(() => null)); if (!parsed.success) return NextResponse.json({ error: "Invalid transaction" }, { status: 400 }); const { id: _, requestKey, transactionDate, ...data } = parsed.data;
  const db=getPrisma(),sourceKey=requestKey?"manual:"+actor.id+":"+requestKey:undefined;
  const matches=(t:{type:string;category:string;amount:number;transactionDate:Date;description:string;reference:string|null;paymentAccount:string|null})=>
    t.type===data.type&&t.category===data.category&&t.amount===data.amount&&t.transactionDate.getTime()===new Date(transactionDate).getTime()&&t.description===data.description&&(t.reference||"")===(data.reference||"")&&(t.paymentAccount||"")===(data.paymentAccount||"");
  if(sourceKey){
    const old=await db.financeTransaction.findUnique({where:{sourceKey}});
    if(old)return matches(old)?NextResponse.json({transaction:old}):NextResponse.json({error:"Request key already used"},{status:409});
  }
  try{
    const transaction=await db.financeTransaction.create({data:{...data,sourceKey,transactionDate:new Date(transactionDate),createdById:actor.id}});
    return NextResponse.json({transaction},{status:201});
  }catch(error){
    if(sourceKey){
      const old=await db.financeTransaction.findUnique({where:{sourceKey}});
      if(old)return matches(old)?NextResponse.json({transaction:old}):NextResponse.json({error:"Request key already used"},{status:409});
    }
    throw error;
  } }
// Ledger corrections are posted as new entries. Existing entries are immutable.
export async function PATCH() { if (!await admin()) return NextResponse.json({error:"Forbidden"},{status:403}); return NextResponse.json({error:"Ledger entries cannot be overwritten. Post a correcting entry."},{status:409}); }
export async function DELETE() { if (!await admin()) return NextResponse.json({error:"Forbidden"},{status:403}); return NextResponse.json({error:"Ledger entries cannot be deleted."},{status:409}); }
