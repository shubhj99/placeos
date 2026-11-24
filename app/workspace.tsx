"use client";

import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from "react";
import {kinds,sources,roles,type Role,type Facts} from "../src/contracts";

export type Action=(action:string,data?:Record<string,unknown>,notice?:string)=>Promise<Record<string,unknown>|null>;
export const api="/api/place";
export function data(event:FormEvent<HTMLFormElement>) {event.preventDefault();return new FormData(event.currentTarget);}
export const str=(d:FormData,k:string)=>String(d.get(k)??"").trim();
export const num=(d:FormData,k:string)=>Number(str(d,k));
export const list=(s:string)=>s.split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
export const when=(value:string)=>new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(value));
export const label=(value:string)=>value.toLowerCase().replaceAll("_"," ").replace(/\b\w/g,m=>m.toUpperCase());
const persona:Record<Role,string>={STUDENT:"Student",RECRUITER_MAGIC_LINK:"Recruiter",PLACECOM_OPS:"PlaceCom Ops",DEAN_AUDITOR:"Dean / Chair",EXTERNAL_IPRS_AUDITOR:"External IPRS Auditor"};
export interface Meta {name:string;day0:string;day3:string;policy:string}
type Cluster={id:string;label:string;closesAt:string;clearedAt?:string|null;preferences?:{jobIds:string[]}[];result?:{matched:number;unmatched:number;blockingPairs:number;proposals:number}};
type Job={id:string;title:string;company:string;clusterId:string;capacity:number;tier:number;dream:boolean;shortlist:{version:number}[]};
type Claim={id:string;kind:string;status:string;source:string;evidenceUrl:string;facts:Facts;student?:{name:string}};
type Readiness={caseScore:number;quantScore:number;proofScore:number;mockScore:number;mentor:string|null};
type Slot={room:string;panel:string;startsAt:string;endsAt:string};
type Miss={key:string;required:unknown;value:unknown};
type StudentApp={id:string;state:string;job:Job;slot:Slot|null;diagnostic?:{stage:string;misses?:Miss[];missingTags?:string[];privacySuppressed?:boolean;total:number;passCount:number}};
type Student={name:string;background:string;ppoAccepted:boolean;ppoException:boolean;placed:boolean;readiness:Readiness|null;claims:Claim[];applications:StudentApp[];
  optOut?:{state:string;releasesAt:string;reason:string};passport?:{shared:boolean;publicId:string;signature:string}};
type Preview={passCount:number;total:number;mode:string;rows:{blindId:string;pass:boolean;similarity:number|null;tags:string[];misses:Miss[];evidence?:string[]}[]};
type RecruiterJob=Job & {description:string;benchmarks:{tags:string[];summary:string}[];cutoffs:{minUG?:number;minCGPA?:number;minMonths?:number;domains:string[]};
  shortlist:{version:number;diff:{reason:string;signer:string;timestamp:string;added:string[]};signature:string;eventHash:string}[];compensation?:Record<string,string|number>;cluster:Cluster};
type OpsJob={id:string;company:string;title:string;applications:{id:string;state:string;student:{name:string};slot?:Slot}[]};
type CRM={id:string;company:string;year:number;cutoffs:Record<string,unknown>;applications:number;shortlisted:number;offered:number;accepted:number;joinedAtSixMonths:number;alumniChampion:string;interviewDebrief:string};
type Stats={min:number;max:number;mean:number;median:number};
type Report={group:string;count:number;fixedYearly:Stats;oneTime:Stats;totalGuaranteed:Stats;yearOneMEP:Stats};
type Ledger={sequence:number;actorId:string;actorRole:string;severity:string;event:string;at:string;hash:string;payload:unknown};
interface Base {actor:{id:string;role:Role;name:string};institution:Meta}
type DashboardData=Base & (
  {actor:Base["actor"]&{role:"STUDENT"};student:Student;jobs:Job[];clusters:Cluster[];readiness:string|null} |
  {actor:Base["actor"]&{role:"RECRUITER_MAGIC_LINK"};job:RecruiterJob;preview:Preview;fingerprint:string;interviews:{id:string;state:string;name:string;rank:number|null;slot:Slot|null}[];compensation:Record<string,number|string|boolean>|null} |
  {actor:Base["actor"]&{role:"PLACECOM_OPS"};jobs:OpsJob[];clusters:Cluster[];heatmap:(Readiness & {student:{id:string;name:string};level:string})[];claims:Claim[];crm:CRM[];coi:string[]} |
  {actor:Base["actor"]&{role:"DEAN_AUDITOR"|"EXTERNAL_IPRS_AUDITOR"};chair:boolean;clusters:Cluster[];heads:Report[];reports:{id:string;message:string}[];
    ledger:Ledger[];head:{sequence:number;ledgerHead:string};missingCompensation:number;overrides:{actorId:string;_count:number}[];
    ppo:{id:string;name:string;ppoException:boolean}[];referrals:{id:string;requester:string;email:string;state:string;passportId:string}[]}
);

