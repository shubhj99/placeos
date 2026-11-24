import { timingSafeEqual } from "node:crypto";
import { allow,append,assert,Problem,scoped,pg,type Actor,type DB } from "./db";
import { compensationSchema,type Command } from "./contracts";
import { blindId,canonicalJSON,decrypt,encrypt,sha,signed,totp } from "./crypto";
import { newId,optOutExpired,pipelineAllowed,recruiterJob,shortlistPreview,studentResume } from "./service";
import { compensationHeads,deferredAcceptance,type Market } from "./workflow";
import { gapTags } from "./scoring";
import { SLOT_MS,collision,insideWindow,optimizeSlots,type Slot } from "../lib/scheduler/slotOptimizer";

const DAY=86400000;
const active=["APPLIED","SHORTLISTED","WAITLISTED","SCHEDULED","INTERVIEW_RANKED"];
type PublicationEntry={blindId:string;state:"SHORTLISTED"|"WAITLISTED"};
type Result={assignments:{studentId:string;jobId:string}[];waitlists:Record<string,string[]>};
const distinct=(ids:string[])=>new Set(ids).size===ids.length;

async function studentFor(tx:DB,a:Actor) {
  allow(a,"STUDENT");
  assert(a.studentId,403,"Student account required.");
  return tx.student.findFirstOrThrow({where:{id:a.studentId,institutionId:a.institutionId},include:{optOut:true}});
}
async function placedEligibility(tx:DB,institutionId:string,student:{id:string;placed:boolean;dreamUsed:boolean;placementTier:number|null},job:{tier:number;dream:boolean}) {
  if(!student.placed) return true;
  const policy=await tx.institution.findUniqueOrThrow({where:{id:institutionId},select:{policy:true}});
  if(policy.policy!=="ALLOW_SINGLE_DREAM_UPGRADE"||!job.dream||student.dreamUsed) return false;
  return job.tier>(student.placementTier??Infinity);
}
function stillOpen(cluster:{closesAt:Date;clearedAt:Date|null}) {
  assert(!cluster.clearedAt&&cluster.closesAt>new Date(),409,"Cluster inputs are frozen after close.");
}
async function saveShortlist(tx:DB,a:Actor,jobId:string,version:number,entries:PublicationEntry[],previous:string|null,added:string[],reason:string,justification?:string) {
  const diff={from:version-1,to:version,previous,added,reason,timestamp:new Date().toISOString(),signer:a.id};
  const hash=sha(canonicalJSON({jobId,version,entries,diff}));
  const ledger=await append(tx,a,version===1?"SHORTLIST_PUBLISHED":"SHORTLIST_SPOT_ADD",jobId,{version,hash,diff,...(justification?{justification}:{})},
    version===1?"NORMAL":"HIGH_OVERRIDE");
  await tx.shortlist.create({data:{jobId,version,entries,diff,eventHash:ledger.hash,signature:signed(hash)}});
  return {version,hash};
}

async function publish(tx:DB,a:Actor,input:Extract<Command,{action:"publish"}>) {
  const {job,byBlind,result,fingerprint}=await shortlistPreview(tx,a);
  stillOpen(job.cluster);
  assert(!job.shortlist.length,409,"Use a signed spot-add to revise this shortlist.");
  assert(fingerprint===input.expected,409,"Ranking has changed. Refresh the preview and confirm publication.");
  const passing=result.rows.filter(r=>r.pass);
  assert(input.count<=passing.length,409,"Shortlist size exceeds the eligible pool.");
  const entries=passing.slice(0,input.count+input.buffer).map((row,i)=>({blindId:row.blindId,state:i<input.count?"SHORTLISTED" as const:"WAITLISTED" as const}));
  const chosen=new Map(entries.map(e=>[e.blindId,e.state]));
  const sample=passing.slice(0,input.count).map(r=>r.tags);
  for(const row of result.rows) {
    const ap=byBlind.get(row.blindId)!;
    const state=chosen.get(row.blindId)??"REJECTED";
    const diagnostic=state!=="REJECTED"?undefined:row.pass?
      {stage:"SEMANTIC_RANK",missingTags:gapTags(row.tags,sample),privacySuppressed:sample.length<5,passCount:result.passCount,total:result.total}:
      {stage:"HARD_FILTER",misses:row.misses,passCount:result.passCount,total:result.total};
    await tx.application.update({where:{id:ap.id},data:{state,diagnostic}});
  }
  return saveShortlist(tx,a,job.id,1,entries,null,entries.map(x=>x.blindId),"RECRUITER_PUBLICATION");
}

