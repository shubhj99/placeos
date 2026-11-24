import assert from "node:assert/strict";

const base=process.env.CLEARPLACE_SMOKE_URL??"http://127.0.0.1:3000";
const api=base+"/api/place";
const handlers=process.env.CLEARPLACE_SMOKE_IN_PROCESS==="1"?await import("../app/api/place/route.ts"):null;
const send=(url,init)=>handlers?(init?.method==="POST"?handlers.POST:handlers.GET)(new Request(url,init)):fetch(url,init);
let cookie="";
let checks=0;
async function request(view,body,status=200){
  const response=await send(api+(view?"?view="+view:""),body?{method:"POST",
    headers:{origin:base,"content-type":"application/json",cookie},body:JSON.stringify(body)}:{headers:{cookie}});
  const issued=response.headers.get("set-cookie");
  if(issued)cookie=issued.split(";")[0];
  const value=response.headers.get("content-type")?.includes("json")?await response.json():await response.text();
  assert.equal(response.status,status,JSON.stringify(value).slice(0,1000));
  checks++;
  return value;
}
const action=(action,options={},status=200)=>request("",{action,...options},status);
const demo=(role,variant)=>action("demo",{role,variant});
assert.equal((await request("info")).demo,true);
await request("dashboard",null,401);
await demo("STUDENT","candidate");
const student=await request("dashboard");
assert.equal(student.student.name,"Aanya Mehta");
const facts=await request("resumeJSON");
assert.ok(facts.facts.length>0&&!JSON.stringify(facts).includes("unverified-should-never-appear"));
assert.ok((await request("resume")).startsWith("%PDF-"));
await demo("STUDENT","ppo");
await action("apply",{id:"live-tas"},409);
await demo("STUDENT");
assert.equal((await request("dashboard")).student.optOut.state,"COOLING");
await demo("RECRUITER_MAGIC_LINK");
const recruiter=await request("dashboard");
assert.equal(recruiter.job.id,"live-bain");assert.equal(recruiter.job.shortlist[0].version,2);
assert.ok(!JSON.stringify(recruiter.preview).includes("Aanya Mehta"));
const signed=await request("diff&id=live-bain");
assert.equal(signed.versions.length,2);assert.ok(signed.versions.every(x=>x.verified));
const link=await action("demo",{role:"RECRUITER_MAGIC_LINK",variant:"live-gs",link:true},201);
if(!handlers){const entry=await fetch(base+link.url);assert.equal(entry.status,200);checks++;}
await action("magic",{token:link.url.split("/").at(-1)});
assert.equal((await request("dashboard")).job.id,"live-gs");
await action("magic",{token:link.url.split("/").at(-1)},401);
await demo("PLACECOM_OPS","conflict");
const ops=await request("dashboard");
assert.ok(!ops.jobs.some(j=>j.id==="live-bain"));assert.ok(!("reports" in ops));
await request("iprs",null,403);
const result=await action("schedule",{id:"app-live-bain-s01",room:"Room A",panel:"Bain panel",start:"2030-01-01T10:00:00+05:30",
  end:"2030-01-01T10:30:00+05:30",code:"TECHNICAL_DISRUPTION",reason:"Synthetic conflict verification only."},403);
assert.equal(result.error,"RECUSAL_FIREWALL_TRIGGERED");
await demo("EXTERNAL_IPRS_AUDITOR");
const auditor=await request("dashboard");
assert.equal(auditor.reports.length,1);assert.ok(auditor.ledger.some(x=>x.event==="RECUSAL_BLOCK"));
assert.equal(auditor.heads.find(x=>x.group==="INR / Market / DOMESTIC").count,10);
assert.equal(auditor.heads.find(x=>x.group==="USD / Market / INTERNATIONAL").count,2);
assert.match(await request("iprs&format=csv"),/yearOneMEP_median/);
assert.equal((await request("verifyLedger")).valid,true);
await action("clear",{id:"day0-alpha"},403);
const directory=await request("directory");
assert.equal(directory.length,5);
if(!handlers){assert.equal((await fetch(base+"/passport/"+directory[0].publicId)).status,200);checks++;}
if(process.env.CLEARPLACE_SMOKE_MUTATIONS==="1"){
  await demo("PLACECOM_OPS","clean");
  const scheduled=await action("autoSchedule",{clusterId:"live-rehearsal"});
  assert.ok(scheduled.assigned>0&&scheduled.unassigned===0);
  await demo("DEAN_AUDITOR");
  const cleared=await action("clear",{id:"day0-alpha"});
  assert.ok(cleared.assignments.length>0);assert.deepEqual(cleared.blockingPairs,[]);
  assert.deepEqual(await action("clear",{id:"day0-alpha"}),cleared);
  assert.equal((await request("verifyLedger")).valid,true);
}
await action("logout");
await request("dashboard",null,401);
console.log("Synthetic HTTP smoke passed ("+checks+" status checks plus role, workflow and integrity assertions).");
