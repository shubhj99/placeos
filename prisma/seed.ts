import {writeFile} from "node:fs/promises";
import {append,database,pg,type Actor} from "../src/db";
import {blindId,canonicalJSON,encrypt,sha,signed} from "../src/crypto";
import {mintMagicLink} from "../src/auth";

if(pg) throw new Error("Synthetic seed is restricted to the local SQLite database.");
const db=database(), institutionId="clearplace-demo", DAY=86400000;
const users=[
  {id:"student-demo",role:"STUDENT",name:"Reva Iyer",studentId:"s35"},
  {id:"student-candidate",role:"STUDENT",name:"Aanya Mehta",studentId:"s01"},
  {id:"student-passport",role:"STUDENT",name:"Neha Kamat",studentId:"s36"},
  {id:"student-ppo",role:"STUDENT",name:"Kabir Malhotra",studentId:"s31"},
  {id:"ops-clean",role:"PLACECOM_OPS",name:"Placement Desk",studentId:null},
  {id:"ops-conflict",role:"PLACECOM_OPS",name:"Aanya Mehta · student coordinator",studentId:"s01"},
  {id:"ops-student-2",role:"PLACECOM_OPS",name:"Arjun Nair · student coordinator",studentId:"s02"},
  {id:"ops-student-3",role:"PLACECOM_OPS",name:"Meera Kulkarni · student coordinator",studentId:"s03"},
  {id:"DEAN_AUDITOR",role:"DEAN_AUDITOR",name:"Placement Chair",studentId:null},
  {id:"EXTERNAL_IPRS_AUDITOR",role:"EXTERNAL_IPRS_AUDITOR",name:"Independent IPRS reviewer",studentId:null}
];
const names=["Aanya Mehta","Arjun Nair","Meera Kulkarni","Vikram Singh","Diya Banerjee","Rohan Desai","Kavya Patel","Zoya Khan","Siddharth Rao","Ishita Bose",
  "Aditya Sharma","Ananya Menon","Dev Agarwal","Tanvi Joshi","Nikhil Verma","Riya Sethi","Arnav Sinha","Sana Sheikh","Rahul Pillai","Pooja Shah",
  "Mihir Bhat","Ira Gupta","Pranav Reddy","Lavanya Das","Karan Gill","Radhika Jain","Neel Suri","Shreya Rao","Varun Iyer","Amrita Paul",
  "Kabir Malhotra","Nandini Sen","Yash Chawla","Parth Ahuja","Reva Iyer","Neha Kamat","Harsh Vyas","Mitali Kar","Aditi Saxena","Omkar Patil"];
const profiles=[
  ["IIT Kharagpur · B.Tech","Consulting","market sizing","storylining","financial modeling"],
  ["NIT Trichy · B.Tech","Finance","valuation","financial modeling","excel"],
  ["SRCC · B.Com","FMCG","consumer insights","brand management","forecasting"],
  ["St. Stephen’s · Economics","Technology","product discovery","sql","experimentation"],
  ["Chartered Accountant","General Management","operations","stakeholder management","strategy"],
  ["Mumbai University · BMS","Restructuring","cash flow","turnaround","financial modeling"],
  ["Delhi University · BA / fresher","Analytics","sql","business analysis","dashboarding"],
  ["PES University · BE","Technology","product analytics","sql","customer research"]
] as const;
const recruiters=[
  {key:"bain",company:"Bain & Co.",title:"Associate Consultant",sector:"Consulting",domain:"Consulting",tags:["market sizing","storylining","financial modeling"],tier:4,dream:true},
  {key:"gs",company:"Goldman Sachs",title:"Investment Banking Associate",sector:"Financial services",domain:"Finance",tags:["valuation","financial modeling","excel"],tier:5,dream:true},
  {key:"hul",company:"HUL",title:"Brand Management Trainee",sector:"FMCG",domain:"FMCG",tags:["consumer insights","brand management","forecasting"],tier:3,dream:false},
  {key:"razorpay",company:"Razorpay",title:"Product Manager",sector:"FinTech",domain:"Technology",tags:["product discovery","sql","experimentation"],tier:4,dream:true},
  {key:"tas",company:"TAS",title:"General Management Associate",sector:"Conglomerate",domain:"General Management",tags:["operations","stakeholder management","strategy"],tier:2,dream:false},
  {key:"am",company:"Alvarez & Marsal",title:"Restructuring Associate",sector:"Advisory",domain:"Restructuring",tags:["cash flow","turnaround","financial modeling"],tier:3,dream:false}
];
const sid=(i:number)=>"s"+String(i+1).padStart(2,"0");
const a=(id:string,role:Actor["role"],jobId:string|null=null):Actor=>({id,role,jobId,institutionId,name:id,studentId:null});
const chair=a("DEAN_AUDITOR","DEAN_AUDITOR");
const verified=(id:string,studentId:string,kind:string,source:string,facts:object,status="VERIFIED")=>({
  id,studentId,kind,source,status,evidenceUrl:"https://example.org/clearplace-demo/"+id,facts:{title:"Evidence",summary:"",tags:[],...facts},
  decidedAt:status==="VERIFIED"?new Date("2025-06-01T09:00:00Z"):null
});