async function clearCluster(tx:DB,a:Actor,clusterId:string) {
  allow(a,"DEAN_AUDITOR","PLACECOM_OPS");
  const cluster=await tx.cluster.findFirst({where:{id:clusterId,institutionId:a.institutionId},include:{jobs:{include:{compensation:true}},preferences:true}});
  assert(cluster,404,"Cluster not found.");
  if(a.role==="PLACECOM_OPS") {
    const blocked=await tx.$queryRaw<{count:bigint}[]>`SELECT COUNT(*) AS count FROM "OpsPipelineBlocks" WHERE "opsId"=${a.id} AND "clusterId"=${clusterId}`;
    if(Number(blocked[0]?.count)>0) throw new Problem(403,"RECUSAL_FIREWALL_TRIGGERED",clusterId);
  }
  if(cluster.clearedAt) return cluster.result;
  assert(cluster.closesAt<=new Date(),409,"Close the preference window before clearing.");
  const apps=await tx.application.findMany({where:{job:{clusterId,institutionId:a.institutionId},state:"INTERVIEW_RANKED"},include:{student:{include:{optOut:true}},job:true},
    orderBy:[{interviewRank:"asc"},{id:"asc"}]});
  const acceptable:typeof apps=[];
  for(const ap of apps) if((!ap.student.ppoAccepted||ap.student.ppoException)&&!["COOLING","RELEASED"].includes(ap.student.optOut?.state??"")&&
    await placedEligibility(tx,a.institutionId,ap.student,ap.job)) acceptable.push(ap);
  const eligibleByStudent=Map.groupBy(acceptable,x=>x.studentId);
  const market:Market={students:cluster.preferences.filter(p=>eligibleByStudent.has(p.studentId)).map(p=>({id:p.studentId,
    choices:(p.jobIds as string[]).filter(j=>eligibleByStudent.get(p.studentId)!.some(x=>x.jobId===j))})),
    roles:cluster.jobs.map(j=>({id:j.id,capacity:j.capacity,preferences:acceptable.filter(ap=>ap.jobId===j.id).map(ap=>ap.studentId)}))};
  const result=deferredAcceptance(market);
  assert(!result.blockingPairs.length,500,"Stability verification failed.");
  const winner=new Map(result.assignments.map(x=>[x.studentId,x.jobId]));
  for(const ap of apps) {
    const selected=winner.get(ap.studentId)===ap.jobId;
    const compensation=cluster.jobs.find(j=>j.id===ap.jobId)?.compensation;
    await tx.application.update({where:{id:ap.id},data:{state:selected?(compensation?"FINALIZED":"MATCHED"):"UNMATCHED",
      compensationSnapshot:selected&&compensation?compensation:undefined}});
    if(!selected) continue;
    if(ap.student.placed) {
      const previous=await tx.application.findFirst({where:{studentId:ap.studentId,id:{not:ap.id},state:{in:["MATCHED","FINALIZED"]}},
        include:{job:{include:{cluster:true,compensation:true}}}});
      if(!previous&&a.role==="PLACECOM_OPS") throw new Problem(403,"RECUSAL_FIREWALL_TRIGGERED",clusterId);
      assert(previous,409,"The existing seat is unavailable. A dream upgrade must release it atomically.");
      {
        await tx.application.update({where:{id:previous.id},data:{state:"RELEASED"}});
        const previousWait=(previous.job.cluster.result as Result|null)?.waitlists[previous.jobId]??[];
        for(const studentId of previousWait) {
          if(winner.has(studentId)) continue;
          const alternate=await tx.application.findFirst({where:{jobId:previous.jobId,studentId,state:"UNMATCHED",student:{placed:false,
            AND:[{OR:[{ppoAccepted:false},{ppoException:true}]},{OR:[{optOut:{is:null}},{optOut:{is:{state:{notIn:["COOLING","RELEASED"]}}}}]}]
          }}});
          if(!alternate) continue;
          await tx.application.update({where:{id:alternate.id},data:{state:previous.job.compensation?"FINALIZED":"MATCHED",compensationSnapshot:previous.job.compensation??undefined}});
          await tx.student.update({where:{id:studentId},data:{placed:true,placementTier:previous.job.tier}});
          await append(tx,a,"WAITLIST_BACKFILL",alternate.id,{job:previous.jobId,released:previous.id});
          break;
        }
        await append(tx,a,"DREAM_UPGRADE",ap.id,{released:previous.id,from:previous.jobId,to:ap.jobId});
      }
    }
    await tx.student.update({where:{id:ap.studentId},data:{placed:true,placementTier:ap.job.tier,dreamUsed:ap.student.placed||ap.student.dreamUsed}});
  }
  const clearedAt=new Date();
  await tx.cluster.update({where:{id:clusterId},data:{clearedAt,result}});
  await append(tx,a,"CLUSTER_CLEARED",clusterId,{...result,marketHash:sha(canonicalJSON(market))});
  return result;
}

