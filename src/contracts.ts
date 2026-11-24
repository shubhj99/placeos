import { z } from "zod";

export const roles=["STUDENT","RECRUITER_MAGIC_LINK","PLACECOM_OPS","DEAN_AUDITOR","EXTERNAL_IPRS_AUDITOR"] as const;
export type Role=(typeof roles)[number];
export const kinds=["ACADEMIC_10_12_UG","MBA_CGPA","WORK_EX","INTERNSHIP","COMPETITION_SPIKE","PROOF_OF_WORK_PROJECT","CERTIFICATION"] as const;
export const sources=["REGISTRAR_API","DIGILOCKER_MOCK","EPFO_PAYSLIP_OCR","MANUAL_PROOF"] as const;
const text=(max:number)=>z.string().trim().min(1).max(max);
const percent=z.number().finite().min(0).max(100);
const months=z.number().int().min(0).max(240);
const cgpa=z.number().finite().min(0).max(10);
const tags=z.array(text(65)).max(20);
export const factsSchema=z.object({
  title:text(100), summary:z.string().trim().max(400).default(""), tags:tags.default([]),
  tenth:percent.optional(),twelfth:percent.optional(),ug:percent.optional(),
  cgpa:cgpa.optional(),months:months.optional(),domain:text(65).optional()
});
export const claimSchema=z.object({
  kind:z.enum(kinds),source:z.enum(sources),evidenceUrl:z.url().max(1600).refine(s=>{
    const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password;
  },"Use an HTTPS proof link."),facts:factsSchema
}).superRefine(({kind,facts},ctx)=>{
  const requirements:Partial<Record<typeof kind,(keyof typeof facts)[]>>={
    ACADEMIC_10_12_UG:["tenth","twelfth","ug"],MBA_CGPA:["cgpa"],WORK_EX:["months","domain"],INTERNSHIP:["months","domain"]
  };
  for(const key of requirements[kind]??[]) if(facts[key]===undefined) ctx.addIssue({code:"custom",message:"Required for this claim type",path:["facts",key]});
  const allowed=new Set(["title","summary","tags",...(requirements[kind]??[])]);
  for(const key of Object.keys(facts)) if(!allowed.has(key)) ctx.addIssue({code:"custom",message:"Field does not belong to this claim type",path:["facts",key]});
});
export type Facts=z.infer<typeof factsSchema>;
export interface Claim {id:string;kind:string;status:string;facts:unknown}
export const cutoffsSchema=z.object({minUG:percent.optional(),minCGPA:cgpa.optional(),minMonths:months.optional(),domains:tags.default([])});
export type Cutoffs=z.infer<typeof cutoffsSchema>;
export const criterion=z.number().int().min(0).max(100);
export const benchmarkSchema=z.object({tags:z.array(text(65)).min(1).max(20),summary:z.string().trim().max(500)});
export const setupSchema=z.object({description:text(5000),benchmarks:z.array(benchmarkSchema).min(3).max(5),cutoffs:cutoffsSchema});
export type JobSetup=z.infer<typeof setupSchema>;
const money=z.number().int().min(0).max(2000000000);
export const compensationSchema=z.object({
  currency:z.enum(["INR","USD"]),country:z.string().regex(/^[A-Z]{2}$/), locationType:z.enum(["DOMESTIC","INTERNATIONAL"]), sector:text(100),functionRole:text(100),city:text(100),
  fixedYearly:money,oneTime:money,esopGrant:money,yearOneVested:money.optional(),variableMax:money,yearOneBenefits:money,beyondYearOne:money
}).refine(c=>(c.locationType==="DOMESTIC") === (c.currency==="INR")&&(c.yearOneVested??0)<=c.esopGrant,"Check location currency and vested ESOP value.");
export type Compensation=z.infer<typeof compensationSchema>;
export const id=z.string().trim().min(1).max(100);
const reason=text(160);
const instant=z.iso.datetime({offset:true});
const overrideCode=z.enum(["RECRUITER_EXPLICIT_SPOT_ADD","MEDICAL_EMERGENCY_SWAP","TECHNICAL_DISRUPTION"]);
export const commandSchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("claim"),claim:claimSchema}),
  z.object({action:z.literal("editDraft"),id,claim:claimSchema}),
  z.object({action:z.literal("deleteDraft"),id}),
  z.object({action:z.literal("submitClaim"),id}),
  z.object({action:z.literal("withdraw"),id}),
  z.object({action:z.literal("verify"),id,decision:z.enum(["VERIFIED","REJECTED"]),reason}),
  z.object({action:z.literal("mentor"),id,mentor:text(120)}),
  z.object({action:z.literal("diagnose"),id,caseScore:criterion,quantScore:criterion,proofScore:criterion,mockScore:criterion}),
  z.object({action:z.literal("apply"),id}),
  z.object({action:z.literal("ppo"),id}),
  z.object({action:z.literal("declareCOI"),ids:z.array(id).max(20)}),
  z.object({action:z.literal("setup"),setup:setupSchema}),
  z.object({action:z.literal("publish"),count:z.number().int().min(1).max(200),expected:z.string().length(64),buffer:z.number().int().min(0).max(100)}),
  z.object({action:z.literal("spotAdd"),blindId:id,reason}),
  z.object({action:z.literal("schedule"),id,panel:text(100),room:text(100),start:instant,end:instant,reason:z.string().trim().min(20).max(500),code:overrideCode}),
  z.object({action:z.literal("swap"),firstId:id,secondId:id,reason:z.string().trim().min(20).max(500),code:overrideCode}),
  z.object({action:z.literal("interview"),ids:z.array(id).min(1).max(300)}),
  z.object({action:z.literal("prefer"),id,ids:z.array(id).max(100)}),
  z.object({action:z.literal("clear"),id}),
  z.object({action:z.literal("compensation"),compensation:compensationSchema}),
  z.object({action:z.literal("requestOptOut"),code:z.string().regex(/^\d{6}$/),reason:z.enum(["HIGHER_STUDIES","ENTREPRENEURSHIP","FAMILY_BUSINESS","OFF_CAMPUS_OFFER"])}),
  z.object({action:z.literal("cancelOptOut")}),
  z.object({action:z.literal("releaseOptOuts")}),
  z.object({action:z.literal("coercion"),message:text(1500)}),
  z.object({action:z.literal("issuePassports")}),
  z.object({action:z.literal("autoSchedule"),clusterId:id}),
  z.object({action:z.literal("window"),panel:text(100),room:text(100),start:instant,end:instant}),
  z.object({action:z.literal("ppoException"),id,reason}),
  z.object({action:z.literal("policy"),policy:z.enum(["ONE_STUDENT_ONE_OFFER","ALLOW_SINGLE_DREAM_UPGRADE"])}),
  z.object({action:z.literal("advanceDemo")}),
  z.object({action:z.literal("referral"),id,name:text(100),email:z.email().max(150)}),
  z.object({action:z.literal("reviewReferral"),id,state:z.enum(["INTRO_READY","CLOSED"])}),
  z.object({action:z.literal("sharePassport"),share:z.boolean()})
]);
export type Command=z.infer<typeof commandSchema>;