try {
  if(!await db.institution.findUnique({where:{id:institutionId}})) await db.$transaction(async tx=>{
    const now=Date.now();
    const hour=3600000;
    const rounded=Math.ceil(now/(30*60*1000))*30*60*1000;
    const day0=new Date(now-4*DAY),day3=new Date(now-DAY), rehearsal=new Date(now+4*DAY);
    await tx.institution.create({data:{id:institutionId,name:"ClearPlace School of Management · demo",day0,day3,policy:"ALLOW_SINGLE_DREAM_UPGRADE"}});
    await tx.cluster.createMany({data:[
      {id:"history",institutionId,label:"Historical finalised offers",closesAt:new Date(now-12*DAY),clearedAt:new Date(now-11*DAY),
        result:{assignments:[],unmatched:[],blockingPairs:[],proposals:0,waitlists:{}}},
      {id:"day0-alpha",institutionId,label:"Day 0 · Consulting, IB and FMCG",closesAt:new Date(now-2*hour)},
      {id:"day0-beta",institutionId,label:"Day 0 · Product, General Management and Restructuring",closesAt:new Date(now-hour)},
      {id:"live-rehearsal",institutionId,label:"Live scheduling rehearsal",closesAt:rehearsal}
    ]});
    await tx.student.createMany({data:names.map((name,i)=>({id:sid(i),institutionId,name,background:profiles[i%profiles.length][0],
      ppoAccepted:i>=30&&i<=33,placed:i>=12&&i<=23,placementTier:i>=12&&i<=23?recruiters[Math.floor((i-12)/2)].tier:null}))});
    await tx.user.createMany({data:[...users.map(u=>({...u,institutionId,totpKey:u.role==="STUDENT"?
      encrypt(sha(u.id).slice(0,40),institutionId):null})),...recruiters.map(r=>({id:"recruiter-"+r.key,institutionId,role:"RECRUITER_MAGIC_LINK",name:r.company,studentId:null,totpKey:null}))]});
    await tx.recusal.create({data:{opsId:"ops-conflict",studentId:"s02"}});
    await tx.readiness.createMany({data:names.map((_,i)=>({studentId:sid(i),caseScore:43+(i*13)%56,quantScore:51+(i*7)%48,
      proofScore:47+(i*9)%52,mockScore:49+(i*11)%50,mentor:i%9===0?"Faculty mentor · career lab":null}))});
    const claimRows=names.flatMap((_,i)=>{
      const s=sid(i),[background,domain,...tags]=profiles[i%profiles.length];
      const rows=[
        verified(s+"-ac",s,"ACADEMIC_10_12_UG","REGISTRAR_API",{title:background,tenth:74+i%25,twelfth:72+i%26,ug:62+(i*7)%33}),
        verified(s+"-mba",s,"MBA_CGPA","REGISTRAR_API",{title:"MBA transcript",cgpa:Number((6.7+(i*0.17)%3).toFixed(2))}),
        verified(s+"-project",s,"PROOF_OF_WORK_PROJECT","REGISTRAR_API",{title:domain+" practicum",tags,summary:"Completed a scoped industry analysis with a reproducible workbook and faculty review."}),
        verified(s+"-intern",s,"INTERNSHIP","MANUAL_PROOF",{title:domain+" summer internship",months:2,domain,tags})
      ];
      if(i%8!==6&&i%9!==8) rows.push(verified(s+"-work",s,"WORK_EX","EPFO_PAYSLIP_OCR",{title:domain+" analyst",domain,months:12+(i*7)%37,tags}));
      rows.push(verified(s+"-extra",s,i%2?"CERTIFICATION":"COMPETITION_SPIKE","DIGILOCKER_MOCK",{title:i%2?"Business analytics certificate":"Campus case competition",tags:["problem solving"]},i%6?"VERIFIED":"PENDING"));
      return rows;
    });
    claimRows.push(verified("s01-draft","s01","CERTIFICATION","MANUAL_PROOF",{title:"Unverified future claim",tags:["unverified-should-never-appear"]},"DRAFT"));
    await tx.verifiedClaim.createMany({data:claimRows});
    const demoComp=(r:(typeof recruiters)[number],i:number,international=false)=>({
      currency:international?"USD":"INR",country:international?"US":"IN",locationType:international?"INTERNATIONAL":"DOMESTIC",sector:r.sector,
      functionRole:r.title,city:international?"New York":i%2?"Mumbai":"Bengaluru",fixedYearly:international?12500000:190000000+i*13500000,
      oneTime:international?1100000:18000000+i*500000,esopGrant:international?2400000:40000000,
      yearOneVested:international?600000:10000000,vestingAssumed:true,variableMax:international?2200000:28000000,
      yearOneBenefits:international?500000:9000000,beyondYearOne:international?1800000:30000000
    });
    for(const [i,r] of recruiters.entries()) {
      const action=a("recruiter-"+r.key,"RECRUITER_MAGIC_LINK","live-"+r.key);
      const base={institutionId,recruiterId:action.id,company:r.company,title:r.title,tier:r.tier,dream:r.dream,
        description:r.title+" in "+r.domain+". Apply "+r.tags.join(", ")+" to commercial decisions and measurable outcomes.",
        benchmarks:[{tags:r.tags,summary:"structured problem solving"},{tags:[...r.tags,"stakeholder management"],summary:"decision support"},
          {tags:[...r.tags,"business analysis"],summary:"customer and business outcomes"}],cutoffs:{minUG:69,minCGPA:6.8,...(i===1?{minMonths:18}:{}),domains:[]},
        capacity:2};
      const live="live-"+r.key, clear="day-"+r.key, old="hist-"+r.key;
      await tx.job.createMany({data:[{id:live,clusterId:"live-rehearsal",...base},{id:clear,clusterId:i<3?"day0-alpha":"day0-beta",...base},
        {id:old,clusterId:"history",...base}]});
      await tx.compensation.createMany({data:[{jobId:old,...demoComp(r,i,i===1)},{jobId:clear,...demoComp(r,i)},{jobId:live,...demoComp(r,i)}]});
      const start=rounded+3*hour;
      await tx.panelWindow.createMany({data:[{id:live+"-a",jobId:live,room:i<3?"Room A":"Room B",panel:r.company+" panel",start:new Date(start),end:new Date(start+5*hour)},
        {id:live+"-b",jobId:live,room:"Backup "+(i+1),panel:r.company+" alternate",start:new Date(start+hour),end:new Date(start+5*hour)}]});
      for(let j=0;j<2;j++) await tx.application.create({data:{id:"offer-"+old+"-"+j,jobId:old,studentId:sid(12+i*2+j),state:"FINALIZED",compensationSnapshot:demoComp(r,i,i===1)}});
      const historicCandidates=(i<3?[3,4,5,6,7,8]:[6,7,8,9,10,11]).map((idx,n)=>({id:"app-"+clear+"-"+sid(idx),jobId:clear,studentId:sid(idx),state:"INTERVIEW_RANKED",interviewRank:(n+i)%6+1}));
      await tx.application.createMany({data:historicCandidates});
      for(const row of historicCandidates) {
        const t=now-DAY+(i*8+row.interviewRank)*30*60*1000;
        await tx.interviewSlot.create({data:{applicationId:row.id,actorId:"ops-clean",panel:r.company+" panel",room:"Historical "+r.key,
          startsAt:new Date(t),endsAt:new Date(t+30*60*1000)}});
      }
      const applicantIds=i===0?[0,1,2,3,4,5,6,7,8,9,10,11,24,25]:[i%3,(i+1)%3,3,4,5,6,7,8,9,10,11,24,25,26,27,28,29];
      const published=i===0;
      const examples=applicantIds.slice(0,7);
      await tx.application.createMany({data:applicantIds.map((idx,n)=>{
        const state=published?(n<4||n===6?"SHORTLISTED":n<6?"WAITLISTED":"REJECTED"):"APPLIED";
        return {id:"app-"+live+"-"+sid(idx),jobId:live,studentId:sid(idx),state,
          ...(state==="REJECTED"?{diagnostic:{stage:n%2?"HARD_FILTER":"SEMANTIC_RANK",total:applicantIds.length,passCount:10,
            ...(n%2?{misses:[{key:"UG %",value:66,required:69}]}:{missingTags:["storylining","market sizing"]})}}:{})};
      })});
      if(published) {
        let previous:string|null=null;
        for(const version of [1,2]) {
          const entries=examples.slice(0,version===1?6:7).map((idx,n)=>({blindId:blindId(live,sid(idx)),state:n<4||n===6?"SHORTLISTED":"WAITLISTED"}));
          const diff={from:version-1,to:version,previous,added:(version===1?entries:[entries.at(-1)!]).map(e=>e.blindId),reason:version===1?"RECRUITER_PUBLICATION":"RECRUITER_EXPLICIT_SPOT_ADD · Verified case evidence reviewed",timestamp:new Date(now-((3-version)*hour)).toISOString(),signer:action.id};
          const hash=sha(canonicalJSON({jobId:live,version,entries,diff}));
          const ledger=await append(tx,action,version===1?"SHORTLIST_PUBLISHED":"SHORTLIST_SPOT_ADD",live,{hash,diff},version===2?"HIGH_OVERRIDE":"NORMAL");
          await tx.shortlist.create({data:{jobId:live,version,entries,diff,eventHash:ledger.hash,signature:signed(hash)}});
          previous=ledger.hash;
        }
      }
      await tx.recruiterCRMRecord.createMany({data:[2024,2025,2026].map((year,j)=>({id:r.key+"-"+year,institutionId,company:r.company,
        year,cutoffs:{minUG:65+i,minMonths:i===1?18:0},applications:80+i*12+j*9,shortlisted:14+i+j,offered:4+i%3,accepted:3+i%3,
        joinedAtSixMonths:Math.min(3+i%3,2+(i+j)%3),alumniChampion:["Alumni contact · Strategy","Alumni contact · Campus hiring","Alumni contact · MBA programme"][i%3],
        interviewDebrief:["Show the assumptions behind unit economics.","Structure the case and verify key constraints.","Use specific evidence for ownership and results."][i%3]}))});
    }
    for(let i=3;i<=11;i++) {
      const sidValue=sid(i);
      if(i<=8) {
        const ids=["day-bain","day-gs","day-hul"];
        await tx.preference.create({data:{clusterId:"day0-alpha",studentId:sidValue,jobIds:[...ids.slice(i%3),...ids.slice(0,i%3)]}});
      }
      if(i>=6) {
        const ids=["day-razorpay","day-tas","day-am"];
        await tx.preference.create({data:{clusterId:"day0-beta",studentId:sidValue,jobIds:[...ids.slice(i%3),...ids.slice(0,i%3)]}});
      }
    }
    await tx.optOut.create({data:{studentId:"s35",requestedAt:new Date(now-hour),releasesAt:new Date(now+71*hour),reason:"OFF_CAMPUS_OFFER",state:"COOLING"}});
    await tx.coercionReport.create({data:{id:"demo-flag",institutionId,ciphertext:encrypt("Synthetic example: an informal message asked me to withdraw before I had reviewed my options.",institutionId)}});
    for(let i=35;i<40;i++) {
      const publicId="demo-passport-"+sid(i), issuedAt=new Date(now-hour).toISOString();
      const facts=claimRows.filter(c=>c.studentId===sid(i)&&c.status==="VERIFIED"&&["REGISTRAR_API","EPFO_PAYSLIP_OCR"].includes(c.source));
      const snapshot={id:publicId,issuer:"ClearPlace School of Management · demo",issuedAt,name:names[i],background:profiles[i%profiles.length][0],
        claims:facts.map(c=>({kind:c.kind,source:c.source,facts:c.facts,...(c.kind==="PROOF_OF_WORK_PROJECT"?{proof:c.evidenceUrl}:{})}))};
      const signature=signed(sha(canonicalJSON(snapshot)));
      await tx.passport.create({data:{studentId:sid(i),publicId,issuedAt:new Date(issuedAt),shared:true,snapshot,signature}});
      await append(tx,chair,"PASSPORT_ISSUED",publicId,{signature,synthetic:true});
    }
    await append(tx,a("ops-clean","PLACECOM_OPS"),"INTERVIEW_OVERRIDE","app-day-bain-s04",{reasonCode:"TECHNICAL_DISRUPTION",justification:"Synthetic incident. The conference room was changed following a network failure."},"HIGH_OVERRIDE");
    await append(tx,a("ops-student-2","PLACECOM_OPS"),"INTERVIEW_OVERRIDE","app-day-hul-s06",{reasonCode:"MEDICAL_EMERGENCY_SWAP",justification:"Synthetic incident. The candidate received the next available window."},"HIGH_OVERRIDE");
    await append(tx,chair,"SYNTHETIC_SEED",institutionId,{students:40,recruiters:6,historicalFinalized:12});
  },{timeout:35000});
  const links=Object.fromEntries(await Promise.all(recruiters.map(async r=>[r.company,"/r/"+await mintMagicLink("recruiter-"+r.key,"live-"+r.key)])));
  await writeFile(".placeos/demo-links.json",JSON.stringify(links,null,2),{mode:0o600});
  console.log("ClearPlace synthetic campus ready. Local magic links expire in 15 minutes. See .placeos/demo-links.json.");
}finally{await db.$disconnect();}
