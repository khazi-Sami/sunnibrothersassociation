"use client";
import { useState } from "react";
import { useCentre,useView,Loading,ErrorText,Field,Form,Table,Empty,val,day,type Report } from "./shared";
import { download,reportPdf,workbookBlob,whatsappText,rupees,type Snapshot } from "@/lib/centre/export";

function ReportPreview({snapshot:s}:{snapshot:Snapshot}){
  return <article className="centre-print-report centre-panel"><div className="centre-report-head"><strong>SunniBrothers Academy</strong><h2>Daily EOD report</h2><p>{s.preparedFor} · {s.summary.yearName}</p></div>
    <h3>Student strength and attendance</h3><Table head={["Grade","Students","Present","Late","Absent","Excused","Unmarked"]}>{s.summary.grades.map(g=><tr key={g.id}><td>{g.name}</td><td>{g.total}</td><td>{g.PRESENT}</td><td>{g.LATE}</td><td>{g.ABSENT}</td><td>{g.EXCUSED}</td><td>{g.UNMARKED}</td></tr>)}</Table>
    <p>Students {s.summary.totals.total} · Attendance {s.summary.totals.percentage}% · Admissions {s.summary.admissions}</p>
    <h3>Fee installments</h3>{s.summary.fees.map((f,i)=><p key={i}>{f.label} · {f.paid} paid · {f.partial} partial · {f.pending} pending · {rupees(f.outstanding)} outstanding</p>)}
    <h3>Collections and funds</h3><p>Daily {rupees(s.summary.receipts.daily)} · Monthly {rupees(s.summary.receipts.monthly)} · Academic year {rupees(s.summary.receipts.yearly)}</p>
    <p>Income {rupees(s.summary.finance.income)} · Expenses {rupees(s.summary.finance.expenses)} · Available {s.summary.finance.available===null?"Unverified":rupees(s.summary.finance.available)}</p>
    <h3>Staff attendance</h3><p>{Object.entries(s.summary.staff).map(([k,v])=>k.toLowerCase()+" "+v).join(" · ")}</p>
    <h3>Daily activities and remarks</h3><p>New admissions: {s.summary.admissions}</p><p>{s.remarks||"No remarks recorded."}</p>
    <p>Prepared by {s.preparedBy||"Unknown"}</p>
  </article>;
}
export function Reports({yearId,date}:{yearId:string;date:string}){
  const {mutate,busy}=useCentre();const [selected,setSelected]=useState(""),[version,setVersion]=useState(0),[reopen,setReopen]=useState(false),[message,setMessage]=useState("");
  const list=useView<{reports:Report[]}>("reports",{yearId}),detail=useView<{report:Report}>(selected?"reports":null,{id:selected});
  const report=detail.data?.report,chosen=report?.versions.find(v=>v.version===(version||report.currentVersion)),snapshot=chosen?.snapshot;
  async function generate(f:FormData){const r=await mutate("generateReport",{yearId,day:date,remarks:val(f,"remarks"),reason:val(f,"reason")}) as Report;setSelected(r.id);setVersion(0);setReopen(false)}
  async function copy(){if(!snapshot)return;try{await navigator.clipboard.writeText(whatsappText(snapshot));setMessage("Summary copied.")}catch{setMessage("Clipboard unavailable. Use Share summary.")}}
  async function share(){if(!snapshot)return;const text=whatsappText(snapshot);try{if(navigator.share){await navigator.share({title:"SunniBrothers EOD report",text})}else window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank","noopener,noreferrer")}catch{}}
  return <div className="centre-stack">
    <section className="centre-panel"><h2>Generate daily report</h2><p>Generate a reviewable draft from the selected date’s records.</p>
      <Form submit="Generate draft" onSubmit={generate}>
        <Field label="Daily activities and remarks"><textarea name="remarks" maxLength={2000} rows={3}/></Field>
        <Field label="Reason for updated draft (optional)"><input name="reason" maxLength={500}/></Field>
      </Form>
    </section>
    <section className="centre-panel"><h2>Report history</h2>{list.loading?<Loading/>:list.error?<ErrorText error={list.error}/>:!list.data?.reports.length?<Empty>No saved reports.</Empty>:
      <Table head={["Date","Status","Version","Action"]}>{list.data.reports.map(r=><tr key={r.id}><td>{day(r.day)}</td><td>{r.status}</td><td>{r.currentVersion}</td><td><button onClick={()=>{setSelected(r.id);setVersion(0);setReopen(false);setMessage("")}}>Review</button></td></tr>)}</Table>}
    </section>
    {selected&&(detail.loading?<Loading/>:detail.error?<ErrorText error={detail.error}/>:report&&<>
      <section className="centre-panel"><div className="centre-panel-title"><h2>Report review · {report.status}</h2><button onClick={()=>setSelected("")}>Close</button></div>
        <Field label="Version"><select value={version||report.currentVersion} onChange={e=>setVersion(Number(e.target.value))}>{report.versions.map(v=><option key={v.version} value={v.version}>Version {v.version}{v.publishedAt?" · Published":" · Draft"}</option>)}</select></Field>
        {chosen?.correctionReason&&<p>Correction reason · {chosen.correctionReason}</p>}
        <div className="centre-actions">
          {report.status==="DRAFT"&&(!version||version===report.currentVersion)&&<button className="centre-primary" disabled={busy} onClick={()=>void mutate("publishReport",{reportId:report.id}).catch(()=>{})}>Publish report</button>}
          {report.status==="PUBLISHED"&&<button onClick={()=>setReopen(!reopen)}>Reopen for correction</button>}
          {snapshot&&<><button onClick={()=>void copy()}>Copy WhatsApp summary</button><button onClick={()=>window.open("https://wa.me/?text="+encodeURIComponent(whatsappText(snapshot)),"_blank","noopener,noreferrer")}>WhatsApp</button>
            <button onClick={()=>void share()}>Share</button><button onClick={()=>void reportPdf(snapshot).then(b=>download(b,"SBA-EOD-"+snapshot.preparedFor+".pdf")).catch(e=>setMessage(String(e)))}>Download PDF</button>
            <button onClick={()=>void workbookBlob(snapshot).then(b=>download(b,"SBA-EOD-"+snapshot.preparedFor+".xlsx")).catch(e=>setMessage(String(e)))}>Download Excel</button>
            <button onClick={()=>window.print()}>Print</button></>}
        </div>
        {reopen&&<Form submit="Reopen report" onSubmit={async f=>{await mutate("reopenReport",{reportId:report.id,reason:val(f,"reason")});setReopen(false);setVersion(0)}}>
          <Field label="Correction reason"><input name="reason" required maxLength={500}/></Field>
        </Form>}
        <p role="status">{message}</p>
      </section>{snapshot&&<ReportPreview snapshot={snapshot}/>}
    </>)}
  </div>;
}