function Badge({value,tone}:{value:string;tone?:string}) {
  const style=tone??(/VERIFIED|^READY$|FINALIZED|SCHEDULED|STABLE/.test(value)?"good":/REJECT|INTERVENTION|BLOCK/.test(value)?"bad":/WAIT|COOLING|PENDING|OVERRIDE|WATCHLIST/.test(value)?"warn":"blue");
  return <span className={"badge "+style}>{label(value)}</span>;
}
function Card({title,children,extra}:{title:string;children:ReactNode;extra?:ReactNode}) {
  return <section className="card"><div className="card-title"><h2>{title}</h2>{extra}</div>{children}</section>;
}
function Metric({title,value}:{title:string;value:ReactNode}) {
  return <div className="card metric"><small>{title}</small><strong className="mono">{value}</strong></div>;
}
function Table({headers,children}:{headers:string[];children:ReactNode}) {
  return <div className="tablewrap"><table><thead><tr>{headers.map(t=><th key={t} scope="col">{t}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function Empty({children}:{children:ReactNode}) {return <p className="muted">{children}</p>;}
function actForm(act:Action,target:string,fields:(d:FormData)=>Record<string,unknown>,notice:string) {
  return (event:FormEvent<HTMLFormElement>)=>void act(target,fields(data(event)),notice);
}
const inputTime=(d:FormData,k:string)=>{const s=str(d,k);return s?new Date(s+"+05:30").toISOString():"";};

type StudentData=Extract<DashboardData,{student:Student}>;
function StudentView({v,act,demo,busy}:{v:StudentData;act:Action;demo:boolean;busy:boolean}) {
  const s=v.student;
  const [kind,setKind]=useState<string>(kinds[0]);
  const [code,setCode]=useState("");
  const d90=Math.round((+new Date(v.institution.day0)-Date.now())/86400000);
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    const f=data(event), facts:Record<string,unknown>={title:str(f,"title"),summary:str(f,"summary"),tags:list(str(f,"tags"))};
    for(const key of ["tenth","twelfth","ug","cgpa","months"]) if(str(f,key)) facts[key]=num(f,key);
    if(str(f,"domain")) facts.domain=str(f,"domain");
    void act("claim",{claim:{kind,source:str(f,"source"),facts,evidenceUrl:str(f,"url")}},"Draft saved. Submit it for review when ready.");
  };
  return <>
    <div className="metrics"><Metric title="Verified claims" value={s.claims.filter(c=>c.status==="VERIFIED").length}/><Metric title="Application status" value={s.ppoAccepted&&!s.ppoException?"PPO locked":s.placed?"Placed":"Open"}/><Metric title="Readiness" value={v.readiness?label(v.readiness):"Awaiting diagnostics"}/><Metric title="Placement calendar" value={d90>=0?"T−"+d90:"Day "+(-d90)}/></div>
    <div className="grid2">
      <Card title="Verified Fact Ledger" extra={<div className="row"><a className="button" href={api+"?view=resume"}>Resume PDF</a><a className="button" href={api+"?view=resumeJSON"}>JSON</a></div>}>
        {!s.claims.length&&<Empty>Draft a claim to begin.</Empty>}
        {s.claims.map(c=><div className="py-2 border-b border-slate-800 last:border-0" key={c.id}><div className="row justify-between"><strong>{c.facts.title}</strong><Badge value={c.status}/></div><small>{label(c.kind)} · {label(c.source)}</small>{c.status==="DRAFT"&&<button className="ml-2" disabled={busy} onClick={()=>void act("submitClaim",{id:c.id},"Evidence submitted.")}>Submit for review</button>}</div>)}
        <details className="mt-3"><summary>Draft a verified claim</summary><form className="field" onSubmit={submit}>
          <label>Claim type<select value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Evidence source<select name="source" defaultValue="MANUAL_PROOF">{(demo?sources:["MANUAL_PROOF"]).map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Claim title<input name="title" required maxLength={100}/></label><label>HTTPS evidence link<input name="url" type="url" required maxLength={1600}/></label>
          {kind==="ACADEMIC_10_12_UG"&&["tenth","twelfth","ug"].map(x=><label key={x}>{label(x)} %<input name={x} type="number" required min="0" max="100" step=".01"/></label>)}
          {kind==="MBA_CGPA"&&<label>MBA CGPA<input name="cgpa" type="number" required min="0" max="10" step=".01"/></label>}
          {["WORK_EX","INTERNSHIP"].includes(kind)&&<><label>Domain<input name="domain" required/></label><label>Months<input name="months" type="number" min="0" max="240" required/></label></>}
          <label>Competency tags<input name="tags" placeholder="SQL, forecasting"/></label><label>Summary<textarea name="summary" maxLength={400}/></label>
          <div className="full"><button className="primary" disabled={busy}>Save draft</button></div>
        </form></details>
      </Card>
      <Card title="T−90 readiness" extra={v.readiness&&<Badge value={v.readiness}/>}>
        {s.readiness?<><Table headers={["Pillar","Calibration"]}>{[["Domain case rubric",s.readiness.caseScore],["Quant / aptitude",s.readiness.quantScore],["Verified proof of work",s.readiness.proofScore],["Mock interview",s.readiness.mockScore]].map(([k,val])=><tr key={k}><td>{k}</td><td className="mono">{val}/100</td></tr>)}</Table><p className="muted mt-3">Mentor {s.readiness.mentor??"pending assignment"}</p></>:<Empty>No readiness diagnostic is available.</Empty>}
        <h3 className="mt-5">Verified Talent Passport</h3>{s.passport?<div className="row"><Badge value={s.passport.shared?"Verified and shared":"Verified and private"} tone="good"/>{s.passport.shared&&<a className="button" href={"/passport/"+s.passport.publicId}>Open passport</a>}<button disabled={busy} onClick={()=>void act("sharePassport",{share:!s.passport?.shared},"Passport sharing updated.")}>{s.passport.shared?"Make private":"Share with alumni"}</button></div>:<Empty>Passports are issued after Day 3 to eligible unplaced students.</Empty>}
      </Card>
    </div>
    <Card title="Application tracker">
      <Table headers={["Role","Status or gap diagnostic","Next action"]}>{v.jobs.map(j=>{
        const ap=s.applications.find(a=>a.job.id===j.id); const g=ap?.state==="REJECTED"?ap.diagnostic:null;
        return <tr key={j.id}><td><strong>{j.company}</strong><br/>{j.title}{j.dream&&<div><Badge value="Dream role"/></div>}</td>
          <td>{ap?<><Badge value={ap.state}/>{ap.slot&&["SCHEDULED","INTERVIEW_RANKED"].includes(ap.state)&&<div className="mono mt-1">{when(ap.slot.startsAt)} IST · {ap.slot.room}</div>}{g&&<div className="mt-2"><strong>{label(g.stage)}</strong><div>{g.passCount} of {g.total} passed hard filters.</div>{g.misses?.map(m=><div key={m.key}>{m.key} · required {String(m.required)} · verified {m.value===null?"missing":String(m.value)}</div>)}{g.missingTags?.map(t=><span className="chip" key={t}>{t}</span>)}{g.privacySuppressed&&<small>Competency comparison is suppressed for small shortlists.</small>}</div>}</>:<Empty>Ready to apply</Empty>}</td>
          <td>{ap?.state==="APPLIED"&&<button disabled={busy} onClick={()=>void act("withdraw",{id:ap.id},"Application withdrawn.")}>Withdraw</button>}{(!ap||ap.state==="WITHDRAWN")&&<button disabled={busy||s.ppoAccepted&&!s.ppoException||j.shortlist.length>0||s.optOut?.state==="RELEASED"||!!v.clusters.find(c=>c.id===j.clusterId&&+new Date(c.closesAt)<=Date.now())} onClick={()=>void act("apply",{id:j.id},"Application submitted.")}>Apply</button>}</td></tr>;
      })}</Table>{!v.jobs.length&&<Empty>No roles are open.</Empty>}
    </Card>
    <div className="grid2">
      <Card title="Confidential cluster preferences">
        {v.clusters.map(c=>{
          const possible=s.applications.filter(ap=>ap.job.clusterId===c.id&&["SCHEDULED","INTERVIEW_RANKED"].includes(ap.state));
          if(!possible.length&&!c.preferences?.length) return null;
          const closed=!!c.clearedAt||+new Date(c.closesAt)<=Date.now();
          return <div className="mb-4" key={c.id}><h3>{c.label}</h3><p className="muted mono">Closes {when(c.closesAt)} IST</p>
            {possible.map(ap=><div key={ap.job.id}><code>{ap.job.id}</code> · {ap.job.company}</div>)}
            <form className="row mt-2" onSubmit={actForm(act,"prefer",f=>({id:c.id,ids:list(str(f,"ids"))}),"Confidential ranking saved.")}><label>Role IDs in order<input name="ids" defaultValue={c.preferences?.[0]?.jobIds.join(", ")} disabled={closed}/></label><button disabled={busy||closed}>Save ranking</button></form>
          </div>;
        })}<small>Only mutually ranked, eligible roles can clear.</small>
      </Card>
      <Card title="72-hour opt-out vault" extra={s.optOut&&<Badge value={s.optOut.state==="COOLING"?"COOLING OFF 72H":s.optOut.state}/>}>
        {s.optOut?.state==="COOLING"?<>
          <p>Cooling ends <time>{when(s.optOut.releasesAt)} IST</time>.</p>
          <div className="row mb-3"><button disabled={busy} onClick={()=>void act("cancelOptOut",{},"Opt-out cancelled.")}>Cancel request</button>{demo&&<button disabled={busy} onClick={()=>void act("advanceDemo",{},"Synthetic clock advanced 72 hours.")}>Fast-forward 72h</button>}</div>
          <form className="stack" onSubmit={actForm(act,"coercion",f=>({message:str(f,"message")}),"Encrypted flag delivered to authorised auditors.")}>
            <label>Anonymous coercion flag<textarea required name="message" maxLength={1500} placeholder="Avoid names or details that identify you."/></label><div><button disabled={busy}>Send encrypted flag</button></div>
          </form>
        </>:s.optOut?.state==="RELEASED"?<Empty>Your withdrawal is finalised.</Empty>:<form className="field" onSubmit={actForm(act,"requestOptOut",f=>({code:str(f,"code"),reason:str(f,"reason")}),"Cooling period started.")}>
          <label>Opt-out reason<select name="reason">{["HIGHER_STUDIES","ENTREPRENEURSHIP","FAMILY_BUSINESS","OFF_CAMPUS_OFFER"].map(r=><option value={r} key={r}>{label(r)}</option>)}</select></label>
          <label>Authenticator code<input name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} required/></label>
          <div className="row full"><button disabled={busy}>Start cooling period</button>{demo&&<button type="button" onClick={async()=>{const r=await fetch(api+"?view=demoCode");if(r.ok)setCode((await r.json()).code);}}>Use demo authenticator</button>}</div>
        </form>}
      </Card>
    </div>
  </>;
}
type RecruiterData=Extract<DashboardData,{job:RecruiterJob}>;
function RecruiterView({v,act,busy,demo}:{v:RecruiterData;act:Action;busy:boolean;demo:boolean}) {
  const j=v.job, published=j.shortlist[0], closed=+new Date(j.cluster.closesAt)<=Date.now()||!!j.cluster.clearedAt;
  const [link,setLink]=useState("");
  const setup=(event:FormEvent<HTMLFormElement>)=>{
    const f=data(event);
    const benchmarks=str(f,"benchmarks").split("\n").map(x=>x.trim()).filter(Boolean).map(line=>{
      const [tags,...summary]=line.split("|");
      return {tags:list(tags),summary:summary.join("|").trim()};
    });
    const cutoffs:Record<string,unknown>={domains:list(str(f,"domains"))};
    for(const k of ["minUG","minCGPA","minMonths"]) if(str(f,k)) cutoffs[k]=num(f,k);
    void act("setup",{setup:{description:str(f,"description"),benchmarks,cutoffs}},"Role profile saved and pool recalculated.");
  };
  const moneyKeys={fixedYearly:"Fixed yearly cash",oneTime:"One-time cash",variableMax:"Year-1 maximum variable",esopGrant:"Total ESOP grant value",yearOneVested:"Year-1 vested ESOPs (optional)",yearOneBenefits:"Other Year-1 perks",beyondYearOne:"Post-Year-1 excluded value"} as const;
  return <>
    <div className="metrics"><Metric title="Role capacity" value={j.capacity}/><Metric title="Eligible / applicants" value={v.preview.passCount+" / "+v.preview.total}/><Metric title="Shortlist" value={published?"v"+published.version:"Draft"}/><Metric title="Matching method" value={v.preview.mode==="TFIDF_V1"?"TF-IDF · cosine":"OpenAI embeddings"}/></div>
    {demo&&<Card title="Recruiter demo access"><div className="row"><label>Seeded company role<select value={j.id} onChange={e=>void act("demo",{role:"RECRUITER_MAGIC_LINK",variant:e.target.value},"Recruiter role opened.")}>
      {[["live-bain","Bain & Co."],["live-gs","Goldman Sachs"],["live-hul","HUL"],["live-razorpay","Razorpay"],["live-tas","TAS"],["live-am","Alvarez & Marsal"]].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <button disabled={busy} onClick={async()=>{const r=await act("demo",{role:"RECRUITER_MAGIC_LINK",variant:j.id,link:true},"One-time link created.");setLink(String(r?.url??""));}}>Create one-time link</button>{link&&<a className="button" href={link} target="_blank" rel="noreferrer">Open magic link</a>}</div></Card>}
    <div className="grid2">
      <Card title="Job and benchmark profiles"><form className="field" onSubmit={setup} key={j.id}>
        <label className="full">Job description<textarea name="description" defaultValue={j.description} required maxLength={5000}/></label>
        <label className="full">Anonymized benchmark hires, one per line<textarea name="benchmarks" rows={4} defaultValue={j.benchmarks.map(b=>b.tags.join(", ")+" | "+b.summary).join("\n")} required/><small>Enter 3–5 lines. Put competency tags before a vertical bar and an optional description after it.</small></label>
        <label>Minimum UG %<input name="minUG" type="number" min="0" max="100" step=".01" defaultValue={j.cutoffs.minUG}/></label>
        <label>Minimum MBA CGPA<input name="minCGPA" type="number" min="0" max="10" step=".01" defaultValue={j.cutoffs.minCGPA}/></label>
        <label>Minimum work months<input name="minMonths" type="number" min="0" max="240" defaultValue={j.cutoffs.minMonths}/></label>
        <label>Allowed work domains<input name="domains" defaultValue={j.cutoffs.domains.join(", ")}/></label>
        <div className="full"><button className="primary" disabled={busy||!!published||closed}>Save matching inputs</button></div>
      </form></Card>
      <Card title="Shortlist publication" extra={published&&<Badge value={published.version>1?"v"+(published.version-1)+" → v"+published.version+" signed diff":"v1 published"} tone="good"/>}>
        {!published?<form className="row" onSubmit={actForm(act,"publish",f=>({count:num(f,"count"),buffer:num(f,"buffer"),expected:v.fingerprint}),"Shortlist v1 published.")}>
          <label>Shortlist size<input name="count" type="number" defaultValue={Math.max(1,Math.min(5,v.preview.passCount))} min="1" max="200" required/></label><label>Waitlist buffer<input name="buffer" type="number" min="0" max="100" defaultValue="2" required/></label>
          <button className="primary" disabled={busy||closed||!v.preview.passCount}>Publish shortlist v1</button>
        </form>:<>
          <p>{published.diff.reason}</p><p className="muted mono">{published.diff.signer} · {when(published.diff.timestamp)} IST</p>
          <p className="muted mono">{published.eventHash}</p><a href={api+"?view=diff&id="+encodeURIComponent(j.id)}>Public signed version history</a>
          <form className="field" onSubmit={actForm(act,"spotAdd",f=>({blindId:str(f,"blindId"),reason:str(f,"reason")}),"A signed spot-add revision was published.")}>
            <label>Candidate blind ID<input name="blindId" required/></label><label>Justification for the audit ledger<input name="reason" required minLength={3} maxLength={160}/></label>
            <div className="full"><button disabled={busy||closed}>Publish spot-add</button></div>
          </form>
        </>}
        <h3 className="mt-4">Panel availability</h3>
        <form className="field" onSubmit={actForm(act,"window",f=>({panel:str(f,"panel"),room:str(f,"room"),start:inputTime(f,"start"),end:inputTime(f,"end")}),"Panel availability saved.")}>
          <label>Panel<input name="panel" required/></label><label>Room<input name="room" required/></label>
          <label>Starts, IST<input type="datetime-local" name="start" required/></label><label>Ends, IST<input type="datetime-local" name="end" required/></label>
          <div className="full"><button disabled={busy||closed}>Add panel window</button></div>
        </form>
      </Card>
    </div>
    <Card title="Blind ranked pool">
      {v.preview.rows.length?<Table headers={["Rank","Candidate","Fit","Verified evidence","Hard cutoffs"]}>{v.preview.rows.map((r,i)=><tr key={r.blindId}><td className="mono">{r.pass?i+1:"—"}</td><td className="mono">{r.blindId}</td><td className="mono">{r.similarity===null?"—":r.similarity.toFixed(2)+"%"}</td><td>{(r.evidence??r.tags).map(tag=><span className="chip" key={tag}>{tag}</span>)}</td><td>{r.pass?<Badge value="Passed" tone="good"/>:r.misses.map(m=><span className="chip" key={m.key}>{m.key}</span>)}</td></tr>)}</Table>:<Empty>No applicants are in this role's pool.</Empty>}
    </Card>
    <div className="grid2">
      <Card title="Published candidates and interview order">
        {v.interviews.length?<Table headers={["Candidate","Stage","Rank"]}>{v.interviews.map(r=><tr key={r.id}><td>{r.name}<br/><code>{r.id}</code></td><td><Badge value={r.state}/>{r.slot&&<div className="mono">{when(r.slot.startsAt)} IST</div>}</td><td className="mono">{r.rank??"—"}</td></tr>)}</Table>:<Empty>Publish a shortlist to reveal selected identities.</Empty>}
        <form className="field" onSubmit={actForm(act,"interview",f=>({ids:list(str(f,"ids"))}),"Post-interview ranking saved.")}>
          <label className="full">Completed candidate IDs in preference order<input name="ids" required defaultValue={v.interviews.filter(i=>i.rank).map(i=>i.id).join(", ")}/></label><div className="full"><button disabled={busy||closed||!v.interviews.some(i=>i.slot&&+new Date(i.slot.endsAt)<=Date.now())}>Save interview ranking</button></div>
        </form>
      </Card>
      <Card title="IPRS compensation" extra={v.compensation&&<Badge value="Structured data captured" tone="good"/>}>
        <form className="field" key={j.id} onSubmit={actForm(act,"compensation",f=>{
          const values:Record<string,string|number>={currency:str(f,"currency"),locationType:str(f,"locationType"),country:str(f,"country"),sector:str(f,"sector"),functionRole:str(f,"functionRole"),city:str(f,"city")};
          for(const k of Object.keys(moneyKeys)) if(k!=="yearOneVested"||str(f,k)) values[k]=Math.round(num(f,k)*100);
          return {compensation:values};
        },"Compensation saved and eligible matched offers finalised.")}>
          <label>Currency<select name="currency" defaultValue={j.compensation?.currency??"INR"}><option>INR</option><option>USD</option></select></label>
          <label>Location type<select name="locationType" defaultValue={j.compensation?.locationType??"DOMESTIC"}><option>DOMESTIC</option><option>INTERNATIONAL</option></select></label>
          <label>Country code<input name="country" defaultValue={j.compensation?.country??"IN"} pattern="[A-Z]{2}" required/></label>
          {["sector","functionRole","city"].map(k=><label key={k}>{k==="functionRole"?"Function / role":label(k)}<input name={k} defaultValue={j.compensation?.[k]} required/></label>)}
          {Object.entries(moneyKeys).map(([k,name])=><label key={k}>{name}<input name={k} type="number" min="0" step=".01" defaultValue={j.compensation?.[k]!==undefined?Number(j.compensation[k])/100:k==="yearOneVested"?"":0} /></label>)}
          <div className="full"><button className="primary" disabled={busy}>Save compensation</button></div>
        </form>
        {v.compensation&&<p className="mono">Guaranteed {Number(v.compensation.totalGuaranteed)/100} · Year-1 MEP {Number(v.compensation.yearOneMEP)/100} {v.compensation.currency}</p>}
      </Card>
    </div>
  </>;
}

type OpsData=Extract<DashboardData,{heatmap:unknown}>;
function ClusterControl({clusters,act,busy,ops=false}:{clusters:Cluster[];act:Action;busy:boolean;ops?:boolean}) {
  return <Table headers={["Cluster","Preference deadline","Status","Operations"]}>{clusters.map(c=><tr key={c.id}><td>{c.label}</td><td className="mono">{when(c.closesAt)} IST</td>
    <td>{c.result?<><Badge value="MATHEMATICALLY STABLE" tone="good"/><div className="mono">{c.result.blockingPairs} blocking pairs · {c.result.matched} matched</div></>:<Badge value={c.clearedAt?"Cleared":+new Date(c.closesAt)>Date.now()?"Preferences open":"Ready to clear"}/>}</td>
    <td className="row">{ops&&!c.clearedAt&&+new Date(c.closesAt)>Date.now()&&<button disabled={busy} onClick={async()=>{const r=await act("autoSchedule",{clusterId:c.id});if(r)await act("notice",{},r.assigned+" assigned · "+r.unassigned+" unassigned.");}}>Optimize slots</button>}
      <button disabled={busy||!!c.clearedAt||+new Date(c.closesAt)>Date.now()} onClick={()=>void act("clear",{id:c.id},"Cluster cleared. Stability verified.")}>Run Gale-Shapley clear</button></td></tr>)}</Table>;
}
function OpsView({v,act,busy,demo}:{v:OpsData;act:Action;busy:boolean;demo:boolean}) {
  const applications=v.jobs.flatMap(j=>j.applications.map(ap=>({...ap,company:j.company})));
  const times=applications.filter(a=>a.slot).sort((a,b)=>String(a.slot?.startsAt).localeCompare(String(b.slot?.startsAt)));
  return <>
    <div className="metrics"><Metric title="Accessible pipelines" value={v.jobs.length}/><Metric title="Scheduled interviews" value={times.length}/><Metric title="Intervention required" value={v.heatmap.filter(s=>s.level==="INTERVENTION_REQUIRED").length}/><Metric title="Pending evidence" value={v.claims.length}/></div>
    <Card title="Recusal firewall" extra={<Badge value="Enabled" tone="good"/>}>
      <p className="muted">Pipelines involving your application or a declared conflict are sealed automatically.</p>
      <form className="row" onSubmit={actForm(act,"declareCOI",f=>({ids:list(str(f,"ids"))}),"Conflict declaration saved.")}>
        <label>Declared student IDs<input name="ids" defaultValue={v.coi.join(", ")}/></label><button disabled={busy}>Update disclosure</button>
      </form>
      {demo&&v.actor.id==="ops-conflict"&&<button className="mt-2" disabled={busy} onClick={()=>void act("schedule",{id:"app-live-bain-s01",panel:"Bain panel",room:"Room A",start:"2030-01-01T10:00:00+05:30",end:"2030-01-01T10:30:00+05:30",code:"TECHNICAL_DISRUPTION",reason:"Synthetic recusal firewall control test."})}>Test a sealed pipeline</button>}
    </Card>
    <Card title="Gale-Shapley clearing control room"><ClusterControl clusters={v.clusters} act={act} busy={busy} ops/></Card>
    <Card title="Day-0 room and panel matrix">
      <div className="timeline">{times.map(ap=><div className="slot" key={ap.id}><time>{when(ap.slot!.startsAt)} IST</time><div>{ap.slot!.room} · {ap.slot!.panel}</div><div>{ap.student.name} · {ap.company}</div></div>)}</div>
      {!times.length&&<Empty>No visible slots. Optimize an open cluster to start.</Empty>}
      <details><summary>Controlled scheduling override</summary>
        <form className="field" onSubmit={actForm(act,"schedule",f=>({id:str(f,"id"),room:str(f,"room"),panel:str(f,"panel"),start:inputTime(f,"start"),end:inputTime(f,"end"),code:str(f,"code"),reason:str(f,"reason")}),"Override recorded in the signed ledger.")}>
          <label>Interview<select name="id" required>{applications.filter(a=>["SHORTLISTED","SCHEDULED"].includes(a.state)).map(ap=><option key={ap.id} value={ap.id}>{ap.company} · {ap.student.name}</option>)}</select></label>
          <label>Panel<input name="panel" required/></label><label>Room<input name="room" required/></label>
          <label>Start, IST<input name="start" type="datetime-local" required/></label><label>End, IST<input name="end" type="datetime-local" required/></label>
          <label>Reason code<select name="code">{["MEDICAL_EMERGENCY_SWAP","TECHNICAL_DISRUPTION","RECRUITER_EXPLICIT_SPOT_ADD"].map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="full">Justification<textarea name="reason" required minLength={20} maxLength={500}/></label>
          <div className="full"><button disabled={busy}>Commit controlled override</button></div>
        </form>
      </details>
      <details>
        <summary>Swap two scheduled interviews</summary>
        <form className="field" onSubmit={actForm(act,"swap",f=>({firstId:str(f,"first"),secondId:str(f,"second"),code:str(f,"code"),reason:str(f,"reason")}),"Swap recorded in the signed ledger.")}>
          {["first","second"].map(x=><label key={x}>{label(x)} interview<select name={x} required>{times.map(ap=><option key={ap.id} value={ap.id}>{ap.company} · {ap.student.name} · {when(ap.slot!.startsAt)}</option>)}</select></label>)}
          <label>Reason code<select name="code"><option>MEDICAL_EMERGENCY_SWAP</option><option>TECHNICAL_DISRUPTION</option></select></label>
          <label className="full">Justification<textarea name="reason" minLength={20} maxLength={500} required/></label>
          <div className="full"><button disabled={busy||times.length<2}>Commit slot swap</button></div>
        </form>
      </details>
    </Card>
    <Card title="T−90 readiness heatmap">
      <Table headers={["Student","Case","Quant","Proof","Mock","Readiness","Mentor / diagnostics"]}>{v.heatmap.map(s=><tr key={s.student.id}>
        <td>{s.student.name}<br/><code>{s.student.id}</code></td>{[s.caseScore,s.quantScore,s.proofScore,s.mockScore].map((score,i)=><td key={i} className={"mono "+(score<50?"text-red-300":score<70?"text-amber-300":"text-emerald-300")}>{score}</td>)}
        <td><Badge value={s.level}/></td><td>
          <details><summary>{s.mentor??"Assign mentor"}</summary><form className="row" onSubmit={actForm(act,"mentor",f=>({id:s.student.id,mentor:str(f,"mentor")}),"Mentor assigned.")}><label>Faculty or alumni name<input name="mentor" defaultValue={s.mentor??""} required/></label><button disabled={busy}>Assign</button></form></details>
          <details><summary>Update diagnostic</summary><form className="field" onSubmit={actForm(act,"diagnose",f=>({id:s.student.id,...Object.fromEntries(["caseScore","quantScore","proofScore","mockScore"].map(k=>[k,num(f,k)]))}),"Readiness diagnostic saved.")}>
            {(["caseScore","quantScore","proofScore","mockScore"] as const).map(k=><label key={k}>{k.replace("Score"," score")}<input name={k} type="number" min="0" max="100" defaultValue={s[k]} required/></label>)}<div className="full"><button disabled={busy}>Save rubric inputs</button></div>
          </form></details>
        </td></tr>)}</Table>
    </Card>
    <Card title="Pending claim verification">
      {!v.claims.length&&<Empty>No claims await review.</Empty>}
      {v.claims.map(c=><details className="mb-2" key={c.id}><summary>{c.student?.name} · {c.facts.title} · {label(c.source)}</summary>
        <p><a href={c.evidenceUrl} target="_blank" rel="noreferrer">Open evidence</a></p><p>{c.facts.summary}</p>
        <form className="row" onSubmit={actForm(act,"verify",f=>({id:c.id,decision:str(f,"decision"),reason:str(f,"reason")}),"Evidence decision recorded.")}>
          <label>Decision<select name="decision"><option>VERIFIED</option><option>REJECTED</option></select></label><label>Reason<input name="reason" required minLength={3}/></label><button disabled={busy}>Record decision</button>
        </form>
      </details>)}
    </Card>
    <Card title="Recruiter CRM · three-year handover">
      <Table headers={["Company","Year","Cutoffs","Applications → shortlist","Offers → accepted","Six-month joining","Alumni / debrief"]}>{v.crm.map(r=><tr key={r.id}>
        <td>{r.company}</td><td className="mono">{r.year}</td><td className="mono">{Object.entries(r.cutoffs).map(([k,val])=>k+" "+String(val)).join(" · ")}</td>
        <td className="mono">{r.applications} → {r.shortlisted}</td><td className="mono">{r.offered} → {r.accepted}</td><td className="mono">{r.joinedAtSixMonths}/{r.accepted} · {Math.round(100*r.joinedAtSixMonths/(r.accepted||1))}%</td>
        <td><strong>{r.alumniChampion}</strong><br/>{r.interviewDebrief}</td>
      </tr>)}</Table>
    </Card>
  </>;
}
type AuditData=Extract<DashboardData,{ledger:Ledger[]}>;
function AuditView({v,act,busy}:{v:AuditData;act:Action;busy:boolean}) {
  const [integrity,setIntegrity]=useState<{valid:boolean;sequence:number}|null>(null);
  const [filter,setFilter]=useState("Market");
  const overrideCount=v.overrides.reduce((n,x)=>n+x._count,0);
  const marketCount=(tag:string)=>v.heads.find(x=>x.group.includes(" / Market / "+tag))?.count??0;
  const fmt=(value:number,currency:string)=>new Intl.NumberFormat(currency==="INR"?"en-IN":"en-US",{style:"currency",currency,maximumFractionDigits:2}).format(value/100);
  async function check() {
    setIntegrity(null);
    try {
      const res=await fetch(api+"?view=verifyLedger",{cache:"no-store"});
      if(!res.ok)throw new Error((await res.json()).error);
      setIntegrity(await res.json());
    } catch(error) {await act("notice",{},error instanceof Error?error.message:"Verification failed.");}
  }
  return <>
    <div className="metrics"><Metric title="Domestic finalised" value={marketCount("DOMESTIC")}/><Metric title="International finalised" value={marketCount("INTERNATIONAL")}/><Metric title="Override alerts" value={overrideCount}/><Metric title="Ledger entries" value={v.head.sequence}/></div>
    <div className="grid2">
      <Card title="Override concentration">
        {!v.overrides.length&&<Empty>No high-severity coordinator events are recorded.</Empty>}
        {v.overrides.map(x=><div className="concentration" key={x.actorId}><span>{x.actorId}</span><div className="bar" style={{width:100*x._count/(overrideCount||1)+"%"}}/><span className="mono">{x._count}</span></div>)}
      </Card>
      <Card title="Encrypted coercion inbox" extra={<Badge value={String(v.reports.length)+" flags"} tone={v.reports.length?"bad":"good"}/>}>
        {v.reports.length?v.reports.map(report=><div className="border-b border-slate-800 py-2" key={report.id}><small className="mono">Anonymous · {report.id.slice(0,8)}</small><p>{report.message}</p></div>):<Empty>No flags have been submitted.</Empty>}
      </Card>
    </div>
    <Card title="Live IPRS compensation audit" extra={<div className="row"><a className="button" href={api+"?view=iprs"}>Export JSON</a><a className="button" href={api+"?view=iprs&format=csv"}>Export CSV</a></div>}>
      <div className="row mb-3"><label>Breakdown<select value={filter} onChange={e=>setFilter(e.target.value)}>{["Market","Sector","Function","Location"].map(x=><option key={x}>{x}</option>)}</select></label><span>{v.missingCompensation} matched offers pending compensation</span></div>
      <Table headers={["Group","Offers","Component","Minimum","Maximum","Mean","Median"]}>{v.heads.filter(r=>r.group.includes(" / "+filter+" / ")).flatMap(r=>(["fixedYearly","oneTime","totalGuaranteed","yearOneMEP"] as const).map((k,i)=>{
        const currency=r.group.split(" / ")[0],pretty={fixedYearly:"Fixed yearly cash",oneTime:"One-time cash",totalGuaranteed:"Guaranteed total",yearOneMEP:"Year-1 MEP"};
        return <tr key={r.group+k}><td>{i===0?r.group.replace(" / "+filter+" / "," · "):""}</td><td className="mono">{i===0?r.count:""}</td><td>{pretty[k]}</td>{(["min","max","mean","median"] as const).map(j=><td className="mono" key={j}>{fmt(r[k][j],currency)}</td>)}</tr>;
      }))}</Table>
      {!v.heads.length&&<Empty>No finalised offers with compensation.</Empty>}
      <p className="muted mt-2">Implementation profile for institutional review. <a href="https://www.iima.ac.in/academics/mba/career-and-placement" target="_blank" rel="noreferrer">IPRS reference</a></p>
    </Card>
    <Card title="SHA-256 ledger integrity" extra={<button className="primary" onClick={()=>void check()}>Verify chain integrity</button>}>
      <p className="mono muted">Head {v.head.ledgerHead||"genesis"}</p>
      {integrity&&<p role="status"><Badge value={integrity.valid?"Verified · "+integrity.sequence+" entries":"Integrity failure"} tone={integrity.valid?"good":"bad"}/></p>}
      <Table headers={["Sequence","Event","Actor / role","Recorded (IST)","Hash / data"]}>{v.ledger.map(e=><tr key={e.sequence}><td className="mono">{e.sequence}</td><td>{label(e.event)}{e.severity==="HIGH_OVERRIDE"&&<div><Badge value={e.severity}/></div>}</td><td>{e.actorId}<br/><small>{label(e.actorRole)}</small></td><td className="mono">{when(e.at)}</td><td><details className="payload"><summary><code>{e.hash.slice(0,18)}…</code></summary><code>{e.hash}</code><pre>{JSON.stringify(e.payload,null,2)}</pre></details></td></tr>)}</Table>
    </Card>
    {v.chair&&<>
      <Card title="Cluster settlement and placement policy">
        <ClusterControl clusters={v.clusters} act={act} busy={busy}/>
        <form className="row mt-3" onSubmit={actForm(act,"policy",f=>({policy:str(f,"policy")}),"Cluster policy recorded.")}><label>Offer policy<select name="policy" defaultValue={v.institution.policy}><option value="ONE_STUDENT_ONE_OFFER">One student, one offer</option><option value="ALLOW_SINGLE_DREAM_UPGRADE">Allow one dream upgrade</option></select></label><button disabled={busy}>Apply policy</button></form>
        <div className="row mt-3"><button disabled={busy} onClick={()=>void act("releaseOptOuts",{},"Due opt-outs processed.")}>Process due opt-outs</button><button disabled={busy} onClick={()=>void act("issuePassports",{},"Eligible Day-3 passports issued.")}>Issue due passports</button><a className="button" href="/passport">Open referral directory</a></div>
      </Card>
      <Card title="PPO exceptions and alumni referrals">
        {v.ppo.map(s=><form className="row my-2" key={s.id} onSubmit={actForm(act,"ppoException",f=>({id:s.id,reason:str(f,"reason")}),"Dean-signed exception recorded.")}>
          <p>{s.name}</p><label>Exception reason<input name="reason" required minLength={3} disabled={s.ppoException}/></label><button disabled={busy||s.ppoException}>{s.ppoException?"Exception signed":"Sign exception"}</button>
        </form>)}
        <h3 className="mt-4">Referral requests</h3>
        {!v.referrals.length&&<Empty>No pending referral introductions.</Empty>}
        {v.referrals.map(r=><div className="row my-2" key={r.id}><strong>{r.requester}</strong><span>{r.email}</span><Badge value={r.state}/><a href={"/passport/"+r.passportId}>Passport</a>
          <button disabled={busy||r.state!=="REQUESTED"} onClick={()=>void act("reviewReferral",{id:r.id,state:"INTRO_READY"},"Referral marked ready for institutional introduction.")}>Approve intro</button>
        </div>)}
      </Card>
    </>}
  </>;
}

export function Workspace() {
  const [value,setValue]=useState<DashboardData|null>(null),[demo,setDemo]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const actionInFlight=useRef(false);
  const abort=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    abort.current?.abort();
    const controller=new AbortController();abort.current=controller;
    try {
      const response=await fetch(api+"?view=dashboard",{signal:controller.signal,cache:"no-store"});
      if(response.status===401){setValue(null);return;}
      const result=await response.json();
      if(!response.ok)throw new Error(result.error??"Dashboard request failed.");
      setValue(result as DashboardData);
    } catch(error) {
      if(!controller.signal.aborted) setError(error instanceof Error?error.message:"Dashboard request failed.");
    } finally {if(!controller.signal.aborted)setLoading(false);}
  },[]);
  useEffect(()=>{
    void fetch(api+"?view=info",{cache:"no-store"}).then(r=>r.json()).then(x=>setDemo(!!x.demo)).catch(()=>{});
    void refresh();return ()=>abort.current?.abort();
  },[refresh]);
  const act:Action=useCallback(async(action,params={},notice)=>{
    if(action==="notice"){setMessage(notice??"");return {};}
    if(actionInFlight.current)return null;
    actionInFlight.current=true;
    setBusy(true);setError("");setMessage("");
    try {
      const response=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...params})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error??"Action failed.");
      if(!(action==="demo"&&params.link))await refresh();
      setMessage(notice??"");
      return result as Record<string,unknown>;
    }catch(error){setError(error instanceof Error?error.message:"Action failed.");return null;}finally{actionInFlight.current=false;setBusy(false);}
  },[refresh]);
  const demoRole=(role:Role,variant?:string)=>void act("demo",{role,variant});
  return <>
    <header className="top"><a className="logo" href="/"><span className="mark" aria-hidden="true">CP</span>ClearPlace OS</a>
      <div className="row">
        {demo&&<><Badge value="Synthetic demo"/><label>Persona<select aria-label="Switch persona" value={value?.actor.role??""} disabled={busy} onChange={e=>demoRole(e.target.value as Role)}>
          <option value="" disabled>Choose persona</option>{roles.map(r=><option key={r} value={r}>{persona[r]}</option>)}
        </select></label></>}
        {demo&&value?.actor.role==="PLACECOM_OPS"&&<label className="inline"><input type="checkbox" checked={value.actor.id==="ops-conflict"} disabled={busy} onChange={e=>demoRole("PLACECOM_OPS",e.target.checked?"conflict":"clean")}/> Show applicant conflict</label>}
        {demo&&value?.actor.role==="STUDENT"&&<label>Student scenario<select aria-label="Student scenario" value={value.actor.id} disabled={busy} onChange={e=>demoRole("STUDENT",e.target.value.replace("student-",""))}>
          <option value="student-demo">Active opt-out</option><option value="student-candidate">Active candidate</option><option value="student-passport">Talent passport</option><option value="student-ppo">PPO hard-lock</option>
        </select></label>}
        {value&&<button disabled={busy} onClick={()=>void act("logout",{},"Signed out.")}>Sign out</button>}
      </div>
    </header>
    <main className="shell">
      {error&&<div role="alert" className="message error">{error}</div>}
      {message&&<div role="status" className="message">{message}</div>}
      {loading?<p role="status">Loading ClearPlace OS…</p>:!value?<div className="landing">
        <div className="eyebrow">Institutional placement clearinghouse</div><h1>ClearPlace OS</h1>
        <p className="muted">Verified evidence, role-fit matching and accountable cluster decisions for B-school placements.</p>
        {demo?<Card title="Open the synthetic campus"><div className="row">{roles.map(role=><button className={role==="STUDENT"?"primary":""} disabled={busy} key={role} onClick={()=>demoRole(role)}>{persona[role]}</button>)}</div></Card>:
          <Card title="Institution sign-in"><form className="field" onSubmit={actForm(act,"login",f=>({userId:str(f,"userId"),password:str(f,"password")}),"Signed in.")}><label>User ID<input name="userId" autoComplete="username" required/></label><label>Password<input type="password" name="password" autoComplete="current-password" required/></label><div className="full"><button className="primary" disabled={busy}>Sign in</button></div></form><small>Recruiters enter through their role-scoped link.</small></Card>}
        <a href="/passport">Verified talent directory</a>
      </div>:<>
        <div className="hero"><div className="eyebrow">{value.institution.name} · {persona[value.actor.role]}</div><h1>{value.actor.role==="RECRUITER_MAGIC_LINK"&&"job" in value?value.job.company+" · "+value.job.title:({
          STUDENT:"My placement workspace",PLACECOM_OPS:"Placement operations",DEAN_AUDITOR:"Institutional audit",EXTERNAL_IPRS_AUDITOR:"IPRS audit review",RECRUITER_MAGIC_LINK:"Recruiter workspace"
        })[value.actor.role]}</h1><p className="muted">{value.actor.name}</p></div>
        {"student" in value&&<StudentView key={value.actor.id} v={value} act={act} demo={demo} busy={busy}/>}
        {"job" in value&&<RecruiterView key={value.job.id} v={value} act={act} demo={demo} busy={busy}/>}
        {"heatmap" in value&&<OpsView key={value.actor.id} v={value} act={act} demo={demo} busy={busy}/>}
        {"ledger" in value&&<AuditView key={value.actor.id} v={value} act={act} busy={busy}/>}
      </>}
    </main>
  </>;
}
