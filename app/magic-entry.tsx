"use client";
import { useState, type FormEvent } from "react";
export function MagicEntry({token}:{token:string}) {
  const [state,setState]=useState(""),[busy,setBusy]=useState(false);
  const open=async(e:FormEvent)=>{
    e.preventDefault();setBusy(true);setState("");
    try {
      const result=await fetch("/api/place",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"magic",token})});
      if(!result.ok)throw new Error((await result.json()).error);
      window.location.replace("/");
    }catch(e){setState(e instanceof Error?e.message:"Unable to open link.");setBusy(false);}
  };
  return <main className="shell"><div className="card landing"><div className="eyebrow">ClearPlace OS · Recruiter access</div><h1>Open your role</h1>
    <p className="muted">This one-time link opens the company role assigned to you.</p>
    {state&&<p role="alert" className="message error">{state}</p>}
    <form onSubmit={open}><button className="primary" disabled={busy}>Open recruiter workspace</button></form>
  </div></main>;
}
