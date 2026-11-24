import { factsSchema, type Claim, type Cutoffs, type JobSetup } from "./contracts";

const sorted=(values:Iterable<string>)=>[...new Set(values)].sort();
export const normalize=(value:string)=>value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
const aliases:Record<string,string>={"financial modelling":"financial modeling","structured query language":"sql","data visualisation":"data visualization","powerbi":"power bi","supply-chain":"supply chain"};
export const canonical=(value:string)=>aliases[normalize(value)]??normalize(value);
const stop=new Set("a an and are as at be by for from in is it of on or that the to we with you our will role work years months".split(" "));
function tokens(text:string) {
  let clean=normalize(text);
  for(const [alias,name] of Object.entries(aliases)) clean=clean.replaceAll(alias,name);
  const words=(clean.match(/[\p{L}\p{N}+#]+/gu)??[]).filter(w=>(w.length>=2||w==="r")&&!stop.has(w)&&!/^[0-9]+$/.test(w));
  return new Set([...words,...words.slice(1).map((word,i)=>words[i]+" "+word)]);
}
export function verifiedFacts<T extends Claim>(claims:T[]) {
  return claims.filter(c=>c.status==="VERIFIED").flatMap(c=>{
    const parsed=factsSchema.safeParse(c.facts);
    return parsed.success?[{...c,facts:parsed.data}]:[];
  });
}
export function features(claims:Claim[]) {
  const facts=verifiedFacts(claims);
  const max=(values:number[])=>values.length?Math.max(...values):null;
  const ug=max(facts.flatMap(c=>c.kind==="ACADEMIC_10_12_UG"&&c.facts.ug!==undefined?[c.facts.ug]:[]));
  const cgpa=max(facts.flatMap(c=>c.kind==="MBA_CGPA"&&c.facts.cgpa!==undefined?[c.facts.cgpa]:[]));
  const work=facts.flatMap(c=>c.kind==="WORK_EX"&&c.facts.domain&&c.facts.months!==undefined?[{domain:canonical(c.facts.domain),months:c.facts.months}]:[]);
  // Longest verified work spell avoids inflating tenure when role dates overlap.
  const tags=sorted(facts.filter(c=>c.kind!=="ACADEMIC_10_12_UG"&&c.kind!=="MBA_CGPA").flatMap(c=>c.facts.tags.map(canonical)));
  const domains=sorted(work.map(w=>w.domain));
  return {ug,cgpa,work,domains,tags,text:[...tags,...domains].join(" ")};
}

type Feature=ReturnType<typeof features>;
export function hardCutoff(f:Feature,c:Cutoffs) {
  const domains=c.domains.map(canonical);
  const relevant=f.work.filter(w=>!domains.length||domains.includes(w.domain));
  const tenure=Math.max(0,...relevant.map(w=>w.months));
  const misses=[
    ...(c.minUG!==undefined&&(f.ug===null||f.ug<c.minUG)?[{key:"UG %",required:c.minUG,value:f.ug}]:[]),
    ...(c.minCGPA!==undefined&&(f.cgpa===null||f.cgpa<c.minCGPA)?[{key:"MBA CGPA",required:c.minCGPA,value:f.cgpa}]:[]),
    ...(c.minMonths!==undefined&&tenure<c.minMonths?[{key:"Verified work months",required:c.minMonths,value:tenure}]:[]),
    ...(domains.length&&!relevant.length?[{key:"Work domain",required:domains,value:f.domains}]:[])
  ];
  return {pass:misses.length===0,misses,tenure};
}
function vector(terms:Set<string>,idf:Map<string,number>) {
  const entries=[...terms].map(key=>[key,idf.get(key)??1] as const);
  const norm=Math.sqrt(entries.reduce((sum,[,weight])=>sum+weight**2,0))||1;
  return new Map(entries.map(([key,weight])=>[key,weight/norm]));
}
function centroid(jd:Map<string,number>,benchmarks:Map<string,number>[]) {
  const result=new Map<string,number>();
  for(const [key,weight] of jd) result.set(key,weight*.5);
  for(const doc of benchmarks) for(const [key,weight] of doc) result.set(key,(result.get(key)??0)+weight*.5/benchmarks.length);
  const length=Math.sqrt([...result.values()].reduce((sum,n)=>sum+n*n,0))||1;
  return new Map([...result].map(([key,n])=>[key,n/length]));
}
export interface BlindCandidate {blindId:string;claims:Claim[]}
export function blindRank(candidates:BlindCandidate[],setup:JobSetup,remote?:ReadonlyMap<string,number>) {
  const jd=tokens(setup.description);
  const benchmark=setup.benchmarks.map(b=>tokens([...b.tags,b.summary].join(" ")));
  const inputs=candidates.map(candidate=>{
    const feature=features(candidate.claims);
    return {blindId:candidate.blindId,feature,filter:hardCutoff(feature,setup.cutoffs),doc:tokens(feature.text)};
  });
  const docs=[jd,...benchmark,...inputs.filter(x=>x.filter.pass).map(x=>x.doc)];
  const frequencies=new Map<string,number>();
  for(const doc of docs) for(const key of doc) frequencies.set(key,(frequencies.get(key)??0)+1);
  const idf=new Map([...frequencies].map(([key,count])=>[key,1+Math.log((docs.length+1)/(count+1))]));
  const target=centroid(vector(jd,idf),benchmark.map(b=>vector(b,idf)));
  const rows=inputs.map(row=>{
    const local=Math.min(1,[...vector(row.doc,idf)].reduce((sum,[key,weight])=>sum+weight*(target.get(key)??0),0));
    const similarity=row.filter.pass?Math.round(10000*(remote?.get(row.blindId)??local))/100:null;
    return {blindId:row.blindId,pass:row.filter.pass,misses:row.filter.misses,similarity,tags:row.feature.tags};
  }).sort((a,b)=>(b.similarity??-1)-(a.similarity??-1)||a.blindId.localeCompare(b.blindId));
  return {rows,passCount:rows.filter(r=>r.pass).length,total:rows.length,mode:remote?"OPENAI_EMBEDDING":"TFIDF_V1"};
}
export function gapTags(own:string[],shortlist:string[][]) {
  if(shortlist.length<5) return [];
  const frequency=new Map<string,number>();
  for(const tags of shortlist) for(const tag of new Set(tags)) frequency.set(tag,(frequency.get(tag)??0)+1);
  return [...frequency].filter(([tag,count])=>!own.includes(tag)&&count*2>=shortlist.length).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,3).map(([tag])=>tag);
}

export function readiness(x:{caseScore:number;quantScore:number;proofScore:number;mockScore:number}) {
  const values=[x.caseScore,x.quantScore,x.proofScore,x.mockScore];
  return values.some(x=>x<50)?"INTERVENTION_REQUIRED":values.some(x=>x<70)?"WATCHLIST":"READY";
}
