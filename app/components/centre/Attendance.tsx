"use client";
import { useState } from "react";
import { CalendarDays, ClipboardCheck, GraduationCap, Users, Wallet } from "lucide-react";
import { useCentre,useView,useDebounced,Loading,ErrorText,Field,Table,Empty,Pager,type Summary,type RegisterRow,type HistoryRow,type StaffRow } from "./shared";
import { download,rupees } from "@/lib/centre/export";

export function Overview({yearId,date,go}:{yearId:string;date:string;go:(t:string)=>void}){
  const {data,error,loading}=useView<Summary>("summary",{yearId,day:date});
  if(loading)return <Loading/>;if(error)return <ErrorText error={error}/>;if(!data)return null;
  const t=data.totals;
  const groupedFees=Object.values(data.fees.reduce<Record<string,{label:string;paid:number;partial:number;pending:number;outstanding:number}>>((a,f)=>{
    const row=a[f.label]||{label:f.label,paid:0,partial:0,pending:0,outstanding:0};
    row.paid+=f.paid;row.partial+=f.partial;row.pending+=f.pending;row.outstanding+=f.outstanding;a[f.label]=row;return a;
  },{}));
  const cards=[[GraduationCap,"Active students",String(t.total),"Across all grades"],[ClipboardCheck,"Present / late",String(t.PRESENT+t.LATE),t.percentage+"% attendance"],[Users,"Absent",String(t.ABSENT),t.UNMARKED+" unmarked · "+t.EXCUSED+" excused"],[Wallet,"Fees received",rupees(data.receipts.daily),"Today"]] as const;
  return <div className="centre-stack">
    <div className="centre-cards">{cards.map(([Icon,label,value,sub])=><article className="centre-card" key={label}><Icon size={20}/><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>)}</div>
    <section className="centre-panel"><div className="centre-panel-title"><h2>Grade-wise attendance</h2><button onClick={()=>go("attendance")}>Open register</button></div>
      {!data.grades.length?<Empty>No active enrollments on this date.</Empty>:data.grades.map(g=><div className="centre-grade" key={g.id}>
        <div><b>{g.name}</b><span>{g.PRESENT+g.LATE}/{g.total} present</span></div>
        <div className="centre-bar" aria-label={g.percentage+" percent attendance"}><i style={{width:g.percentage+"%"}}/></div>
        <small>{g.ABSENT} absent · {g.LATE} late · {g.EXCUSED} excused · {g.UNMARKED} unmarked</small></div>)}
      <p className="centre-muted">Attendance percentage includes present and late students. Unmarked students remain unmarked.</p>
    </section>
    <div className="centre-two">
      <section className="centre-panel"><div className="centre-panel-title"><h2>Fee installments</h2><button onClick={()=>go("fees")}>Manage fees</button></div>
        {groupedFees.length?groupedFees.map(f=><div className="centre-line" key={f.label}><b>{f.label}</b><span>{f.paid} paid · {f.partial} partial · {f.pending} pending</span><small>{rupees(f.outstanding)} outstanding</small></div>):<Empty>No fee assignments.</Empty>}
        <p>Monthly {rupees(data.receipts.monthly)} · Year {rupees(data.receipts.yearly)}</p>
      </section>
      <section className="centre-panel"><div className="centre-panel-title"><h2>Daily operations</h2><button onClick={()=>go("staff")}>Staff register</button></div>
        <div className="centre-line"><span>New admissions</span><b>{data.admissions}</b></div>
        <div className="centre-line"><span>Staff attendance</span><b>{data.staff.PRESENT+data.staff.LATE} present</b></div>
        <p className="centre-muted">{data.staff.ABSENT} absent · {data.staff.LEAVE} on leave · {data.staff.HOLIDAY} holiday · {data.staff.UNMARKED} unmarked</p>
        <div className="centre-line"><span>Income / expenses</span><b>{rupees(data.finance.income)} / {rupees(data.finance.expenses)}</b></div>
        <div className="centre-line"><span>Available funds</span><b>{data.finance.available===null?"Unverified":rupees(data.finance.available)}</b></div>
      </section>
    </div>
    <div className="centre-actions"><button className="centre-primary" onClick={()=>go("attendance")}><CalendarDays size={17}/> Mark attendance</button><button onClick={()=>go("fees")}>Collect fees</button><button onClick={()=>go("reports")}>Generate EOD report</button></div>
  </div>;
}

