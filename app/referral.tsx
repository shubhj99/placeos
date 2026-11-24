"use client";
import {useEffect,useState,type FormEvent} from "react";
export function ReferralForm({id}:{id:string}) {
  const [notice,setNotice]=useState(""),[pending,setPending]=useState(false);
  async function request(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setPending(true);setNotice("");
    const f=new FormData(event.currentTarget);
    try {
      const r=await fetch("/api/place",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"publicReferral",id,name:f.get("name"),email:f.get("email")})});
      if(!r.ok)throw new Error((await r.json()).error);
      setNotice("Request received. The placement office can review and arrange an introduction.");
    }catch(e){setNotice(e instanceof Error?e.message:"Referral could not be requested.");}finally{setPending(false);}
  }
  return <section className="card"><h2>Request an alumni introduction</h2><form className="row" onSubmit={request}>
    <label>Your name<input name="name" required minLength={2} maxLength={100}/></label><label>Your email<input name="email" type="email" required/></label><button className="primary" disabled={pending}>Request referral intro</button></form>
    {notice&&<p role="status" className="message mt-2">{notice}</p>}</section>;
}
type Entry={publicId:string;name:string;issuer:string;tags:string[]};
export function Directory() {
  const [entries,setEntries]=useState<Entry[]>([]),[state,setState]=useState("Loading directory…");
  async function search(domain="") {
    setState("Loading directory…");
    try {
      const r=await fetch("/api/place?view=directory&domain="+encodeURIComponent(domain));
      if(!r.ok)throw new Error("Directory unavailable.");
      const rows:Entry[]=await r.json();setEntries(rows);setState(rows.length?"":"No shared passports match.");
    }catch(e){setEntries([]);setState(e instanceof Error?e.message:"Directory unavailable.");}
  }
  useEffect(()=>{void search();},[]);
  return <main className="shell"><a href="/">ClearPlace OS</a><div className="hero"><div className="eyebrow">Alumni Referral Bridge</div><h1>Verified talent directory</h1></div>
    <form className="row mb-4" onSubmit={e=>{e.preventDefault();void search(String(new FormData(e.currentTarget).get("domain")??""));}}><label>Search domain or competency<input name="domain" placeholder="Analytics" maxLength={80}/></label><button className="primary">Search</button></form>
    {state&&<p role="status">{state}</p>}
    {entries.map(s=><article className="card" key={s.publicId}><h2><a href={"/passport/"+s.publicId}>{s.name}</a></h2><p>{s.issuer}</p>{s.tags.slice(0,12).map(t=><span className="chip" key={t}>{t}</span>)}</article>)}
  </main>;
}
