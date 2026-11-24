import { randomUUID } from "node:crypto";
import { compensationSchema,setupSchema,type JobSetup } from "./contracts";
import { allow,assert,verifyLedger,type Actor,type DB } from "./db";
import { blindId,canonicalJSON,decrypt,publicKey,sha } from "./crypto";
import { match } from "./matching";
import { readiness,verifiedFacts } from "./scoring";
import { compensationHeads,summarizeCompensation } from "./workflow";
import { requireUnrecused } from "../lib/governance/recusalFirewall";

export async function recruiterJob(tx:DB,a:Actor) {
  allow(a,"RECRUITER_MAGIC_LINK");
  assert(a.jobId,403,"Open a valid role-scoped magic link.");
  const job=await tx.job.findFirst({where:{id:a.jobId,institutionId:a.institutionId,recruiterId:a.id},include:{
    cluster:true,shortlist:{orderBy:{version:"desc"},take:1},compensation:true
  }});
  assert(job,404,"This link has no accessible role.");
  return job;
}

export async function pipelineAllowed(tx:DB,a:Actor,jobId:string) {
  allow(a,"PLACECOM_OPS");
  await requireUnrecused(tx,a,jobId);
}

export async function shortlistPreview(tx:DB,a:Actor) {
  const job=await recruiterJob(tx,a);
  const setup=setupSchema.parse({description:job.description,benchmarks:job.benchmarks,cutoffs:job.cutoffs});
  const applications=await tx.application.findMany({where:{jobId:job.id,state:{notIn:["WITHDRAWN","RELEASED"]},student:{
    institutionId:a.institutionId,AND:[{OR:[{ppoAccepted:false},{ppoException:true}]},{OR:[{optOut:{is:null}},{optOut:{is:{state:{not:"RELEASED"}}}}]}]
  }},include:{student:{select:{placed:true,placementTier:true,dreamUsed:true,claims:{where:{status:"VERIFIED"},select:{id:true,status:true,kind:true,facts:true,source:true}}}}},orderBy:{id:"asc"}});
    const policy=await tx.institution.findUniqueOrThrow({where:{id:a.institutionId},select:{policy:true}});
  const eligible=applications.filter(ap=>!ap.student.placed||(policy.policy==="ALLOW_SINGLE_DREAM_UPGRADE"&&job.dream&&!ap.student.dreamUsed&&
    job.tier>(ap.student.placementTier??Infinity)));
  const evidence=eligible.map(ap=>[blindId(job.id,ap.studentId),ap] as const);
  const byBlind=new Map(evidence);
    const ranked=await match([...byBlind].map(([blindId,ap])=>({blindId,claims:ap.student.claims})),setup);
  const sourceLabels:Record<string,string>={REGISTRAR_API:"Registrar",EPFO_PAYSLIP_OCR:"EPFO",DIGILOCKER_MOCK:"DigiLocker demo",MANUAL_PROOF:"Verified"};
  const result={...ranked,rows:ranked.rows.map(row=>{
    const facts=verifiedFacts(byBlind.get(row.blindId)!.student.claims);
    const evidence=facts.flatMap(c=>c.kind==="WORK_EX"&&c.facts.months!==undefined?
      [sourceLabels[c.source]+": "+c.facts.months+"m "+c.facts.domain]:c.kind==="MBA_CGPA"?
      [sourceLabels[c.source]+": CGPA "+c.facts.cgpa]:[]);
    return {...row,evidence:[...new Set([...evidence,...row.tags])].slice(0,8)};
  })};
  const fingerprint=sha(canonicalJSON({setup,result,version:job.shortlist[0]?.version??0}));
  return {job,byBlind,result,fingerprint};
}

export async function optOutExpired(tx:DB,a:Actor,now=new Date()) {
  const due=await tx.optOut.findMany({where:{state:"COOLING",releasesAt:{lte:now},student:{institutionId:a.institutionId}},select:{studentId:true}});
  return due.map(d=>d.studentId);
}

