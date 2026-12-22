"use client";
import { useRef, useState } from "react";
import { useCentre,useView,useDebounced,Loading,ErrorText,Field,Form,Select,Table,Empty,Pager,val,day,type Grade,type Plan,type Assignment,type Enrollment,type Summary } from "./shared";
import { download,receiptPdf,rupees,sheetsBlob } from "@/lib/centre/export";

type Receipt=Parameters<typeof receiptPdf>[0];
function amountPaid(a:Assignment){return a.payments.filter(p=>!p.reversal).reduce((n,p)=>n+p.amount,0)}
function PaymentEditor({assignment:a,date,close}:{assignment:Assignment;date:string;close:()=>void}){
  const {mutate}=useCentre();const key=useRef(crypto.randomUUID());
  return <div className="centre-subpanel"><h3>Collect payment · {a.enrollment.student.name}</h3>
    <p>{a.installment.label} · Outstanding {rupees(a.amount-a.concession-amountPaid(a))}</p>
    <Form submit="Record payment" onSubmit={async f=>{await mutate("payment",{assignmentId:a.id,requestKey:key.current,amount:Number(val(f,"amount")),mode:val(f,"mode"),account:val(f,"account"),reference:val(f,"reference"),paidOn:val(f,"date")});close()}}>
      <Field label="Amount (INR)"><input name="amount" type="number" min="1" max={a.amount-a.concession-amountPaid(a)} step="1" required/></Field>
      <Field label="Payment mode"><select name="mode">{["CASH","UPI","BANK","OTHER"].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Ledger account"><select name="account">{["CASH","BANK","OTHER"].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Payment date"><input name="date" type="date" defaultValue={date} required/></Field>
      <Field label="Reference"><input name="reference" maxLength={160}/></Field>
    </Form><button onClick={close}>Cancel</button>
  </div>;
}
export function Fees({yearId,grades,date}:{yearId:string;grades:Grade[];date:string}){
  const {api,mutate,busy}=useCentre();
  const [grade,setGrade]=useState(""),[q,setQ]=useState(""),[offset,setOffset]=useState(0),[mode,setMode]=useState(""),[selected,setSelected]=useState<Assignment|null>(null);
  const [planGrade,setPlanGrade]=useState(grades[0]?.id||""),[planId,setPlanId]=useState(""),[chosen,setChosen]=useState<string[]>([]),[enrollPage,setEnrollPage]=useState(0);
  const [installments,setInstallments]=useState([0,1]);
  const search=useDebounced(q);
  const fees=useView<{plans:Plan[];rows:Assignment[];total:number}>("fees",{yearId,gradeId:grade,q:search,offset});
  const plans=fees.data?.plans||[];
  const currentPlan=plans.find(p=>p.id===planId);
  // The plan's grade determines eligible enrollments.
  const selectedPlanGrade=currentPlan?grades.find(g=>g.name===currentPlan.grade.name)?.id||"":"";
  const enroll=useView<{rows:Enrollment[];total:number}>(mode==="assign"&&selectedPlanGrade?"enrollments":null,{yearId,gradeId:selectedPlanGrade,offset:enrollPage});
  async function receipt(id:string){
    const {row}=await api<{row:Receipt}>("receipt",{id});download(await receiptPdf(row),"receipt-"+row.receiptNo+".pdf");
  }
  async function exportFees(){
    const all:Assignment[]=[];let at=0,total=1;
    while(at<total){const page=await api<{rows:Assignment[];total:number}>("fees",{yearId,gradeId:grade,q:search,offset:at});all.push(...page.rows);total=page.total;at+=100}
    download(await sheetsBlob([{name:"Fee Installments",rows:[["Student","ID","Grade","Installment","Due","Amount","Concession","Received","Outstanding"],...all.map(a=>[a.enrollment.student.name,a.enrollment.student.studentNumber||"",a.enrollment.grade.name,a.installment.label,{date:day(a.installment.dueOn)},{money:a.amount},{money:a.concession},{money:amountPaid(a)},{money:a.amount-a.concession-amountPaid(a)}])]}]),"fee-installments.xlsx");
  }
  return <div className="centre-stack">
    <div className="centre-actions"><button className="centre-primary" onClick={()=>setMode(mode==="plan"?"":"plan")}>Create fee structure</button><button onClick={()=>setMode(mode==="assign"?"":"assign")}>Assign installments</button><button onClick={()=>void exportFees()}>Export Excel</button></div>
    {mode==="plan"&&<section className="centre-panel"><h2>Grade fee structure</h2>
      <Form submit="Create structure" onSubmit={async f=>{await mutate("createPlan",{yearId,gradeId:planGrade,name:val(f,"name"),installments:installments.map(i=>({label:val(f,"label"+i),dueOn:val(f,"due"+i),amount:Number(val(f,"amount"+i))}))});setMode("")}}>
        <Field label="Grade"><Select value={planGrade} onChange={setPlanGrade} options={grades.map(g=>({value:g.id,label:g.name}))}/></Field>
        <Field label="Structure name"><input name="name" required/></Field>
        {installments.map((i,n)=><fieldset key={i}><legend>Installment {n+1}</legend>
          <Field label="Label"><input name={"label"+i} defaultValue={"Installment "+(n+1)} required/></Field>
          <Field label="Due date"><input name={"due"+i} type="date" required/></Field>
          <Field label="Amount (INR)"><input name={"amount"+i} type="number" min="1" max="10000000" required/></Field>
          {installments.length>1&&<button type="button" onClick={()=>setInstallments(a=>a.filter(v=>v!==i))}>Remove installment</button>}
        </fieldset>)}
        {installments.length<24&&<button type="button" onClick={()=>setInstallments(a=>[...a,Math.max(...a)+1])}>Add installment</button>}
      </Form></section>}
    {mode==="assign"&&<section className="centre-panel"><h2>Assign fee structure</h2>
      <Field label="Structure"><Select value={planId} onChange={v=>{setPlanId(v);setChosen([]);setEnrollPage(0)}} options={[{value:"",label:"Select structure"},...plans.map(p=>({value:p.id,label:p.grade.name+" · "+p.name}))]}/></Field>
      {enroll.loading?<Loading/>:enroll.error?<ErrorText error={enroll.error}/>:enroll.data&&<>
        <button onClick={()=>setChosen(old=>[...new Set([...old,...enroll.data!.rows.map(r=>r.id)])])}>Select page</button>
        {enroll.data.rows.filter(r=>!r.endsOn).map(r=><label className="centre-check" key={r.id}><input type="checkbox" checked={chosen.includes(r.id)} onChange={e=>setChosen(a=>e.target.checked?[...a,r.id]:a.filter(id=>id!==r.id))}/>{r.student.name}</label>)}
        <Pager offset={enrollPage} total={enroll.data.total} onChange={setEnrollPage}/>
      </>}
      <button className="centre-primary" disabled={!planId||!chosen.length||busy} onClick={async()=>{try{await mutate("assignFees",{planId,enrollmentIds:chosen});setMode("");setChosen([])}catch{}}}>Assign {chosen.length} students</button>
    </section>}
    <section className="centre-panel"><h2>Installment register</h2>
      <div className="centre-filters"><Field label="Search student"><input value={q} onChange={e=>{setQ(e.target.value);setOffset(0)}}/></Field>
      <Field label="Grade"><Select value={grade} onChange={v=>{setGrade(v);setOffset(0)}} options={[{value:"",label:"All grades"},...grades.map(g=>({value:g.id,label:g.name}))]}/></Field></div>
      {fees.loading?<Loading/>:fees.error?<ErrorText error={fees.error}/>:!fees.data?.rows.length?<Empty>No fee assignments.</Empty>:<>
        <Table head={["Student","Installment","Amount","Received","Outstanding","Status","Action"]}>
          {fees.data.rows.map(a=>{const paid=amountPaid(a),due=a.amount-a.concession-paid;return <tr key={a.id}>
            <td><b>{a.enrollment.student.name}</b><small>{a.enrollment.grade.name}</small></td><td>{a.installment.label}<small>{day(a.installment.dueOn)}</small></td>
            <td>{rupees(a.amount)}{a.concession>0&&<small>Concession {rupees(a.concession)}</small>}</td><td>{rupees(paid)}</td><td>{rupees(due)}</td>
            <td><span className={"centre-badge "+(due===0?"good":paid?"partial":"pending")}>{due===0?"Paid":paid?"Partial":"Pending"}</span></td>
            <td><div className="centre-inline">{due>0&&<button onClick={()=>{setSelected(a);setMode("payment")}}>Collect</button>}
              <button onClick={()=>{setSelected(a);setMode("concession")}}>Concession</button>
              <button onClick={()=>{setSelected(a);setMode("history")}}>History</button></div></td>
          </tr>})}
        </Table><Pager offset={offset} total={fees.data.total} onChange={setOffset}/>
      </>}
    </section>
    {selected&&mode==="payment"&&<PaymentEditor key={selected.id} assignment={selected} date={date} close={()=>{setMode("");setSelected(null)}}/>}
    {selected&&mode==="concession"&&<section className="centre-panel"><h2>Concession · {selected.enrollment.student.name}</h2>
      <Form submit="Save concession" onSubmit={async f=>{await mutate("concession",{assignmentId:selected.id,concession:Number(val(f,"amount")),reason:val(f,"reason"),effectiveOn:val(f,"date")});setMode("");setSelected(null)}}>
        <Field label="Total concession (INR)"><input name="amount" type="number" min="0" max={selected.amount} defaultValue={selected.concession} required/></Field>
        <Field label="Effective date"><input name="date" type="date" defaultValue={date} required/></Field>
        <Field label="Reason"><input name="reason" required maxLength={500}/></Field>
      </Form><button onClick={()=>setMode("")}>Cancel</button></section>}
    {selected&&mode==="history"&&<section className="centre-panel"><h2>Payment history · {selected.enrollment.student.name}</h2>
      {!selected.payments.length&&<Empty>No payments.</Empty>}
      {selected.payments.map(p=><div className="centre-subpanel" key={p.id}><b>{p.receiptNo}</b><p>{day(p.paidOn)} · {rupees(p.amount)} · {p.mode} {p.reversal?"· Reversed":""}</p><small>{p.reference||""}</small>
        <button onClick={()=>void receipt(p.id).catch(()=>{})}>Download receipt</button>
        {!p.reversal&&<Form submit="Reverse payment" onSubmit={async f=>{await mutate("reversePayment",{paymentId:p.id,reason:val(f,"reason"),reversedOn:val(f,"date")});setMode("");setSelected(null)}}>
          <Field label="Reversal date"><input name="date" type="date" defaultValue={date} required/></Field><Field label="Reason"><input name="reason" required maxLength={500}/></Field>
        </Form>}
      </div>)}<button onClick={()=>setMode("")}>Close</button></section>}
  </div>;
}
type LedgerRow={id:string;type:string;category:string;amount:number;transactionDate:string;description:string;paymentAccount:string|null};
export function Finance({yearId,date}:{yearId:string;date:string}){
  const {mutate,refresh}=useCentre();const requestKey=useRef(crypto.randomUUID());
  const summary=useView<Summary>("summary",{yearId,day:date}),ledger=useView<{rows:LedgerRow[]}>("finance",{day:date});
  async function post(f:FormData){
    const r=await fetch("/api/admin/transactions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestKey:requestKey.current,type:val(f,"type"),category:val(f,"category"),amount:Number(val(f,"amount")),transactionDate:new Date(val(f,"date")+"T00:00:00+05:30").toISOString(),description:val(f,"description"),paymentAccount:val(f,"account")})});
    if(!r.ok)throw new Error("Unable to post ledger entry");requestKey.current=crypto.randomUUID();refresh();
  }
  return <div className="centre-stack"><section className="centre-panel"><h2>Funds reconciliation</h2>
    {summary.loading?<Loading/>:summary.error?<ErrorText error={summary.error}/>:summary.data&&<>
      <div className="centre-line"><span>Verified opening balance</span><b>{summary.data.finance.opening===null?"Unverified":rupees(summary.data.finance.opening)}</b></div>
      <div className="centre-line"><span>Available funds</span><b>{summary.data.finance.available===null?"Unverified":rupees(summary.data.finance.available)}</b></div>
      <p>Daily income {rupees(summary.data.finance.income)} · Expenses {rupees(summary.data.finance.expenses)}</p>
      {["CASH","BANK","OTHER"].map(a=><div className="centre-line" key={a}><span>{a} balance</span><b>{summary.data!.finance.accounts[a]===null?"Unverified":rupees(summary.data!.finance.accounts[a]||0)}</b></div>)}
    </>}
    <Form submit="Verify opening balance" onSubmit={f=>mutate("opening",{effectiveOn:val(f,"date"),amount:Number(val(f,"amount")),account:val(f,"account"),evidence:val(f,"evidence")})}>
      <Field label="Effective date (start of day)"><input name="date" type="date" defaultValue={date} required/></Field>
      <Field label="Verified amount (INR)"><input name="amount" type="number" step="1" required/></Field>
      <Field label="Balance scope"><select name="account"><option>TOTAL</option><option>CASH</option><option>BANK</option><option>OTHER</option></select></Field>
      <Field label="Verification evidence"><input name="evidence" required maxLength={500}/></Field>
    </Form></section>
    <section className="centre-panel"><h2>Post income or expense</h2>
      <Form submit="Post ledger entry" onSubmit={post}>
        <Field label="Type"><select name="type"><option>INCOME</option><option>EXPENSE</option></select></Field>
        <Field label="Category"><input name="category" required placeholder="Donation, salary, supplies…"/></Field>
        <Field label="Amount (INR)"><input name="amount" type="number" min="1" step="1" required/></Field>
        <Field label="Account"><select name="account"><option>CASH</option><option>BANK</option><option>OTHER</option></select></Field>
        <Field label="Date"><input name="date" type="date" defaultValue={date} required/></Field>
        <Field label="Description"><input name="description" required maxLength={500}/></Field>
      </Form>
    </section>
    <section className="centre-panel"><h2>Ledger entries</h2><p className="centre-muted">Entries are permanent. Post a correcting entry for an adjustment.</p>
      {ledger.loading?<Loading/>:ledger.error?<ErrorText error={ledger.error}/>:<Table head={["Date","Type","Category","Amount","Account","Description"]}>
        {ledger.data?.rows.map(r=><tr key={r.id}><td>{day(r.transactionDate)}</td><td>{r.type}</td><td>{r.category}</td><td>{rupees(r.amount)}</td><td>{r.paymentAccount||"Unknown"}</td><td>{r.description}</td></tr>)}
      </Table>}
    </section>
  </div>;
}