async function releaseOptOuts(tx:DB,a:Actor,now=new Date()) {
  const ids=await optOutExpired(tx,a,now);
  for(const studentId of ids) {
    await tx.optOut.update({where:{studentId},data:{state:"RELEASED"}});
    await tx.application.updateMany({where:{studentId,state:{in:active}},data:{state:"WITHDRAWN"}});
    await append(tx,a,"OPT_OUT_RELEASED","vault",{coolingCompleted:true});
  }
  return {released:ids.length};
}
async function issuePassports(tx:DB,a:Actor) {
  const institution=await tx.institution.findUniqueOrThrow({where:{id:a.institutionId}});
  if(institution.day3>new Date()) return {issued:0};
  const students=await tx.student.findMany({where:{institutionId:a.institutionId,placed:false,ppoAccepted:false,passport:{is:null},
    OR:[{optOut:{is:null}},{optOut:{is:{state:{notIn:["COOLING","RELEASED"]}}}}]},
    include:{claims:{where:{status:"VERIFIED",source:{in:["REGISTRAR_API","EPFO_PAYSLIP_OCR"]}},orderBy:{id:"asc"}}}});
  for(const s of students) {
    const publicId=newId();
    const snapshot={id:publicId,name:s.name,background:s.background,issuer:institution.name,issuedAt:new Date().toISOString(),
      claims:s.claims.map(c=>({kind:c.kind,source:c.source,facts:c.facts,
        ...(c.kind==="PROOF_OF_WORK_PROJECT"?{proof:c.evidenceUrl}:{})}))};
    const signature=signed(sha(canonicalJSON(snapshot)));
    await tx.passport.create({data:{studentId:s.id,publicId,snapshot,signature,issuedAt:new Date(snapshot.issuedAt)}});
    await append(tx,a,"PASSPORT_ISSUED",publicId,{signature});
  }
  return {issued:students.length};
}

async function occupiedSlots(tx:DB,a:Actor):Promise<Slot[]> {
  const rows=pg?await tx.$queryRaw<{id:string;studentId:string;panel:string;room:string;start:Date;end:Date}[]>`SELECT * FROM clearplace_busy_slots()`:
    await tx.$queryRaw<{id:string;studentId:string;panel:string;room:string;start:Date|number;end:Date|number}[]>`
      SELECT s."applicationId" id,ap."studentId",s.panel,s.room,s."startsAt" start,s."endsAt" end
      FROM "InterviewSlot" s JOIN "Application" ap ON ap.id=s."applicationId" JOIN "Job" j ON j.id=ap."jobId"
      WHERE j."institutionId"=${a.institutionId} AND ap.state NOT IN ('WITHDRAWN','RELEASED','REJECTED','UNMATCHED')`;
  return rows.map(x=>({...x,jobId:"",start:+new Date(x.start),end:+new Date(x.end)}));
}
async function setSlot(tx:DB,a:Actor,slot:Slot) {
  const data={actorId:a.id,panel:slot.panel,room:slot.room,startsAt:new Date(slot.start),endsAt:new Date(slot.end)};
  await tx.interviewSlot.upsert({where:{applicationId:slot.id},create:{applicationId:slot.id,...data},update:data});
  await tx.application.update({where:{id:slot.id},data:{state:"SCHEDULED"}});
}
export async function maintenance(a:Actor) {
  return scoped(a,true,async tx=>({...await releaseOptOuts(tx,a),...await issuePassports(tx,a)}));
}

