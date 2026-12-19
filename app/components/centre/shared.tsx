"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import type { CentreSummary } from "@/lib/centre/data";
import type { Snapshot } from "@/lib/centre/export";

export type Role="ADMIN"|"TEACHER"|"STUDENT";
export type Year={id:string;name:string;startsOn:string;endsOn:string};
export type Grade={id:string;name:string;staffAssignments:{yearId:string;teacherId:string;teacher:{name:string}}[]};
export type Person={id:string;name:string;studentNumber:string|null;role:Role};
export type Bootstrap={years:Year[];grades:Grade[];role:Role;day:string};
export type RegisterRow={id:string;student:Person;attendance:{status:string;remarks:string|null}[]};
export type HistoryRow={id:string;day:string;status:string;remarks:string|null;enrollment:{student:{name:string;studentNumber:string|null};grade:{name:string}}};
export type StaffRow={id:string;name:string;role:Role;centreStaffAttendance:{status:string;checkIn:string|null;checkOut:string|null;remarks:string|null}[]};
export type Enrollment={id:string;startsOn:string;endsOn:string|null;student:{name:string;studentNumber:string|null};grade:{name:string}};
export type Plan={id:string;name:string;grade:{name:string};installments:{id:string;label:string;amount:number;dueOn:string}[]};
export type Payment={id:string;receiptNo:string;amount:number;mode:string;paidOn:string;reference:string|null;reversal:unknown};
export type Assignment={id:string;amount:number;concession:number;installment:{label:string;dueOn:string};enrollment:{student:{name:string;studentNumber:string|null};grade:{name:string}};payments:Payment[]};
export type Report={id:string;day:string;status:string;currentVersion:number;versions:{version:number;createdAt:string;preparedById:string;publishedAt:string|null;correctionReason:string|null;snapshot?:Snapshot}[]};
export type Summary=CentreSummary;
export type Api=<T>(view:string,params?:Record<string,string|number|undefined>)=>Promise<T>;
type Context={api:Api;mutate:(action:string,data:Record<string,unknown>)=>Promise<unknown>;revision:number;busy:boolean;notice:string;refresh:()=>void};
export const CentreContext=createContext<Context>(null!);
export const useCentre=()=>useContext(CentreContext);
export function Provider({children}:{children:ReactNode}){
  const cache=useRef(new Map<string,{at:number;promise:Promise<unknown>}>());
  const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  const api=useCallback<Api>(async <T,>(view:string,params:Record<string,string|number|undefined>={})=>{
    const query=new URLSearchParams({view});Object.entries(params).forEach(([k,v])=>{if(v!==undefined&&v!=="")query.set(k,String(v))});
    const key=query.toString(),old=cache.current.get(key);
    if(old&&Date.now()-old.at<15000)return old.promise as Promise<T>;
    const promise=fetch("/api/centre?"+key,{cache:"no-store"}).then(async r=>{const json=await r.json();if(!r.ok)throw new Error(json.error||"Request failed");return json});
    cache.current.set(key,{at:Date.now(),promise});promise.catch(()=>cache.current.delete(key));return promise as Promise<T>;
  },[]);
  const refresh=useCallback(()=>{cache.current.clear();setRevision(n=>n+1)},[]);
  const mutate=useCallback(async(action:string,data:Record<string,unknown>)=>{
    setBusy(true);setNotice("Saving…");
    try{const r=await fetch("/api/centre",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...data})});
      const json=await r.json();if(!r.ok)throw new Error(json.error||"Unable to save");
      refresh();setNotice("Saved successfully.");return json.result;
    }catch(e){setNotice(e instanceof Error?e.message:"Unable to save");throw e}finally{setBusy(false)}
  },[refresh]);
  return <CentreContext.Provider value={{api,mutate,revision,busy,notice,refresh}}>{children}</CentreContext.Provider>;
}
export function useView<T>(view:string|null,params:Record<string,string|number|undefined>={}){
  const {api,revision}=useCentre();const key=JSON.stringify(params);
  const requestKey=String(view)+":"+key;
  const [state,setState]=useState<{key?:string;data?:T;error?:string;loading:boolean}>({loading:!!view});
  useEffect(()=>{
    if(!view)return;let live=true;
    api<T>(view,JSON.parse(key)).then(data=>{if(live)setState({key:requestKey,data,loading:false})}).catch(e=>{if(live)setState({key:requestKey,loading:false,error:e.message})});
    return ()=>{live=false};
  },[api,view,key,revision,requestKey]);
  return state.key===requestKey?state:{loading:!!view,data:undefined,error:undefined};
}
export function useDebounced(value:string){
  const [settled,setSettled]=useState(value);
  useEffect(()=>{const timer=setTimeout(()=>setSettled(value),200);return ()=>clearTimeout(timer)},[value]);
  return settled;
}
export function Loading(){return <div className="centre-skeleton" role="status" aria-label="Loading"><i/><i/><i/></div>}
export function ErrorText({error}:{error?:string}){return error?<p className="centre-error" role="alert">{error}</p>:null}
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="centre-field"><span>{label}</span>{children}</label>}
export function Form({children,onSubmit,submit,disabled=false}:{children:ReactNode;onSubmit:(f:FormData)=>Promise<unknown>|void;submit:string;disabled?:boolean}){
  const {busy}=useCentre();const [localError,setLocalError]=useState(""),[pending,setPending]=useState(false);
  async function handle(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget;setLocalError("");setPending(true);try{await onSubmit(new FormData(form));}catch(err){setLocalError(err instanceof Error?err.message:"Unable to save")}finally{setPending(false)}}
  return <form className="centre-form" onSubmit={handle}>{children}<ErrorText error={localError}/><button className="centre-primary" disabled={busy||pending||disabled}>{busy||pending?"Saving…":submit}</button></form>;
}
export const val=(f:FormData,k:string)=>String(f.get(k)||"");
export const day=(s:string)=>s.slice(0,10);
export function Pager({offset,total,onChange}:{offset:number;total:number;onChange:(n:number)=>void}){
  return <div className="centre-pager"><button disabled={!offset} onClick={()=>onChange(Math.max(0,offset-100))}>Previous</button><span>{total?offset+1:0}–{Math.min(offset+100,total)} of {total}</span><button disabled={offset+100>=total} onClick={()=>onChange(offset+100)}>Next</button></div>;
}
export function Table({head,children}:{head:string[];children:ReactNode}){return <div className="centre-table"><table><thead><tr>{head.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>}
export function Empty({children}:{children:ReactNode}){return <p className="centre-empty">{children}</p>}
export function Select({value,onChange,options,required=false}:{value:string;onChange:(v:string)=>void;options:{value:string;label:string}[];required?:boolean}){
  return <select value={value} required={required} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}
