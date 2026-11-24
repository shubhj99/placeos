import assert from "node:assert/strict";
import {test} from "node:test";
import {blindRank,features,gapTags,hardCutoff,readiness} from "../src/scoring";
import {deferredAcceptance,verifyStability,compensationHeads,summarizeCompensation,type Market} from "../src/workflow";
import {collision,optimizeSlots,SLOT_MS} from "../lib/scheduler/slotOptimizer";
import {authentic,canonicalJSON,decrypt,encrypt,sha,signed,totp} from "../src/crypto";
import {claimSchema,compensationSchema,setupSchema,type Claim} from "../src/contracts";

const setup=setupSchema.parse({description:"Use SQL and product analytics",benchmarks:[
  {tags:["SQL","product"],summary:"analytics"},{tags:["sql","product analytics"],summary:""},{tags:["product analytics"],summary:"SQL"}],cutoffs:{domains:[]}});
const claim=(id:string,kind:string,status:string,facts:object):Claim=>({id,kind,status,facts:{title:id,tags:[],summary:"",...facts}});
test("only verified typed evidence contributes to features and hard filters",()=>{
  const f=features([
    claim("a","ACADEMIC_10_12_UG","VERIFIED",{ug:82}),
    claim("fake","WORK_EX","PENDING",{domain:"Finance",months:72,tags:["SQL"]}),
    claim("project","PROOF_OF_WORK_PROJECT","VERIFIED",{tags:["forecasting"]}),
    claim("work","WORK_EX","VERIFIED",{domain:"Finance",months:11,tags:["Excel"]})
  ]);
  assert.deepEqual(f.tags,["excel","forecasting"]);
  const cutoff=hardCutoff(f,{domains:["Finance"],minUG:82,minCGPA:8,minMonths:18});
  assert.equal(cutoff.pass,false);
  assert.deepEqual(cutoff.misses,[{key:"MBA CGPA",required:8,value:null},{key:"Verified work months",required:18,value:11}]);
  assert.equal(hardCutoff(f,{domains:["Finance"],minMonths:11}).pass,true);
});
test("blind ranking delivers deterministic eligible-first order and no draft signal",()=>{
  const candidates=[
    {blindId:"B",claims:[claim("sql","CERTIFICATION","DRAFT",{tags:["SQL","product analytics"]})]},
    {blindId:"A",claims:[claim("sql","CERTIFICATION","VERIFIED",{tags:["SQL","product analytics"]})]},
    {blindId:"C",claims:[claim("cash","CERTIFICATION","VERIFIED",{tags:["fintech","hedging"]})]}
  ];
  const result=blindRank(candidates,setup);
  assert.equal(result.rows[0].blindId,"A");
  assert.equal(result.rows.find(x=>x.blindId==="B")?.similarity,0);
  assert.deepEqual(result,blindRank([...candidates].reverse(),setup));
  assert.equal(blindRank(candidates,{...setup,cutoffs:{minCGPA:8,domains:[]}}).passCount,0);
});
test("role fit uses one normalized centroid",()=>{
  const simple=setupSchema.parse({description:"alpha",benchmarks:Array.from({length:3},()=>({tags:["beta"],summary:""})),cutoffs:{domains:[]}});
  const result=blindRank([{blindId:"a",claims:[claim("alpha","CERTIFICATION","VERIFIED",{tags:["alpha"]})]}],simple);
  assert.equal(result.rows[0].similarity,70.71);
});
test("academic and work facts validate by type, and gaps use only aggregated evidence",()=>{
  assert.equal(claimSchema.safeParse({kind:"CERTIFICATION",source:"MANUAL_PROOF",evidenceUrl:"https://example.com/1",facts:{title:"Test",ug:99}}).success,false);
  assert.deepEqual(gapTags([], [["sql"],["sql"],["sql"],["sql"]]),[]);
  assert.deepEqual(gapTags(["excel"], [["sql","excel"],["sql"],["sql"],["forecasting"],["forecasting"]]),["sql"]);
  assert.equal(readiness({caseScore:49,quantScore:99,proofScore:99,mockScore:99}),"INTERVENTION_REQUIRED");
});
test("DA displacement is stable and verifier detects a deliberately unstable allocation",()=>{
  const market:Market={students:[{id:"a",choices:["x","y"]},{id:"b",choices:["x"]}],roles:[
    {id:"x",capacity:1,preferences:["b","a"]},{id:"y",capacity:1,preferences:["a"]}]};
  const result=deferredAcceptance(market);
  assert.deepEqual(result.assignments,[{studentId:"a",jobId:"y"},{studentId:"b",jobId:"x"}]);
  assert.equal(result.proposals,3);assert.deepEqual(result.blockingPairs,[]);
  assert.deepEqual(verifyStability(market,[{studentId:"a",jobId:"x"}]),[{student:"b",job:"x"}]);
});
test("DA checks capacity, acceptability and stability across 150 seeded markets",()=>{
  let seed=9182;const draw=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
  const order=(ids:string[])=>ids.map(id=>({id,n:draw()})).sort((a,b)=>a.n-b.n).filter(()=>draw()>.2).map(x=>x.id);
  for(let pass=0;pass<150;pass++){
    const ids=["a","b","c","d","e","f"],jobs=["p","q","r"];
    const market:Market={students:ids.map(id=>({id,choices:order(jobs)})),roles:jobs.map(id=>({id,capacity:Math.floor(draw()*4),preferences:order(ids)}))};
    const outcome=deferredAcceptance(market);
    assert.deepEqual(outcome.blockingPairs,[]);
    assert.equal(new Set(outcome.assignments.map(x=>x.studentId)).size,outcome.assignments.length);
    for(const role of market.roles) assert.ok(outcome.assignments.filter(x=>x.jobId===role.id).length<=role.capacity);
    for(const match of outcome.assignments){
      assert.ok(market.students.find(x=>x.id===match.studentId)?.choices.includes(match.jobId));
      assert.ok(market.roles.find(x=>x.id===match.jobId)?.preferences.includes(match.studentId));
    }
    assert.deepEqual(deferredAcceptance({...market,students:[...market.students].reverse()}).assignments,outcome.assignments);
  }
});
test("slot optimizer keeps overlapping rooms, panels and students apart and exposes shortages",()=>{
  const windows=[{jobId:"x",panel:"shared",room:"A",start:0,end:2*SLOT_MS},{jobId:"y",panel:"other",room:"A",start:0,end:2*SLOT_MS}];
  const queue=[{id:"1",jobId:"x",studentId:"a",priority:1},{id:"2",jobId:"y",studentId:"a",priority:1},
    {id:"3",jobId:"y",studentId:"b",priority:2}];
  const result=optimizeSlots(queue,windows);
  assert.equal(result.assigned.length,2);assert.deepEqual(result.unassigned,["3"]);
  assert.ok(result.assigned.every(s=>!collision(s,result.assigned)));
  assert.equal(result.assigned[0].end,result.assigned[1].start);
});
const comp=compensationSchema.parse({currency:"INR",country:"IN",locationType:"DOMESTIC",sector:"Finance",functionRole:"IB",city:"Mumbai",fixedYearly:100000,oneTime:15000,esopGrant:40000,variableMax:15000,yearOneBenefits:5000,beyondYearOne:100000});
test("IPRS uses integer heads, explicit or assumed vesting, excludes later years and splits currencies",()=>{
  const amount=compensationHeads(comp);
  assert.equal(amount.totalGuaranteed,115000);assert.equal(amount.yearOneMEP,145000);assert.equal(amount.vestingAssumed,true);
  assert.equal(compensationHeads({...comp,yearOneVested:0}).yearOneMEP,135000);
  const heads=summarizeCompensation([comp,{...comp,oneTime:25000},{...comp,currency:"USD",locationType:"INTERNATIONAL",country:"US"}]);
  assert.equal(heads.find(x=>x.group==="INR / Market / DOMESTIC")?.oneTime.median,20000);
  assert.equal(heads.find(x=>x.group==="USD / Market / INTERNATIONAL")?.count,1);
});
test("canonical signatures bind changed data, encryption binds the tenant, and TOTP agrees with RFC vector",()=>{
  assert.equal(canonicalJSON({b:2,a:1}),'{"a":1,"b":2}');
  const digest=sha(canonicalJSON({role:"STUDENT",reason:"apply"}));
  const sig=signed(digest);
  assert.ok(authentic(digest,sig));assert.equal(authentic(sha("changed"),sig),false);
  const secret=encrypt("anonymous","tenant");
  assert.equal(decrypt(secret,"tenant"),"anonymous");assert.throws(()=>decrypt(secret,"other"));
  assert.equal(totp(Buffer.from("12345678901234567890").toString("hex"),59000),"287082");
});