export async function execute(a:Actor,input:Command,demo=false) {
  try {return await scoped(a,true,async tx=>{
    switch(input.action) {
      case "claim": {
        const s=await studentFor(tx,a);
        const id=newId();
        const source=demo?input.claim.source:"MANUAL_PROOF";
        await tx.verifiedClaim.create({data:{id,studentId:s.id,...input.claim,source}});
        await append(tx,a,"CLAIM_DRAFTED",id,{kind:input.claim.kind,source});
        return {id};
      }
      case "editDraft":
      case "deleteDraft": {
        const s=await studentFor(tx,a);
        const draft=await tx.verifiedClaim.findFirst({where:{id:input.id,studentId:s.id,status:"DRAFT"}});
        assert(draft,404,"Draft claim not found.");
        if(input.action==="editDraft") {
          const previousHash=sha(canonicalJSON(draft.facts));
          const source=demo?input.claim.source:"MANUAL_PROOF";
          await tx.verifiedClaim.update({where:{id:draft.id},data:{...input.claim,source}});
          await append(tx,a,"CLAIM_DRAFT_EDITED",draft.id,{previousHash,nextHash:sha(canonicalJSON(input.claim.facts))});
        } else {
          await tx.verifiedClaim.delete({where:{id:draft.id}});
          await append(tx,a,"CLAIM_DRAFT_DISCARDED",draft.id,{kind:draft.kind});
        }
        return {};
      }
      case "submitClaim": {
        const s=await studentFor(tx,a);
        const claim=await tx.verifiedClaim.findFirst({where:{id:input.id,studentId:s.id,status:"DRAFT"}});
        assert(claim,404,"Draft claim not found.");
        await tx.verifiedClaim.update({where:{id:input.id},data:{status:"PENDING"}});
        await append(tx,a,"CLAIM_SUBMITTED",input.id,{from:"DRAFT",to:"PENDING"});
        return {};
      }
      case "verify": {
        allow(a,"PLACECOM_OPS","DEAN_AUDITOR");
        const claim=await tx.verifiedClaim.findFirst({where:{id:input.id,status:"PENDING",student:{institutionId:a.institutionId}}});
        assert(claim,404,"Pending claim not found.");
        assert(claim.studentId!==a.studentId&&!await tx.recusal.findUnique({where:{opsId_studentId:{opsId:a.id,studentId:claim.studentId}}}),403,"A conflicted reviewer cannot verify this claim.");
        await tx.verifiedClaim.update({where:{id:input.id},data:{status:input.decision,decidedAt:new Date()}});
        await append(tx,a,"CLAIM_REVIEWED",input.id,{from:"PENDING",to:input.decision,reason:input.reason});
        return {};
      }
      case "diagnose":
      case "mentor": {
        allow(a,"PLACECOM_OPS","DEAN_AUDITOR");
        const previous=await tx.readiness.findFirst({where:{studentId:input.id,student:{institutionId:a.institutionId}}});
        assert(previous,404,"Readiness record not found.");
        const changes=input.action==="mentor"?{mentor:input.mentor}:{caseScore:input.caseScore,quantScore:input.quantScore,proofScore:input.proofScore,mockScore:input.mockScore};
        await tx.readiness.update({where:{studentId:input.id},data:changes});
        await append(tx,a,input.action==="mentor"?"MENTOR_ASSIGNED":"READINESS_UPDATED",input.id,{changes});
        return {};
      }
      case "apply": {
        const s=await studentFor(tx,a);
        assert((!s.ppoAccepted||s.ppoException)&&s.optOut?.state!=="RELEASED",409,"Application blocked by placement policy.");
        const job=await tx.job.findFirst({where:{id:input.id,institutionId:a.institutionId},include:{cluster:true,shortlist:{take:1}}});
        assert(job,404,"Role not found.");
        stillOpen(job.cluster);
        assert(!job.shortlist.length&&await placedEligibility(tx,a.institutionId,s,job),409,"Applications for this role are closed or restricted.");
        const existing=await tx.application.findUnique({where:{jobId_studentId:{jobId:job.id,studentId:s.id}}});
        if(existing) {
          if(existing.state==="WITHDRAWN") {
            await tx.application.update({where:{id:existing.id},data:{state:"APPLIED"}});
            await append(tx,a,"APPLICATION_REOPENED",existing.id,{from:"WITHDRAWN",to:"APPLIED"});
          }
          return {id:existing.id};
        }
        const id=newId();
        await tx.application.create({data:{id,jobId:job.id,studentId:s.id}});
        await append(tx,a,"APPLICATION_SUBMITTED",id,{job:job.id});
        return {id};
      }
      case "withdraw": {
        const s=await studentFor(tx,a);
        const ap=await tx.application.findFirst({where:{id:input.id,studentId:s.id,state:"APPLIED"},include:{job:{include:{cluster:true}}}});
        assert(ap,404,"An open application is required.");
        stillOpen(ap.job.cluster);
        await tx.application.update({where:{id:ap.id},data:{state:"WITHDRAWN"}});
        await append(tx,a,"APPLICATION_WITHDRAWN",ap.id,{from:"APPLIED",to:"WITHDRAWN"});
        return {};
      }
      case "ppo":
      case "ppoException": {
        allow(a,"DEAN_AUDITOR");
        const student=await tx.student.findFirst({where:{id:input.id,institutionId:a.institutionId}});
        assert(student,404,"Student not found.");
        if(input.action==="ppo") {
          assert(!student.placed,409,"A matched student cannot be hard-locked by a PPO.");
          await tx.application.updateMany({where:{studentId:student.id,state:{in:active}},data:{state:"WITHDRAWN"}});
          await tx.student.update({where:{id:student.id},data:{ppoAccepted:true,ppoException:false}});
          await append(tx,a,"PPO_ACCEPTED",student.id,{from:student.ppoAccepted,to:true});
        }else {
          assert(student.ppoAccepted,409,"Student has no accepted PPO.");
          await tx.student.update({where:{id:student.id},data:{ppoException:true}});
          await append(tx,a,"PPO_EXCEPTION_SIGNED",student.id,{reason:input.reason},"HIGH_OVERRIDE");
        }
        return {};
      }
      case "declareCOI": {
        allow(a,"PLACECOM_OPS");
        assert(distinct(input.ids),400,"Remove duplicate students.");
        const count=await tx.student.count({where:{institutionId:a.institutionId,id:{in:input.ids}}});
        assert(count===input.ids.length,400,"Unknown student in declaration.");
        const previous=await tx.recusal.findMany({where:{opsId:a.id},select:{studentId:true}});
        // Conflicts cannot be self-revoked during a season.
        assert(previous.every(x=>input.ids.includes(x.studentId)),409,"Existing declarations require institution review to remove.");
        for(const studentId of input.ids.filter(id=>!previous.some(x=>x.studentId===id))) await tx.recusal.create({data:{opsId:a.id,studentId}});
        await append(tx,a,"COI_DECLARED",a.id,{count:input.ids.length});
        return {};
      }
      case "setup": {
        const job=await recruiterJob(tx,a);
        stillOpen(job.cluster);
        assert(!job.shortlist.length,409,"Matching inputs are frozen after publication.");
        await tx.job.update({where:{id:job.id},data:input.setup});
        await append(tx,a,"ROLE_MATCH_PROFILE_SAVED",job.id,{inputHash:sha(canonicalJSON(input.setup)),benchmarks:input.setup.benchmarks.length});
        return {};
      }
      case "publish": return publish(tx,a,input);
      case "spotAdd": {
        const {job,byBlind,result}=await shortlistPreview(tx,a);
        stillOpen(job.cluster);
        const previous=job.shortlist[0],ap=byBlind.get(input.blindId);
        assert(previous&&ap&&result.rows.some(x=>x.blindId===input.blindId&&x.pass),409,"Spot-add requires a published shortlist and an eligible candidate.");
        const entries=previous.entries as PublicationEntry[];
        assert(!entries.some(x=>x.blindId===input.blindId&&x.state==="SHORTLISTED"),409,"Candidate is already shortlisted.");
        await tx.application.update({where:{id:ap.id},data:{state:"SHORTLISTED",diagnostic:undefined}});
        return saveShortlist(tx,a,job.id,previous.version+1,
          [...entries.filter(x=>x.blindId!==input.blindId),{blindId:input.blindId,state:"SHORTLISTED"}],previous.eventHash,[input.blindId],"RECRUITER_EXPLICIT_SPOT_ADD",input.reason);
      }
      case "window": {
        const job=await recruiterJob(tx,a);
        stillOpen(job.cluster);
        const start=new Date(input.start),end=new Date(input.end);
        assert(+start>Date.now()&&+end<=+job.cluster.closesAt&&+end-+start>=SLOT_MS&&+end-+start<=DAY&&(+end-+start)%SLOT_MS===0,400,"Choose a future window with full 30-minute intervals before close.");
        const id=newId();
        await tx.panelWindow.create({data:{id,jobId:job.id,panel:input.panel,room:input.room,start,end}});
        await append(tx,a,"PANEL_WINDOW_ADDED",id,{job:job.id,panel:input.panel,room:input.room,start:input.start,end:input.end});
        return {id};
      }
      case "schedule": {
        allow(a,"PLACECOM_OPS");
        const application=await tx.application.findFirst({where:{id:input.id,job:{institutionId:a.institutionId}},include:{job:{include:{cluster:true,windows:true}},slot:true}});
        if(!application) throw new Problem(403,"RECUSAL_FIREWALL_TRIGGERED",input.id);
        await pipelineAllowed(tx,a,application.jobId);
        stillOpen(application.job.cluster);
        assert(["SHORTLISTED","SCHEDULED"].includes(application.state),409,"Only shortlisted interviews can be scheduled.");
        const slot={jobId:application.jobId,id:application.id,studentId:application.studentId,panel:input.panel,room:input.room,start:Date.parse(input.start),end:Date.parse(input.end)};
        const windows=application.job.windows.map(w=>({...w,start:+w.start,end:+w.end}));
        assert(slot.start>Date.now()&&insideWindow(slot,windows)&&!collision(slot,await occupiedSlots(tx,a)),409,"Slot outside availability or conflicts with a student, panel or room.");
        await setSlot(tx,a,slot);
        await append(tx,a,"INTERVIEW_OVERRIDE",input.id,{previous:application.slot?{start:application.slot.startsAt.toISOString(),room:application.slot.room,panel:application.slot.panel}:null,
          next:{start:input.start,end:input.end,panel:input.panel,room:input.room},reasonCode:input.code,justification:input.reason},"HIGH_OVERRIDE");
        return {};
      }
      case "swap": {
        allow(a,"PLACECOM_OPS");
        assert(input.firstId!==input.secondId,400,"Select two different interviews.");
        const both=await tx.application.findMany({where:{id:{in:[input.firstId,input.secondId]},job:{institutionId:a.institutionId}},
          include:{slot:true,job:{include:{cluster:true,windows:true}}}});
        if(both.length!==2) throw new Problem(403,"RECUSAL_FIREWALL_TRIGGERED",input.firstId);
        for(const ap of both) {await pipelineAllowed(tx,a,ap.jobId);stillOpen(ap.job.cluster);}
        const [one,two]=both;
        assert(both.every(ap=>ap.state==="SCHEDULED"&&ap.slot&&+ap.slot.startsAt>Date.now()),409,"Both interviews must be scheduled in future slots.");
        const move=(ap:typeof one,other:typeof one)=>{
          const target=other.slot!;
          // The selected role keeps its panel and room when exchanging interview times.
          const candidate={id:ap.id,jobId:ap.jobId,studentId:ap.studentId,panel:ap.slot!.panel,room:ap.slot!.room,start:+target.startsAt,end:+target.endsAt};
          assert(insideWindow(candidate,ap.job.windows.map(w=>({...w,start:+w.start,end:+w.end}))),409,"Swap is outside a panel window.");
          return candidate;
        };
        const pair=[move(one,two),move(two,one)];
        const occupied=(await occupiedSlots(tx,a)).filter(s=>s.id!==one.id&&s.id!==two.id);
        assert(!pair.some(slot=>collision(slot,[...occupied,...pair])),409,"Swap would create a room, panel or student clash.");
        await tx.interviewSlot.deleteMany({where:{applicationId:{in:[one.id,two.id]}}});
        for(const slot of pair) await setSlot(tx,a,slot);
        await append(tx,a,"INTERVIEW_OVERRIDE",one.id,{previous:both.map(ap=>({id:ap.id,start:ap.slot!.startsAt.toISOString()})),
          next:pair.map(slot=>({id:slot.id,start:new Date(slot.start).toISOString()})),reasonCode:input.code,justification:input.reason},"HIGH_OVERRIDE");
        return {};
      }
      case "autoSchedule": {
        allow(a,"PLACECOM_OPS");
        const cluster=await tx.cluster.findFirst({where:{id:input.clusterId,institutionId:a.institutionId}});
        assert(cluster,404,"Cluster not found.");
        stillOpen(cluster);
        const allowed=await tx.$queryRaw<{jobId:string}[]>`SELECT "jobId" FROM "OpsPipelineAccess" WHERE "opsId"=${a.id} AND "clusterId"=${input.clusterId}`;
        const jobs=await tx.job.findMany({where:{id:{in:allowed.map(x=>x.jobId)},institutionId:a.institutionId},include:{windows:true,applications:{where:{state:"SHORTLISTED"},orderBy:{id:"asc"}}}});
        const windows=jobs.flatMap(j=>j.windows.map(w=>({...w,start:+w.start+Math.max(0,Math.ceil((Date.now()-+w.start)/SLOT_MS))*SLOT_MS,end:+w.end})));
        const result=optimizeSlots(jobs.flatMap(j=>j.applications.map((ap,i)=>({id:ap.id,jobId:j.id,studentId:ap.studentId,priority:i}))),windows,await occupiedSlots(tx,a));
        for(const slot of result.assigned) await setSlot(tx,a,slot);
        await append(tx,a,"INTERVIEWS_SCHEDULED",input.clusterId,{assigned:result.assigned.map(s=>({id:s.id,room:s.room,panel:s.panel,start:s.start,end:s.end})),unassigned:result.unassigned});
        return {assigned:result.assigned.length,unassigned:result.unassigned.length};
      }
      case "interview": {
        const job=await recruiterJob(tx,a);
        stillOpen(job.cluster);
        assert(distinct(input.ids),400,"Ranking contains duplicate candidates.");
        const apps=await tx.application.findMany({where:{jobId:job.id,state:{in:["SCHEDULED","INTERVIEW_RANKED"]}},include:{slot:true}});
        const byBlind=new Map(apps.filter(ap=>ap.slot&&ap.slot.endsAt<=new Date()).map(ap=>[blindId(job.id,ap.studentId),ap]));
        assert(input.ids.every(id=>byBlind.has(id)),400,"Rank only candidates with completed scheduled interviews.");
        for(const ap of apps.filter(x=>x.state==="INTERVIEW_RANKED")) await tx.application.update({where:{id:ap.id},data:{state:"SCHEDULED",interviewRank:null}});
        for(const [rank,id] of input.ids.entries()) await tx.application.update({where:{id:byBlind.get(id)!.id},data:{state:"INTERVIEW_RANKED",interviewRank:rank+1}});
        await append(tx,a,"INTERVIEW_PREFERENCES_SAVED",job.id,{count:input.ids.length,rankHash:sha(canonicalJSON(input.ids))});
        return {};
      }
      case "prefer": {
        const student=await studentFor(tx,a);
        assert((!student.ppoAccepted||student.ppoException)&&student.optOut?.state!=="RELEASED",409,"Student cannot participate.");
        const cluster=await tx.cluster.findFirst({where:{id:input.id,institutionId:a.institutionId}});
        assert(cluster,404,"Cluster not found.");
        stillOpen(cluster);
        const eligible=await tx.application.count({where:{studentId:student.id,job:{clusterId:cluster.id},jobId:{in:input.ids},state:{in:["SCHEDULED","INTERVIEW_RANKED"]}}});
        assert(distinct(input.ids)&&eligible===input.ids.length,400,"Rank only your interviewed or scheduled roles in this cluster.");
        await tx.preference.upsert({where:{clusterId_studentId:{clusterId:cluster.id,studentId:student.id}},create:{clusterId:cluster.id,studentId:student.id,jobIds:input.ids},update:{jobIds:input.ids}});
        await append(tx,a,"CLUSTER_PREFERENCES_SAVED",cluster.id,{count:input.ids.length});
        return {};
      }
      case "clear": return clearCluster(tx,a,input.id);
      case "policy": {
        allow(a,"DEAN_AUDITOR");
        const institution=await tx.institution.update({where:{id:a.institutionId},data:{policy:input.policy}});
        await append(tx,a,"CLUSTER_POLICY_SAVED",institution.id,{policy:input.policy});
        return {};
      }
      case "compensation": {
        const job=await recruiterJob(tx,a);
        const data=input.compensation,heads=compensationHeads(data);
        const stored={...data,yearOneVested:heads.yearOneVested,vestingAssumed:heads.vestingAssumed};
        await tx.compensation.upsert({where:{jobId:job.id},create:{jobId:job.id,...stored},update:stored});
        const finalized=await tx.application.updateMany({where:{jobId:job.id,state:"MATCHED"},data:{state:"FINALIZED",compensationSnapshot:stored}});
        await append(tx,a,"COMPENSATION_SAVED",job.id,{previous:job.compensation?compensationHeads(compensationSchema.parse(job.compensation)):null,next:heads,finalized:finalized.count});
        return {heads,finalized:finalized.count};
      }
      case "requestOptOut": {
        const s=await studentFor(tx,a);
        assert(!s.placed&&!s.ppoAccepted&&s.optOut?.state!=="COOLING"&&s.optOut?.state!=="RELEASED",409,"Opt-out cannot be initiated in this state.");
        const user=await tx.user.findUniqueOrThrow({where:{id:a.id}});
        assert(user.totpKey,409,"Enroll an authenticator before requesting opt-out.");
        const key=decrypt(user.totpKey,a.institutionId);
        const step=Math.floor(Date.now()/30000);
        const verifiedStep=[step,step-1,step+1].find(t=>t>(user.totpLastStep??-1)&&
          timingSafeEqual(Buffer.from(totp(key,t*30000)),Buffer.from(input.code)));
        assert(verifiedStep!==undefined,403,"The authenticator code is invalid or was already used.");
        await tx.user.update({where:{id:user.id},data:{totpLastStep:verifiedStep}});
        const requestedAt=new Date(),releasesAt=new Date(+requestedAt+3*DAY);
        const data={requestedAt,releasesAt,reason:input.reason,state:"COOLING"};
        await tx.optOut.upsert({where:{studentId:s.id},create:{studentId:s.id,...data},update:data});
        await append(tx,a,"OPT_OUT_REQUESTED","vault",{releasesAt:releasesAt.toISOString()});
        return {releasesAt};
      }
      case "cancelOptOut": {
        const s=await studentFor(tx,a);
        assert(s.optOut?.state==="COOLING"&&s.optOut.releasesAt>new Date(),409,"Cooling window is no longer open.");
        await tx.optOut.update({where:{studentId:s.id},data:{state:"CANCELLED"}});
        await append(tx,a,"OPT_OUT_CANCELLED","vault",{from:"COOLING",to:"CANCELLED"});
        return {};
      }
      case "releaseOptOuts": allow(a,"DEAN_AUDITOR");return releaseOptOuts(tx,a);
      case "advanceDemo": {
        allow(a,"STUDENT");
        assert(demo,403,"Demo controls are unavailable.");
        const s=await studentFor(tx,a);
        assert(s.optOut?.state==="COOLING",409,"There is no cooling request to advance.");
        await tx.optOut.update({where:{studentId:s.id},data:{releasesAt:new Date()}});
        await append(tx,a,"DEMO_CLOCK_ADVANCED","vault",{hours:72});
        return releaseOptOuts(tx,a);
      }
      case "coercion": {
        const s=await studentFor(tx,a);
        assert(s.optOut?.state==="COOLING"&&s.optOut.releasesAt>new Date(),409,"Coercion flags are available during cooling.");
        await tx.coercionReport.create({data:{id:newId(),institutionId:a.institutionId,ciphertext:encrypt(input.message,a.institutionId)}});
        return {};
      }
      case "issuePassports": allow(a,"DEAN_AUDITOR");return issuePassports(tx,a);
      case "sharePassport": {
        const s=await studentFor(tx,a);
        const passport=await tx.passport.findUnique({where:{studentId:s.id}});
        assert(passport,404,"Passport has not been issued.");
        await tx.passport.update({where:{studentId:s.id},data:{shared:input.share}});
        await append(tx,a,"PASSPORT_SHARE_CHANGED",passport.publicId,{shared:input.share});
        return {};
      }
      case "referral": {
        allow(a,"DEAN_AUDITOR");
        const passport=await tx.passport.findFirst({where:{publicId:input.id,shared:true,student:{institutionId:a.institutionId}}});
        assert(passport,404,"Passport not found.");
        const id=newId();
        await tx.referral.create({data:{id,institutionId:a.institutionId,passportId:input.id,requester:input.name,email:input.email}});
        await append(tx,a,"ALUMNI_REFERRAL_REQUESTED",id,{passport:input.id});
        return {id};
      }
      case "reviewReferral": {
        allow(a,"DEAN_AUDITOR");
        const referral=await tx.referral.findFirst({where:{id:input.id,institutionId:a.institutionId}});
        assert(referral,404,"Referral not found.");
        await tx.referral.update({where:{id:input.id},data:{state:input.state}});
        await append(tx,a,"ALUMNI_REFERRAL_REVIEWED",input.id,{from:referral.state,to:input.state});
        return {};
      }
    }
  });} catch(error) {
    if(error instanceof Problem&&error.message==="RECUSAL_FIREWALL_TRIGGERED") await scoped(a,true,tx=>append(tx,a,"RECUSAL_BLOCK",
      error.objectId??"pipeline",{reason:"RECUSAL_FIREWALL_TRIGGERED",attempt:input.action},"HIGH_OVERRIDE"));
    throw error;
  }
}
