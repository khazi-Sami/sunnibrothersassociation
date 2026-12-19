"use client";
import { useState } from "react";
import { BarChart3, CalendarCheck, ClipboardList, GraduationCap, Landmark, School, Settings, Users, Wallet } from "lucide-react";
import { Provider, useCentre, useView, Loading, ErrorText, Field, Select, day, type Role, type Bootstrap, type Grade } from "./shared";
import { Overview, Attendance, StaffAttendance } from "./Attendance";
import { Fees, Finance } from "./Finance";
import { Reports } from "./Reports";
import { Setup, MyAttendance } from "./Setup";

const tabs=[["overview","Daily overview",BarChart3],["attendance","Student attendance",CalendarCheck],["staff","Staff attendance",Users],["fees","Fees",Wallet],["finance","Finance",Landmark],["reports","EOD reports",ClipboardList],["setup","Centre setup",Settings]] as const;
function Workspace({role,initialDay,initialTab,initialYearId}:{role:Role;initialDay:string;initialTab?:string;initialYearId?:string}){
  const {notice}=useCentre();
  const allowedTabs=tabs.map(([key])=>key);
  const defaultTab=role==="ADMIN"?"overview":role==="TEACHER"?"attendance":"mine";
  const [tab,setTab]=useState(allowedTabs.includes(initialTab as typeof allowedTabs[number])?initialTab!:defaultTab);
  const [selectedDay,setDay]=useState(initialDay),[yearChoice,setYear]=useState(initialYearId||""),[gradeChoice,setGrade]=useState("");
  const boot=useView<Bootstrap>(role==="STUDENT"?null:"bootstrap");
  if(role==="STUDENT")return <main className="centre"><h1>Centre attendance</h1><MyAttendance/></main>;
  if(!boot.data)return <main className="centre"><ErrorText error={boot.error}/><Loading/></main>;
  const years=boot.data.years,year=years.find(y=>y.id===yearChoice)||years.find(y=>day(y.startsOn)<=selectedDay&&day(y.endsOn)>=selectedDay)||years[0];
  const grades:Grade[]=boot.data.grades.filter(g=>role==="ADMIN"||g.staffAssignments.some(a=>a.yearId===year?.id));
  const grade=grades.find(g=>g.id===gradeChoice)||grades[0];
  const changeYear=(id:string)=>{setYear(id);setGrade("");const y=years.find(y=>y.id===id);if(y&&(selectedDay<day(y.startsOn)||selectedDay>day(y.endsOn)))setDay(day(y.startsOn));};
  const go=(t:string)=>setTab(t);
  return <main className="centre">
    <header className="centre-header"><div className="centre-brand"><GraduationCap size={25}/><div><strong>SunniBrothers Academy</strong><small>Education centre management</small></div></div></header>
    <div className="centre-layout"><nav className="centre-nav" aria-label="Centre management">
      {tabs.filter(([key])=>role==="ADMIN"||key==="attendance").map(([key,label,Icon])=><button key={key} type="button" className={tab===key?"active":""} aria-current={tab===key?"page":undefined} onClick={()=>go(key)}><Icon size={18}/>{label}</button>)}
    </nav><section className="centre-content">
      <div className="centre-heading"><div><p className="centre-eyebrow"><School size={15}/> Education centre</p><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1></div></div>
      <div className="centre-filters">
        <Field label="Academic year"><Select value={year?.id||""} onChange={changeYear} options={years.length?years.map(y=>({value:y.id,label:y.name})):[{value:"",label:"Create a year"}]}/></Field>
        <Field label="Date"><input type="date" value={selectedDay} onChange={e=>setDay(e.target.value)}/></Field>
        {tab==="attendance"&&<Field label="Grade"><Select value={grade?.id||""} onChange={setGrade} options={grades.length?grades.map(g=>({value:g.id,label:g.name})):[{value:"",label:"No assigned grades"}]}/></Field>}
      </div>
      <p className="centre-notice" role="status" aria-live="polite">{notice}</p>
      {tab==="setup"?<Setup yearId={year?.id||""} grades={grades}/>:!year?<p>Create an academic year in Centre setup to begin.</p>:
       tab==="overview"?<Overview yearId={year.id} date={selectedDay} go={go}/>:
       tab==="attendance"?grade?<Attendance yearId={year.id} gradeId={grade.id} date={selectedDay}/>:<p>No grade is assigned to this account.</p>:
       tab==="staff"?<StaffAttendance date={selectedDay}/>:
       tab==="fees"?<Fees yearId={year.id} grades={grades} date={selectedDay}/>:
       tab==="finance"?<Finance yearId={year.id} date={selectedDay}/>:
       tab==="reports"?<Reports yearId={year.id} date={selectedDay}/>:null}
    </section></div>
  </main>;
}
export default function CentreWorkspace(props:{role:Role;initialDay:string;initialTab?:string;initialYearId?:string}){return <Provider><Workspace {...props}/></Provider>}
