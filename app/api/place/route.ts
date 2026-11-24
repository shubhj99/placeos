import { randomUUID,timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { actorFor,cookie,demoEnabled,endSession,mintMagicLink,openSession,passwordLogin,redeemMagicLink,tokenFor } from "../../../src/auth";
import { commandSchema,id,roles } from "../../../src/contracts";
import { execute,maintenance } from "../../../src/commands";
import { assert,database,Problem,scoped } from "../../../src/db";
import { authentic,canonicalJSON,decrypt,publicKey,sha,totp } from "../../../src/crypto";
import { ledgerCheck,studentResume,viewDashboard } from "../../../src/service";
import { resumePDF } from "../../../src/resume";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const json=(data:unknown,status=200,extra:Record<string,string>={})=>Response.json(data,{status,headers:{...headers,...extra}});
const hex=z.string().regex(/^[0-9a-f]{64}$/);
const perAction=new Map<string,{n:number;until:number}>();
function limit(key:string,max:number) {
  const now=Date.now(), item=perAction.get(key);
  if(perAction.size>1000) for(const [k,v] of perAction) if(v.until<=now) perAction.delete(k);
  assert(perAction.size<1500||item,429,"Try again shortly.");
  assert(!item||item.until<=now||item.n<max,429,"Too many attempts. Try again shortly.");
  perAction.set(key,item&&item.until>now?{...item,n:item.n+1}:{n:1,until:now+60000});
}
async function bounded(request:Request) {
  assert(request.headers.get("content-type")?.split(";")[0]==="application/json",415,"Send application/json.");
  const reader=request.body?.getReader();assert(reader,400,"A JSON request is required.");
  const chunks:Uint8Array[]=[];let length=0;
  for(;;) {
    const next=await reader.read();if(next.done)break;
    length+=next.value.length;
    if(length>72000) {await reader.cancel();throw new Problem(413,"Request body is too large.");}
    chunks.push(next.value);
  }
  try { return z.object({action:z.string()}).passthrough().parse(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
  catch {throw new Problem(400,"Invalid JSON action.");}
}
function failed(error:unknown) {
  if(error instanceof Problem) return json({error:error.message},error.status);
  if(error instanceof z.ZodError) return json({error:error.issues.map(x=>x.path.join(".")+" · "+x.message).join(" / ")},400);
  const ref=randomUUID(), code=typeof error==="object"&&error&&"code" in error?error.code:undefined;
  if(code==="P2025") return json({error:"Record not found."},404);
  console.error("ClearPlace request failed",{ref,error:error instanceof Error?error.name:"unknown",code});
  return json({error:"Request failed. Reference "+ref},500);
}
const csv=(value:unknown)=>{
  let text=String(value??"");
  if(/^[=+\-@\t\r]/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
};

export async function GET(request:Request) {
  try {
    const url=new URL(request.url),view=url.searchParams.get("view")??"dashboard";
    const db=database();
    if(view==="info") return json({demo:demoEnabled()});
    if(view==="diff") {
      const jobId=id.parse(url.searchParams.get("id"));
      const versions=await db.shortlist.findMany({where:{jobId},orderBy:{version:"asc"}});
      return json({publicKey:publicKey(),versions:versions.map(row=>{
        const hash=sha(canonicalJSON({jobId:row.jobId,version:row.version,entries:row.entries,diff:row.diff}));
        return {...row,hash,verified:authentic(hash,row.signature)};
      })});
    }
    if(view==="directory") {
      const domain=(url.searchParams.get("domain")??"").trim().toLowerCase().slice(0,80);
      const entries=await db.passport.findMany({where:{shared:true},select:{publicId:true,snapshot:true},orderBy:{issuedAt:"desc"},take:100});
      return json(entries.flatMap(({publicId,snapshot})=>{
        const s=snapshot as {name:string;background:string;issuer:string;claims:{facts:{domain?:string;tags:string[]}}[]};
        const tags=[...new Set(s.claims.flatMap(c=>[...(c.facts.domain?[c.facts.domain]:[]),...c.facts.tags]))];
        return !domain||tags.some(t=>t.toLowerCase().includes(domain))?[{publicId,name:s.name,issuer:s.issuer,tags}]:[];
      }));
    }
    const a=await actorFor(tokenFor(request));assert(a,401,"Sign in to continue.");
    if(view==="demoCode") {
      assert(demoEnabled()&&a.role==="STUDENT",403,"Demo authenticator is unavailable.");
      const user=await db.user.findUniqueOrThrow({where:{id:a.id}});
      assert(user.totpKey,404,"This student has no enrolled authenticator.");
      return json({code:totp(decrypt(user.totpKey,a.institutionId))});
    }
    return await scoped(a,false,async tx=>{
      if(view==="dashboard") return json(await viewDashboard(tx,a));
      if(view==="verifyLedger") return json(await ledgerCheck(tx,a));
      if(view==="resumeJSON") return json(await studentResume(tx,a));
      if(view==="resume") {
        const data=await studentResume(tx,a),pdf=await resumePDF(data.name,data.facts);
        return new Response(Uint8Array.from(pdf),{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=clearplace-resume.pdf"}});
      }
      if(view==="iprs") {
        assert(a.role==="DEAN_AUDITOR"||a.role==="EXTERNAL_IPRS_AUDITOR",403,"Auditor access required.");
        const d=await viewDashboard(tx,a);
        assert("heads" in d&&d.heads,403,"Auditor access required.");
        const payload={standard:"IPRS 2.2 implementation profile",money:"Minor units. Currencies are never combined.",
          generatedAt:new Date().toISOString(),institution:d.institution,groups:d.heads,pendingCompensation:d.missingCompensation,ledgerHead:d.head};
        if(url.searchParams.get("format")!=="csv") return json(payload,200,{"Content-Disposition":"attachment; filename=clearplace-iprs.json"});
        const columns=["fixedYearly","oneTime","totalGuaranteed","yearOneMEP"] as const;
        const keys=["min","max","mean","median"] as const;
        const output=[["Group","Offers",...columns.flatMap(c=>keys.map(k=>c+"_"+k))],...d.heads.map(r=>[r.group,r.count,...columns.flatMap(c=>keys.map(k=>r[c][k]))])];
        return new Response(output.map(row=>row.map(csv).join(",")).join("\r\n"),{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=clearplace-iprs.csv"}});
      }
      throw new Problem(404,"View not found.");
    });
  } catch(error){return failed(error);}
}

export async function POST(request:Request) {
  try {
    const url=new URL(request.url),origin=process.env.APP_ORIGIN??url.origin,secure=new URL(origin).protocol==="https:";
    const body=await bounded(request),db=database();
    if(body.action==="maintenance") {
      const secret=process.env.CLEARPLACE_MAINTENANCE_TOKEN,provided=request.headers.get("authorization")??"";
      assert(secret&&secret.length>=32&&timingSafeEqual(Buffer.from(sha("Bearer "+secret)),Buffer.from(sha(provided))),403,"Maintenance token required.");
      const {institutionId}=z.object({institutionId:id}).parse(body);
      const chair=await db.user.findFirst({where:{institutionId,role:"DEAN_AUDITOR"}});
      assert(chair,404,"Institution is unavailable.");
      return json(await maintenance({id:"SYSTEM",dbActorId:chair.id,institutionId,name:"Scheduled maintenance",role:"DEAN_AUDITOR",studentId:null,jobId:null}));
    }
    assert(request.headers.get("origin")===origin,403,"Request origin rejected.");
    const previous=tokenFor(request);
    const switchSession=async(token:string)=>{
      await endSession(previous);
      return json({ok:true},200,{"Set-Cookie":cookie(token,28800,secure)});
    };
    if(body.action==="magic") {
      limit("magic",60);
      const {token}=z.object({token:hex}).parse(body);
      const session=await redeemMagicLink(token);
      assert(session,401,"This magic link has expired or was used.");
      return switchSession(session);
    }
    if(body.action==="login") {
      const input=z.object({userId:id,password:z.string().min(1).max(200)}).parse(body);
      limit("login-global",80);limit("login-"+input.userId,8);
      const session=await passwordLogin(input.userId,input.password);
      assert(session,401,"Check your user ID and password.");
      return switchSession(session);
    }
    if(body.action==="demo") {
      assert(demoEnabled(),403,"Demo personas are disabled.");
      const input=z.object({role:z.enum(roles),variant:z.string().max(60).optional()}).parse(body);
      let userId:string=input.role;
      if(input.role==="PLACECOM_OPS") userId=input.variant==="conflict"?"ops-conflict":"ops-clean";
      if(input.role==="STUDENT") userId=input.variant==="passport"?"student-passport":input.variant==="ppo"?"student-ppo":input.variant==="candidate"?"student-candidate":"student-demo";
      if(input.role==="RECRUITER_MAGIC_LINK") {
        const selected=input.variant?.startsWith("live-")?input.variant:"live-bain";
        const job=await db.job.findFirst({where:{id:selected,institutionId:"clearplace-demo"}});
        assert(job,404,"The seeded recruiter role is unavailable.");
        if(body.link===true) return json({url:"/r/"+await mintMagicLink(job.recruiterId,job.id)},201);
        const session=await redeemMagicLink(await mintMagicLink(job.recruiterId,job.id));
        assert(session,409,"Demo recruiter session unavailable.");
        return switchSession(session);
      }
      assert(await db.user.findUnique({where:{id:userId}}),404,"Run the synthetic demo seed first.");
      return switchSession(await openSession(userId));
    }
    if(body.action==="logout") {
      await endSession(previous);
      return json({ok:true},200,{"Set-Cookie":cookie("",0,secure)});
    }
    if(body.action==="publicReferral") {
      limit("referral",12);
      const v=z.object({id,name:z.string().trim().min(2).max(100),email:z.email().max(150)}).parse(body);
      const p=await db.passport.findFirst({where:{publicId:v.id,shared:true},include:{student:true}});
      assert(p,404,"Passport not shared.");
      const chair=await db.user.findFirst({where:{institutionId:p.student.institutionId,role:"DEAN_AUDITOR"}});
      assert(chair,404,"The referral bridge is closed.");
      return json(await execute({id:"ALUMNI_BRIDGE",institutionId:chair.institutionId,role:"DEAN_AUDITOR",name:"Referral bridge",studentId:null,jobId:null},
        {action:"referral",id:v.id,name:v.name,email:v.email}),201);
    }
    const a=await actorFor(previous);assert(a,401,"Sign in to continue.");
    if(body.action==="requestOptOut") limit("opt-"+a.id,5);
    if(body.action==="coercion") limit("coercion-"+a.id,5);
    return json(await execute(a,commandSchema.parse(body),demoEnabled()));
  } catch(error){return failed(error);}
}