const statuses=["UNMARKED","PRESENT","ABSENT","LATE","EXCUSED"];
const labels:Record<string,string>={UNMARKED:"Unmarked",PRESENT:"Present",ABSENT:"Absent",LATE:"Late",EXCUSED:"Excused",LEAVE:"Leave",HOLIDAY:"Holiday"};
type Draft={status:string;remarks:string};
type AuditRow={id:string;action:string;createdAt:string;actorId:string;reason:string|null;before:{status?:string}|null;after:{status?:string}|null};
function AttendanceAudit({entityId,close}:{entityId:string;close:()=>void}){
  const {data,error,loading}=useView<{rows:AuditRow[]}>(entityId?"audit":null,{type:"studentAttendance",id:entityId});
  return <section className="centre-subpanel"><div className="centre-panel-title"><h3>Correction history</h3><button onClick={close}>Close history</button></div>
    {loading?<Loading/>:error?<ErrorText error={error}/>:!data?.rows.length?<Empty>No recorded changes.</Empty>:
      data.rows.map(r=><div className="centre-line" key={r.id}><span>{new Date(r.createdAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</span><b>{r.before?.status||"Unmarked"} → {r.after?.status||"Updated"}</b><small>{r.reason||"No reason entered"}</small></div>)}
  </section>;
}
export function Attendance({yearId,gradeId,date}:{yearId:string;gradeId:string;date:string}){
  const {mutate,busy,api}=useCentre();const [auditId,setAuditId]=useState("");const [historyStudent,setHistoryStudent]=useState(""),[historyOffset,setHistoryOffset]=useState(0);const [query,setQuery]=useState(""),[offset,setOffset]=useState(0),[history,setHistory]=useState(false),[from,setFrom]=useState(date.slice(0,7)+"-01");
  const [edits,setEdits]=useState<Record<string,Draft>>({}),[reason,setReason]=useState("");
  const search=useDebounced(query);
  const register=useView<{rows:RegisterRow[];total:number}>(history?null:"register",{yearId,gradeId,day:date,q:search,offset});
  const hist=useView<{rows:HistoryRow[];total:number}>(history?"history":null,{yearId,gradeId,day:date,from,studentId:historyStudent,offset:historyOffset});
  const key=yearId+gradeId+date;
  // Drafts are scoped to the selected register and page.
  const draftKey=key+":"+offset+":"+query;
  const get=(r:RegisterRow)=>edits[draftKey+":"+r.id]||{status:r.attendance[0]?.status||"UNMARKED",remarks:r.attendance[0]?.remarks||""};
  const change=(r:RegisterRow,v:Draft)=>setEdits(old=>({...old,[draftKey+":"+r.id]:v}));
  const rows=register.data?.rows||[];
  async function save(){
    const changes=rows.filter(r=>edits[draftKey+":"+r.id]).map(r=>({enrollmentId:r.id,...get(r)}));
    if(!changes.length)return;
    try{await mutate("studentAttendance",{yearId,gradeId,day:date,rows:changes,reason});setEdits(old=>{const next={...old};rows.forEach(r=>delete next[draftKey+":"+r.id]);return next});setReason("")}catch{}
  }
  async function exportHistory(){
    if(!hist.data)return;
    const rows:HistoryRow[]=[];let at=0,total=1;
    while(at<total){const page=await api<{rows:HistoryRow[];total:number}>("history",{yearId,gradeId,day:date,from,studentId:historyStudent,offset:at});rows.push(...page.rows);total=page.total;at+=100}
    const {attendanceWorkbook}=await import("@/lib/centre/attendance-export");
    download(await attendanceWorkbook(rows.map(r=>[r.day.slice(0,10),r.enrollment.student.name,r.enrollment.student.studentNumber||"",r.enrollment.grade.name,r.status,r.remarks||""])),"student-attendance.xlsx");
  }
  return <section className="centre-panel">
    <div className="centre-panel-title"><h2>Daily attendance register</h2><button onClick={()=>{setHistory(!history);setHistoryStudent("");setHistoryOffset(0)}}>{history?"Daily register":"Monthly history"}</button></div>
    {history?<><Field label="From date"><input type="date" value={from} max={date} onChange={e=>{setFrom(e.target.value);setHistoryOffset(0)}}/></Field>
      {historyStudent&&<button onClick={()=>{setHistoryStudent("");setHistoryOffset(0)}}>Show all students</button>}
      {hist.loading?<Loading/>:hist.error?<ErrorText error={hist.error}/>:<><button onClick={()=>void exportHistory()}>Export Excel</button>
      <Table head={["Date","Student","Grade","Status","Remarks"]}>{hist.data?.rows.map(r=><tr key={r.id}><td>{r.day.slice(0,10)}</td><td>{r.enrollment.student.name}</td><td>{r.enrollment.grade.name}</td><td>{labels[r.status]}</td><td>{r.remarks}</td></tr>)}</Table><Pager offset={historyOffset} total={hist.data?.total||0} onChange={setHistoryOffset}/></>}</>:
      <>
        <div className="centre-actions"><Field label="Search students"><input value={query} placeholder="Name or student ID" onChange={e=>{setQuery(e.target.value);setOffset(0)}}/></Field>
        <button disabled={!rows.length||busy} onClick={()=>setEdits(old=>({...old,...Object.fromEntries(rows.map(r=>[draftKey+":"+r.id,{...get(r),status:"PRESENT"}]))}))}>Mark page present</button></div>
        {register.loading?<Loading/>:register.error?<ErrorText error={register.error}/>:!rows.length?<Empty>No students match this register.</Empty>:<>
          <div className="centre-register">{rows.map(r=><div className="centre-register-row" key={r.id}><div><b>{r.student.name}</b><small>{r.student.studentNumber||"No student ID"}</small><div className="centre-inline"><button onClick={()=>{setHistoryStudent(r.student.id);setHistoryOffset(0);setHistory(true)}}>History</button><button onClick={()=>setAuditId(r.id+":"+date)}>Changes</button></div></div>
            <div className="centre-statuses" role="group" aria-label={"Attendance for "+r.student.name}>{statuses.map(s=><button key={s} type="button" aria-pressed={get(r).status===s} className={get(r).status===s?"chosen "+s.toLowerCase():""} onClick={()=>change(r,{...get(r),status:s})}>{labels[s]}</button>)}</div></div>)}</div>
          <Pager offset={offset} total={register.data?.total||0} onChange={setOffset}/>
          <Field label="Correction reason or remarks (optional)"><input value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/></Field>
          <button className="centre-primary" disabled={busy||!rows.some(r=>edits[draftKey+":"+r.id])} onClick={()=>void save()}>{busy?"Saving…":"Save attendance"}</button>
        </>}
      </>}
    {auditId&&<AttendanceAudit key={auditId} entityId={auditId} close={()=>setAuditId("")}/>}
  </section>;
}

function timeIndia(value?:string|null){return value?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value)):""}
export function StaffAttendance({date}:{date:string}){
  const {mutate,busy,api}=useCentre();const [historyOffset,setHistoryOffset]=useState(0);const [history,setHistory]=useState(false),[from,setFrom]=useState(date.slice(0,7)+"-01");
  const [edits,setEdits]=useState<Record<string,{status:string;checkIn:string;checkOut:string;remarks:string}>>({});
  const register=useView<{rows:StaffRow[]}>(history?null:"staff",{day:date});
  const hist=useView<{rows:{id:string;day:string;status:string;remarks:string|null;staff:{name:string}}[];total:number}>(history?"staffHistory":null,{day:date,from,offset:historyOffset});
  const rows=register.data?.rows||[];
  const get=(r:StaffRow)=>edits[date+":"+r.id]||{status:r.centreStaffAttendance[0]?.status||"UNMARKED",checkIn:timeIndia(r.centreStaffAttendance[0]?.checkIn),checkOut:timeIndia(r.centreStaffAttendance[0]?.checkOut),remarks:r.centreStaffAttendance[0]?.remarks||""};
  const change=(r:StaffRow,v:ReturnType<typeof get>)=>setEdits(old=>({...old,[date+":"+r.id]:v}));
  async function save(){
    const changes=rows.filter(r=>edits[date+":"+r.id]).map(r=>{const v=get(r);return {staffId:r.id,status:v.status,remarks:v.remarks,checkIn:v.checkIn?date+"T"+v.checkIn+":00+05:30":null,checkOut:v.checkOut?date+"T"+v.checkOut+":00+05:30":null}});
    if(!changes.length)return;
    try{await mutate("staffAttendance",{day:date,rows:changes});setEdits(old=>{const n={...old};rows.forEach(r=>delete n[date+":"+r.id]);return n})}catch{}
  }
  async function exportHist(){
    if(!hist.data)return;
    const all:typeof hist.data.rows=[];let at=0,total=1;
    while(at<total){const page=await api<{rows:typeof all;total:number}>("staffHistory",{day:date,from,offset:at});all.push(...page.rows);total=page.total;at+=100}
    const {attendanceWorkbook}=await import("@/lib/centre/attendance-export");
    download(await attendanceWorkbook(all.map(r=>[r.day.slice(0,10),r.staff.name,r.status,r.remarks||""]),["Date","Staff","Status","Remarks"]),"staff-attendance.xlsx");
  }
  return <section className="centre-panel"><div className="centre-panel-title"><h2>Staff attendance</h2><button onClick={()=>{setHistory(!history);setHistoryOffset(0)}}>{history?"Daily register":"Monthly history"}</button></div>
    {history?<><Field label="From date"><input type="date" value={from} max={date} onChange={e=>{setFrom(e.target.value);setHistoryOffset(0)}}/></Field>{hist.loading?<Loading/>:hist.error?<ErrorText error={hist.error}/>:<>
      <button onClick={()=>void exportHist()}>Export Excel</button><Table head={["Date","Staff","Status","Remarks"]}>{hist.data?.rows.map(r=><tr key={r.id}><td>{r.day.slice(0,10)}</td><td>{r.staff.name}</td><td>{labels[r.status]}</td><td>{r.remarks}</td></tr>)}</Table><Pager offset={historyOffset} total={hist.data?.total||0} onChange={setHistoryOffset}/></>}</>:
    register.loading?<Loading/>:register.error?<ErrorText error={register.error}/>:<>
      {rows.map(r=><div className="centre-staff-row" key={r.id}><b>{r.name}</b><small>{r.role}</small>
        <Field label="Status"><select value={get(r).status} onChange={e=>change(r,{...get(r),status:e.target.value})}>{["UNMARKED","PRESENT","ABSENT","LATE","LEAVE","HOLIDAY"].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></Field>
        {(["checkIn","checkOut"] as const).map(k=><Field key={k} label={k==="checkIn"?"Check in":"Check out"}><input type="time" value={get(r)[k]} onChange={e=>change(r,{...get(r),[k]:e.target.value})}/></Field>)}
        <Field label="Remarks"><input value={get(r).remarks} onChange={e=>change(r,{...get(r),remarks:e.target.value})}/></Field></div>)}
      <button className="centre-primary" disabled={busy||!rows.some(r=>edits[date+":"+r.id])} onClick={()=>void save()}>{busy?"Saving…":"Save staff attendance"}</button>
    </>}
  </section>;
}
