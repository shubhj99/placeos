import { blindRank,features,type BlindCandidate } from "./scoring";
import type { JobSetup } from "./contracts";

function similarity(a:number[],b:number[]) {
  let dot=0,aa=0,bb=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}
  return Math.max(0,Math.min(1,dot/(Math.sqrt(aa*bb)||1)));
}
export async function match(candidates:BlindCandidate[],setup:JobSetup) {
  const key=process.env.CLEARPLACE_EMBEDDING_KEY;
  if(!key||!candidates.length||candidates.length>250) return blindRank(candidates,setup);
  const text=[setup.description,...setup.benchmarks.map(x=>[...x.tags,x.summary].join(" ")),...candidates.map(x=>features(x.claims).text||"no verified competency tags")];
  const start=Date.now();
  try {
    const response=await fetch("https://api.openai.com/v1/embeddings",{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:"text-embedding-3-small",input:text,encoding_format:"float"})});
    if(!response.ok) throw new Error("Embedding request failed");
    const result=await response.json() as {data:{index:number;embedding:number[]}[];usage?:{total_tokens?:number}};
    const rows=[...result.data].sort((a,b)=>a.index-b.index), size=rows[0]?.embedding?.length;
    if(rows.length!==text.length||!size||size>8192||rows.some((x,i)=>i!==x.index||!Array.isArray(x.embedding)||x.embedding.length!==size||x.embedding.some(n=>!Number.isFinite(n)||Math.abs(n)>1e6))) throw new Error("Invalid embedding payload");
    const sample=rows.slice(1,1+setup.benchmarks.length);
    const normalized=rows.map(row=>{const length=Math.hypot(...row.embedding)||1;return row.embedding.map(n=>n/length);});
    const target=normalized[0].map((n,i)=>.5*n+.5*normalized.slice(1,1+sample.length).reduce((sum,b)=>sum+b[i],0)/sample.length);
    const scores=new Map(candidates.map((c,i)=>{
      const vector=rows[1+sample.length+i].embedding;
      const score=features(c.claims).text ? similarity(vector,target) : 0;
      return [c.blindId,score];
    }));
    console.info("ClearPlace embeddings",{ms:Date.now()-start,tokens:result.usage?.total_tokens});
    return blindRank(candidates,setup,scores);
  } catch {
    console.warn("ClearPlace embedding fallback",{ms:Date.now()-start});
    return blindRank(candidates,setup);
  }
}
