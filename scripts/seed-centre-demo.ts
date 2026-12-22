import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcrypt";
import { centreAction } from "../lib/centre/actions";
import { indiaDay } from "../lib/centre/dates";

const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname)&&url.pathname.endsWith("_demo");
const preview=process.env.CENTRE_SEED_PREVIEW==="1"&&["ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech","ep-restless-mouse-biyjl3zv-pooler.c-5.ap-southeast-1.aws.neon.tech"].includes(url.hostname)&&url.pathname==="/neondb";
if(process.env.VERCEL||(!local&&!preview)||process.env.CENTRE_SEED!=="1")throw new Error("Explicit isolated demo seed required");
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.toString(),max:6})});
const today=indiaDay(),year=today.slice(0,4),name="SunniBrothers Centre Demo "+year;
const action=(actor:{id:string;role:string},body:unknown)=>db.$transaction(tx=>centreAction(tx,actor,body),{timeout:60000,maxWait:30000});
function key(s:string){const h=createHash("sha256").update(s).digest("hex").slice(0,32).split("");h[12]="4";h[16]="8";const a=h.join("");return [a.slice(0,8),a.slice(8,12),a.slice(12,16),a.slice(16,20),a.slice(20)].join("-")}
async function main(){
  const accounts: {role:string;email:string}[]=process.env.CENTRE_DEMO_ACCOUNT_FILE?JSON.parse(readFileSync(process.env.CENTRE_DEMO_ACCOUNT_FILE,"utf8")).credentials:
    [{role:"ADMIN",email:"admin1@example.test"},{role:"TEACHER",email:"teacher1@example.test"},{role:"TEACHER",email:"teacher2@example.test"},...Array.from({length:5},(_,i)=>({role:"STUDENT",email:"student"+(i+1)+"@example.test"}))];
  const existing=await db.user.findMany({where:{email:{in:accounts.map(a=>a.email)}},select:{id:true,email:true,role:true,isActive:true,studentStatus:true,teacherProfile:{select:{status:true}}}});
  const get=(role:string)=>accounts.filter(a=>a.role===role).map(a=>{const u=existing.find(x=>x.email===a.email&&x.role===role&&x.isActive);if(!u||(role==="STUDENT"&&u.studentStatus!=="ACTIVE")||(role==="TEACHER"&&u.teacherProfile?.status!=="ACTIVE"))throw new Error("Verified demo account missing");return u});
  const admins=get("ADMIN"),teachers=get("TEACHER"),students=get("STUDENT");
  if(!admins.length||!teachers.length||students.length<5)throw new Error("Demo accounts incomplete");
  const actor={id:admins[0].id,role:"ADMIN"};
  let y=await db.centreAcademicYear.findUnique({where:{name}});
  if(y&&await db.centreReport.findUnique({where:{yearId_day:{yearId:y.id,day:new Date(today)}}})){console.log("Centre demo already seeded");return}
  if(!y)y=await db.centreAcademicYear.create({data:{name,startsOn:new Date(year+"-01-01"),endsOn:new Date(year+"-12-31")}});
  const grades:{id:string}[]=[];
  for(const [i,label] of ["8th Standard (Demo)","9th Standard (Demo)","10th Standard (Demo)"].entries()){
    const g=await db.centreGrade.upsert({where:{name:label},create:{name:label,sortOrder:i+8},update:{}});grades.push(g);
    await action(actor,{action:"assignTeacher",yearId:y.id,gradeId:g.id,teacherId:teachers[i%teachers.length].id});
  }
  const hash=await bcrypt.hash(randomBytes(32).toString("hex"),12);
  const synthetic=Array.from({length:44},(_,i)=>({id:"sba-centre-demo-student-"+(i+6),email:"centre-demo-"+String(i+6).padStart(3,"0")+"@example.test",name:"Centre Demo Student "+String(i+6).padStart(2,"0"),role:"STUDENT" as const,password:hash}));
  await db.user.createMany({data:synthetic,skipDuplicates:true});
  const ids=[...students.slice(0,5).map(s=>s.id),...synthetic.map(s=>s.id)];
  const existingSynthetic=await db.user.findMany({where:{id:{in:synthetic.map(s=>s.id)}},select:{id:true,email:true,role:true}});
  if(existingSynthetic.length!==44||existingSynthetic.some(s=>s.role!=="STUDENT"||synthetic.find(x=>x.id===s.id)?.email!==s.email))throw new Error("Demo identity collision");
  let offset=0;
  for(let i=0;i<grades.length;i++){
    const count=[15,16,18][i],group=ids.slice(offset,offset+count);
    const existingEnroll=await db.centreEnrollment.findMany({where:{yearId:y.id,studentId:{in:group}}});
    const enrolled=new Set(existingEnroll.map(e=>e.studentId));
    await db.centreEnrollment.createMany({data:group.filter(id=>!enrolled.has(id)).map(studentId=>({yearId:y!.id,gradeId:grades[i].id,studentId,startsOn:new Date(year+"-01-01"),isAdmission:false})),skipDuplicates:true});
    const rows=await db.centreEnrollment.findMany({where:{yearId:y.id,studentId:{in:group}}});
    const byStudent=new Map(rows.map(r=>[r.studentId,r.id]));
    await action(actor,{action:"studentAttendance",yearId:y.id,gradeId:grades[i].id,day:today,rows:group.map((id,j)=>({enrollmentId:byStudent.get(id),status:offset+j<25?"PRESENT":"ABSENT"}))});
    const plan=await db.centreFeePlan.findUnique({where:{yearId_gradeId:{yearId:y.id,gradeId:grades[i].id}}});
    const planId=plan?.id||(await action(actor,{action:"createPlan",yearId:y.id,gradeId:grades[i].id,name:"Demo annual fees",installments:[{label:"First installment",dueOn:year+"-01-01",amount:1000},{label:"Second installment",dueOn:year+"-06-01",amount:1000}]}) as {id:string}).id;
    await action(actor,{action:"assignFees",planId,enrollmentIds:rows.map(r=>r.id)});
    const assignments=await db.centreFeeAssignment.findMany({where:{enrollmentId:{in:rows.map(r=>r.id)}},include:{installment:true}});
    const payments:unknown[]=[];
    for(let j=0;j<group.length;j++){
      const enrollmentId=byStudent.get(group[j]);
      for(const a of assignments.filter(a=>a.enrollmentId===enrollmentId)){
        const first=a.installment.sortOrder===0,position=offset+j;
        if(!first&&position>=21)continue;
        payments.push({action:"payment",assignmentId:a.id,requestKey:key("centre-demo:"+a.id),amount:first||position<19?1000:400,mode:"CASH",account:"CASH",paidOn:today,reference:"Fictional demo receipt"});
      }
    }
    for(let n=0;n<payments.length;n+=5)await Promise.all(payments.slice(n,n+5).map(p=>action(actor,p)));
    offset+=count;
  }
  await action(actor,{action:"staffAttendance",day:today,rows:[...admins,...teachers].map(s=>({staffId:s.id,status:"PRESENT"}))});
  await action(actor,{action:"generateReport",yearId:y.id,day:today,remarks:"Fictional demonstration records."});
  console.log("Fictional centre demo seeded: 49 students, 3 grades");
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Seed failed");process.exitCode=1}).finally(()=>db.$disconnect());
