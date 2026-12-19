import { requireRole } from "@/lib/roleAccess";
import { getPrisma } from "@/lib/prisma";
import ExportsWorkspace from "./workspace";

export default async function AdminExportsPage(){
  await requireRole("ADMIN");
  const db=getPrisma();
  const [years,grades,courses,students]=await Promise.all([
    db.centreAcademicYear.findMany({orderBy:{startsOn:"desc"},select:{id:true,name:true}}),
    db.centreGrade.findMany({orderBy:{sortOrder:"asc"},select:{id:true,name:true}}),
    db.course.findMany({orderBy:{title:"asc"},select:{id:true,title:true}}),
    db.user.findMany({where:{role:"STUDENT"},orderBy:{name:"asc"},take:500,select:{id:true,name:true,studentNumber:true}}),
  ]);
  return <ExportsWorkspace refs={{years,grades,courses,students:students.map(s=>({id:s.id,label:`${s.studentNumber||"No ID"} · ${s.name||"Student"}`}))}}/>;
}