export async function viewDashboard(tx:DB,a:Actor) {
  const institution=await tx.institution.findUniqueOrThrow({where:{id:a.institutionId},select:{id:true,name:true,day0:true,day3:true,policy:true}});
  const base={actor:a,institution,publicKey:publicKey()};
  if(a.role==="STUDENT") {
    assert(a.studentId,403,"Student record required.");
    const student=await tx.student.findFirstOrThrow({where:{id:a.studentId,institutionId:a.institutionId},include:{
      readiness:true,claims:{orderBy:{id:"asc"}},applications:{include:{slot:true,job:{select:{id:true,title:true,company:true,clusterId:true}}}},optOut:true,passport:true
    }});
    const jobs=await tx.job.findMany({where:{institutionId:a.institutionId},select:{
      id:true,title:true,company:true,clusterId:true,capacity:true,cutoffs:true,tier:true,dream:true,shortlist:{select:{version:true},orderBy:{version:"desc"},take:1}
    },orderBy:{company:"asc"}});
    const clusters=await tx.cluster.findMany({where:{institutionId:a.institutionId},select:{id:true,label:true,closesAt:true,clearedAt:true,
      preferences:{where:{studentId:a.studentId},select:{jobIds:true}}
    },orderBy:{closesAt:"asc"}});
    return {...base,student,jobs,clusters,readiness:student.readiness?readiness(student.readiness):null};
  }
  if(a.role==="RECRUITER_MAGIC_LINK") {
    const {job,result,fingerprint}=await shortlistPreview(tx,a);
    const interviews=await tx.application.findMany({where:{jobId:job.id,state:{in:["SHORTLISTED","WAITLISTED","SCHEDULED","INTERVIEW_RANKED","FINALIZED","MATCHED","UNMATCHED"]}},select:{studentId:true,state:true,interviewRank:true,student:{select:{name:true}},slot:{select:{startsAt:true,endsAt:true}}},orderBy:[{interviewRank:"asc"},{id:"asc"}]});
    return {...base,job,preview:result,fingerprint,interviews:interviews.map(x=>({id:blindId(job.id,x.studentId),state:x.state,rank:x.interviewRank,name:x.student.name,slot:x.slot})),
      compensation:job.compensation?{...compensationHeads(compensationSchema.parse(job.compensation)),vestingAssumed:job.compensation.vestingAssumed}:null};
  }
  if(a.role==="PLACECOM_OPS") {
    const allowed=await tx.$queryRaw<{jobId:string}[]>`SELECT "jobId" FROM "OpsPipelineAccess" WHERE "opsId"=${a.id}`;
    const [jobs,heatmap,claims,coi,crm,clusters]=await Promise.all([
      tx.job.findMany({where:{id:{in:allowed.map(x=>x.jobId)},institutionId:a.institutionId},select:{id:true,company:true,title:true,applications:{
        where:{state:{in:["SHORTLISTED","SCHEDULED","INTERVIEW_RANKED"]}},select:{id:true,state:true,student:{select:{name:true}},slot:true}
      }},orderBy:{company:"asc"}}),
      tx.readiness.findMany({where:{student:{institutionId:a.institutionId}},include:{student:{select:{id:true,name:true}}},orderBy:{studentId:"asc"}}),
      tx.verifiedClaim.findMany({where:{student:{institutionId:a.institutionId},status:"PENDING"},include:{student:{select:{name:true}}},take:50,orderBy:{id:"asc"}}),
      tx.recusal.findMany({where:{opsId:a.id},select:{studentId:true}}),
      tx.recruiterCRMRecord.findMany({where:{institutionId:a.institutionId},orderBy:[{company:"asc"},{year:"desc"}]}),
      tx.cluster.findMany({where:{institutionId:a.institutionId},select:{id:true,label:true,closesAt:true,clearedAt:true},orderBy:{closesAt:"asc"}})
    ]);
    return {...base,jobs,heatmap:heatmap.map(x=>({...x,level:readiness(x)})),claims,crm,clusters,coi:coi.map(x=>x.studentId)};
  }
  const chair=a.role==="DEAN_AUDITOR";
  allow(a,"DEAN_AUDITOR","EXTERNAL_IPRS_AUDITOR");
  const [clusters,pay,reports,closed,head,counts,overrides,referrals,ppo,missingCompensation]=await Promise.all([
    tx.cluster.findMany({where:{institutionId:a.institutionId},select:{id:true,label:true,closesAt:true,clearedAt:true,result:true},orderBy:{closesAt:"asc"}}),
    tx.application.findMany({where:{job:{institutionId:a.institutionId},state:"FINALIZED"},select:{compensationSnapshot:true}}),
    tx.coercionReport.findMany({where:{institutionId:a.institutionId},select:{id:true,ciphertext:true},take:50,orderBy:{id:"asc"}}),
    tx.ledger.findMany({where:{institutionId:a.institutionId},take:40,orderBy:{sequence:"desc"}}),
    tx.institution.findUniqueOrThrow({where:{id:a.institutionId},select:{ledgerHead:true,sequence:true}}),
    tx.student.groupBy({by:["ppoAccepted","placed"],where:{institutionId:a.institutionId},_count:true}),
    tx.ledger.groupBy({by:["actorId"],where:{institutionId:a.institutionId,severity:"HIGH_OVERRIDE",actorRole:"PLACECOM_OPS"},_count:true}),
    chair?tx.referral.findMany({where:{institutionId:a.institutionId},orderBy:{requestedAt:"desc"},take:50}):[],
    chair?tx.student.findMany({where:{institutionId:a.institutionId,ppoAccepted:true},select:{id:true,name:true,ppoException:true}}):[],
    tx.application.count({where:{job:{institutionId:a.institutionId},state:"MATCHED"}})
  ]);
  const values=pay.flatMap(x=>x.compensationSnapshot?[compensationSchema.parse(x.compensationSnapshot)]:[]);
  return {...base,chair,clusters:clusters.map(({result,...cluster})=>{
    const summary=result as {assignments:unknown[];unmatched:unknown[];blockingPairs:unknown[];proposals:number}|null;
    return {...cluster,result:summary?{matched:summary.assignments.length,unmatched:summary.unmatched.length,blockingPairs:summary.blockingPairs.length,proposals:summary.proposals}:null};
  }),reports:reports.map(r=>({id:r.id,message:decrypt(r.ciphertext,a.institutionId)})),heads:summarizeCompensation(values),
  missingCompensation:missingCompensation+pay.length-values.length,ledger:closed,head,counts,overrides,referrals,ppo};
}

