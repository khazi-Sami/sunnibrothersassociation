"use client";
import { useState } from "react";
import { useCentre,useView,useDebounced,Loading,ErrorText,Field,Form,Select,Table,Empty,Pager,val,day,type Grade,type Person,type Enrollment,type HistoryRow } from "./shared";

export function Setup({yearId,grades}:{yearId:string;grades:Grade[]}){
  const {mutate}=useCentre();const [grade,setGrade]=useState(""),[student,setStudent]=useState(""),[teacher,setTeacher]=useState(""),[search,setSearch]=useState(""),[offset,setOffset]=useState(0);
  const gradeId=grades.some(g=>g.id===grade)?grade:grades[0]?.id||"";
  const searchTerm=useDebounced(search);
  const people=useView<{rows:Person[]}>("people",{role:"STUDENT",q:searchTerm});
  const teachers=useView<{rows:Person[]}>("people",{role:"TEACHER"});
  const enrollments=useView<{rows:Enrollment[];total:number}>(yearId&&gradeId?"enrollments":null,{yearId,gradeId,offset});
  const [closeId,setCloseId]=useState("");
  return <div className="centre-stack">
    <div className="centre-two">
      <section className="centre-panel"><h2>Academic year</h2><Form submit="Create academic year" onSubmit={f=>mutate("createYear",{name:val(f,"name"),startsOn:val(f,"start"),endsOn:val(f,"end")})}>
        <Field label="Year name"><input name="name" required placeholder="2026–27"/></Field>
        <Field label="Starts on"><input name="start" type="date" required/></Field><Field label="Ends on"><input name="end" type="date" required/></Field>
      </Form></section>
      <section className="centre-panel"><h2>Grade</h2><Form submit="Create grade" onSubmit={f=>mutate("createGrade",{name:val(f,"name"),sortOrder:Number(val(f,"order"))})}>
        <Field label="Grade name"><input name="name" required placeholder="8th Standard"/></Field><Field label="Sort order"><input name="order" type="number" min="0" max="999" defaultValue="8" required/></Field>
      </Form></section>
    </div>
    <section className="centre-panel"><h2>Grade assignments</h2>
      <Field label="Grade"><Select value={gradeId} onChange={v=>{setGrade(v);setOffset(0);setStudent("")}} options={grades.map(g=>({value:g.id,label:g.name}))}/></Field>
      <div className="centre-two"><div><h3>Enroll student</h3>
        <Field label="Find student"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or ID"/></Field>
        <Form submit="Enroll student" disabled={!yearId||!gradeId||!student} onSubmit={async f=>{await mutate("enroll",{yearId,gradeId,studentId:student,startsOn:val(f,"start"),isAdmission:f.get("admission")==="on"});setStudent("")}}>
          <Field label="Student"><Select required value={student} onChange={setStudent} options={[{value:"",label:"Select student"},...(people.data?.rows||[]).map(p=>({value:p.id,label:p.name+" "+(p.studentNumber||"")}))]}/></Field>
          <Field label="Enrollment starts"><input name="start" type="date" required/></Field>
          <label><input name="admission" type="checkbox" defaultChecked/> Count as new admission</label>
        </Form><ErrorText error={people.error}/>
      </div><div><h3>Assign teacher</h3>
        <Form submit="Assign teacher" disabled={!yearId||!gradeId||!teacher} onSubmit={async()=>{await mutate("assignTeacher",{yearId,gradeId,teacherId:teacher});setTeacher("")}}>
          <Field label="Teacher"><Select required value={teacher} onChange={setTeacher} options={[{value:"",label:"Select teacher"},...(teachers.data?.rows||[]).map(p=>({value:p.id,label:p.name}))]}/></Field>
        </Form>
        {(grades.find(g=>g.id===gradeId)?.staffAssignments||[]).filter(a=>a.yearId===yearId).map(a=><div className="centre-line" key={a.teacherId}><span>{a.teacher.name}</span><button onClick={()=>void mutate("removeTeacher",{yearId,gradeId,teacherId:a.teacherId}).catch(()=>{})}>Remove</button></div>)}
      </div></div>
    </section>
    <section className="centre-panel"><h2>Enrollment history</h2>
      {enrollments.loading?<Loading/>:enrollments.error?<ErrorText error={enrollments.error}/>:!enrollments.data?.rows.length?<Empty>No enrollments for this grade.</Empty>:
      <><Table head={["Student","Grade","From","Until","Action"]}>{enrollments.data.rows.map(r=><tr key={r.id}><td>{r.student.name}</td><td>{r.grade.name}</td><td>{day(r.startsOn)}</td><td>{r.endsOn?day(r.endsOn):"Active"}</td><td>{!r.endsOn&&<button onClick={()=>setCloseId(r.id)}>Close</button>}</td></tr>)}</Table>
        <Pager offset={offset} total={enrollments.data.total} onChange={setOffset}/></>}
      {closeId&&<div className="centre-subpanel"><h3>Close enrollment</h3><Form submit="Close enrollment" onSubmit={async f=>{await mutate("closeEnrollment",{enrollmentId:closeId,endsOn:val(f,"end"),reason:val(f,"reason")});setCloseId("")}}>
        <Field label="First day no longer enrolled"><input name="end" type="date" required/></Field><Field label="Reason"><input name="reason" required maxLength={500}/></Field>
      </Form><button onClick={()=>setCloseId("")}>Cancel</button></div>}
    </section>
  </div>;
}
export function MyAttendance(){
  const {data,error,loading}=useView<{rows:HistoryRow[]}>("mine");
  return <section className="centre-panel"><h2>My physical attendance</h2>{loading?<Loading/>:error?<ErrorText error={error}/>:!data?.rows.length?<Empty>No attendance records yet.</Empty>:
    <Table head={["Date","Grade","Status","Remarks"]}>{data.rows.map(r=><tr key={r.id}><td>{day(r.day)}</td><td>{r.enrollment.grade.name}</td><td>{r.status}</td><td>{r.remarks}</td></tr>)}</Table>}</section>;
}
