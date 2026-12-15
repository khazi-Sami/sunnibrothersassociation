import type { CentreSummary } from "./data";

export type Snapshot = {
  summary: CentreSummary;
  remarks: string;
  preparedFor: string;
  preparedBy?: string;
  students: {name:string;number:string|null;grade:string;status:string;remarks:string}[];
  staff: {name:string;status:string;checkIn:string|null;checkOut:string|null;remarks:string|null}[];
  fees: {name:string;number:string|null;grade:string;installment:string;dueOn:string;amount:number;concession:number;received:number}[];
  receipts: {receipt:string;name:string;amount:number;mode:string;reversed:boolean}[];
  ledger: {type:string;category:string;amount:number;description:string;paymentAccount:string|null}[];
  admissions: {student:{name:string;studentNumber:string|null};grade:{name:string}}[];
};
export const rupees=(n:number)=>"₹"+n.toLocaleString("en-IN");
export function whatsappText(s:Snapshot) {
  const t=s.summary.totals, f=s.summary.finance;
  return ["SUNNIBROTHERS ACADEMY • Daily EOD report",s.preparedFor+" | "+s.summary.yearName,
    "Students: "+t.total,"Attendance: "+t.PRESENT+" present, "+t.LATE+" late, "+t.ABSENT+" absent, "+t.EXCUSED+" excused, "+t.UNMARKED+" unmarked",
    "Attendance rate: "+t.percentage+"%",...s.summary.grades.map(g=>g.name+": "+g.PRESENT+" present, "+g.LATE+" late, "+g.ABSENT+" absent, "+g.EXCUSED+" excused, "+g.UNMARKED+" unmarked"),
    ...s.summary.fees.map(f=>f.label+": "+f.paid+" paid, "+f.partial+" partial, "+f.pending+" pending"),
    "Admissions: "+s.summary.admissions,"Fee receipts today: "+rupees(s.summary.receipts.daily),
    "Monthly: "+rupees(s.summary.receipts.monthly)+" | Academic year: "+rupees(s.summary.receipts.yearly),
    "Income: "+rupees(f.income)+" | Expenses: "+rupees(f.expenses),
    "Available funds: "+(f.available===null?"Unverified":rupees(f.available)),
    "Staff: "+s.summary.staff.PRESENT+" present, "+s.summary.staff.ABSENT+" absent, "+s.summary.staff.UNMARKED+" unmarked"
  ].join("\n");
}
export type Cell = string | number | {date:string} | {money:number};
export type Sheet = {name:string;rows:Cell[][]};
const escapeXml=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD]/g,"");
const col=(n:number)=>{let s="";for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
function sheetXml(rows:Cell[][]){
  const width=Math.max(...rows.map(r=>r.length),1);
  const cells=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
    const ref=col(j)+(i+1);let style=i===0?' s="1"':"";
    if(typeof v==="object"&&v!==null){
      if("date" in v){style=' s="2"';const serial=(Date.parse(v.date.slice(0,10)+"T00:00:00Z")-Date.UTC(1899,11,30))/86400000;return '<c r="'+ref+'"'+style+'><v>'+serial+'</v></c>'}
      return '<c r="'+ref+'" s="3"><v>'+v.money+'</v></c>';
    }
    if(typeof v==="number")return '<c r="'+ref+'"'+style+'><v>'+v+'</v></c>';
    return '<c r="'+ref+'"'+style+' t="inlineStr"><is><t xml:space="preserve">'+escapeXml(v||"")+'</t></is></c>';
  }).join("")+'</row>').join("");
  const widths=Array.from({length:width},(_,j)=>Math.min(45,Math.max(14,...rows.map(r=>typeof r[j]==="string"?(r[j] as string).length+2:16))));
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+'</cols><sheetData>'+cells+'</sheetData><autoFilter ref="A1:'+col(width-1)+Math.max(rows.length,1)+'"/></worksheet>';
}
export function reportSheets(s:Snapshot):Sheet[]{
  const money=(money:number)=>({money}), d=(date:string)=>({date});
  return [
    {name:"Summary",rows:[["SunniBrothers Academy","Value"],["Date",d(s.preparedFor)],["Academic year",s.summary.yearName],["Prepared by",s.preparedBy||"Unknown"],["Students",s.summary.totals.total],["Present",s.summary.totals.PRESENT],["Late",s.summary.totals.LATE],["Absent",s.summary.totals.ABSENT],["Excused",s.summary.totals.EXCUSED],["Unmarked",s.summary.totals.UNMARKED],["Admissions",s.summary.admissions],["Daily fees",money(s.summary.receipts.daily)],["Monthly fees",money(s.summary.receipts.monthly)],["Yearly fees",money(s.summary.receipts.yearly)],["Available funds",s.summary.finance.available===null?"Unverified":money(s.summary.finance.available)],["Remarks",s.remarks]]},
    {name:"Student Strength",rows:[["Grade","Students","Present","Late","Absent","Excused","Unmarked"],...s.summary.grades.map(g=>[g.name,g.total,g.PRESENT,g.LATE,g.ABSENT,g.EXCUSED,g.UNMARKED]),["Total",s.summary.totals.total,s.summary.totals.PRESENT,s.summary.totals.LATE,s.summary.totals.ABSENT,s.summary.totals.EXCUSED,s.summary.totals.UNMARKED]]},
    {name:"Student Attendance",rows:[["Student","ID","Grade","Status","Remarks"],...s.students.map(r=>[r.name,r.number||"",r.grade,r.status,r.remarks])]},
    {name:"Staff Attendance",rows:[["Staff","Status","Check in","Check out","Remarks"],...s.staff.map(r=>[r.name,r.status,r.checkIn||"",r.checkOut||"",r.remarks||""])]},
    {name:"Fee Installments",rows:[["Student","ID","Grade","Installment","Due","Amount","Concession","Received","Outstanding"],...s.fees.map(r=>[r.name,r.number||"",r.grade,r.installment,d(r.dueOn),money(r.amount),money(r.concession),money(r.received),money(r.amount-r.concession-r.received)]),["Total","","","","",money(s.fees.reduce((n,r)=>n+r.amount,0)),money(s.fees.reduce((n,r)=>n+r.concession,0)),money(s.fees.reduce((n,r)=>n+r.received,0)),money(s.fees.reduce((n,r)=>n+r.amount-r.concession-r.received,0))]]},
    {name:"Daily Receipts",rows:[["Receipt","Student","Amount","Mode","Reversed"],...s.receipts.map(r=>[r.receipt,r.name,money(r.amount),r.mode,r.reversed?"Yes":"No"]),["Total","",money(s.receipts.reduce((n,r)=>n+r.amount,0))]]},
    {name:"Income and Expenses",rows:[["Type","Category","Amount","Account","Description"],...s.ledger.map(r=>[r.type,r.category,money(r.amount),r.paymentAccount||"",r.description]),["Total income","",money(s.summary.finance.income)],["Total expenses","",money(s.summary.finance.expenses)]]},
    {name:"Admissions",rows:[["Student","ID","Grade"],...s.admissions.map(r=>[r.student.name,r.student.studentNumber||"",r.grade.name])]}
  ];
}
export async function workbookBlob(s:Snapshot):Promise<Blob>{return sheetsBlob(reportSheets(s))}
export async function sheetsBlob(sheets:Sheet[]):Promise<Blob>{
  const {zipSync,strToU8}=await import("fflate");
  const files:Record<string,Uint8Array>={};
  const add=(name:string,data:string)=>{files[name]=strToU8(data)};
  const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  add("[Content_Types].xml",head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>');
  add("_rels/.rels",head+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  add("xl/workbook.xml",head+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+escapeXml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>');
  add("xl/_rels/workbook.xml.rels",head+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  add("xl/styles.xml",head+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd-mmm-yyyy"/><numFmt numFmtId="165" formatCode="&quot;₹&quot;#,##,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF185B43"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  sheets.forEach((s,i)=>add("xl/worksheets/sheet"+(i+1)+".xml",sheetXml(s.rows)));
  const bytes=zipSync(files);return new Blob([Uint8Array.from(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
export function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
export async function reportPdf(s:Snapshot) {
  const [{jsPDF},{default:autoTable}]=await Promise.all([import("jspdf"),import("jspdf-autotable")]);
  const doc=new jsPDF();doc.setFillColor(20,70,52);doc.rect(0,0,210,28,"F");doc.setTextColor(255);doc.setFontSize(17);doc.text("SunniBrothers Academy",14,12);doc.setFontSize(10);doc.text("Daily EOD report | "+s.preparedFor,14,21);doc.setTextColor(25);doc.setFontSize(11);
  const lines=whatsappText(s).split("\n").slice(2).map(t=>[t.replace(/₹/g,"INR ")]);
  lines.push(["Prepared by: "+(s.preparedBy||"Unknown")]);
  autoTable(doc,{startY:34,body:lines,theme:"plain",tableWidth:180,margin:14,styles:{fontSize:10,cellPadding:2,overflow:"linebreak"}});
  if(s.remarks){doc.setFontSize(10);const y=(doc as unknown as {lastAutoTable:{finalY:number}}).lastAutoTable.finalY+8;if(y>260)doc.addPage();doc.text(doc.splitTextToSize("Remarks: "+s.remarks,180),14,y>260?20:y)}
  return doc.output("blob");
}
export async function receiptPdf(r:{receiptNo:string;amount:number;mode:string;paidOn:string;reference:string|null;assignment:{enrollment:{student:{name:string;studentNumber:string|null};grade:{name:string}};installment:{label:string}};reversal:unknown}){
  const {jsPDF}=await import("jspdf");const doc=new jsPDF();doc.setTextColor(20,70,52);doc.setFontSize(18);doc.text("SunniBrothers Academy",15,20);doc.setFontSize(12);
  const lines=["Fee receipt",r.receiptNo,"Date: "+r.paidOn.slice(0,10),"Student: "+r.assignment.enrollment.student.name,"ID: "+(r.assignment.enrollment.student.studentNumber||"-"),"Grade: "+r.assignment.enrollment.grade.name,"Installment: "+r.assignment.installment.label,"Amount: INR "+r.amount.toLocaleString("en-IN"),"Mode: "+r.mode,"Reference: "+(r.reference||"-"),r.reversal?"REVERSED":"Verified payment"];
  lines.forEach((l,i)=>doc.text(doc.splitTextToSize(l,180),15,35+i*10));return doc.output("blob");
}