export async function ledgerCheck(tx:DB,a:Actor) {
  allow(a,"DEAN_AUDITOR","EXTERNAL_IPRS_AUDITOR");
  const [rows,head]=await Promise.all([
    tx.ledger.findMany({where:{institutionId:a.institutionId},orderBy:{sequence:"asc"}}),
    tx.institution.findUniqueOrThrow({where:{id:a.institutionId},select:{ledgerHead:true}})
  ]);
  return {...verifyLedger(rows,head.ledgerHead),head:head.ledgerHead,publicKey:publicKey()};
}

export async function studentResume(tx:DB,a:Actor) {
  allow(a,"STUDENT");
  assert(a.studentId,403,"Student record required.");
  const current=await tx.student.findFirstOrThrow({where:{id:a.studentId,institutionId:a.institutionId},select:{name:true,claims:{
    where:{status:"VERIFIED"},select:{id:true,status:true,kind:true,facts:true},orderBy:{id:"asc"}
  }}});
  return {name:current.name,facts:verifiedFacts(current.claims).map(({kind,facts})=>({kind,facts}))};
}

export const newId=()=>randomUUID();
export function readSetup(job:{description:string;benchmarks:unknown;cutoffs:unknown}):JobSetup {
  return setupSchema.parse({description:job.description,benchmarks:job.benchmarks,cutoffs:job.cutoffs});
}
