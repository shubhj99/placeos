import { notFound } from "next/navigation";
import { database } from "../../../src/db";
import { authentic,canonicalJSON,publicKey,sha } from "../../../src/crypto";
import { ReferralForm } from "../../referral";

export const dynamic="force-dynamic";
export const metadata={robots:{index:false,follow:false}};
export default async function Passport({params}:{params:Promise<{passportHash:string}>}) {
  const {passportHash}=await params;
  const p=await database().passport.findFirst({where:{publicId:passportHash,shared:true},select:{snapshot:true,signature:true}});
  if(!p)notFound();
  const s=p.snapshot as {name:string;issuer:string;background:string;issuedAt:string;claims:{kind:string;source:string;facts:{title:string;summary:string;tags:string[]};proof?:string}[]};
  const hash=sha(canonicalJSON(s)),valid=authentic(hash,p.signature);
  if(!valid) return <main className="shell"><h1>Passport verification failed</h1></main>;
  return <main className="shell"><a href="/passport">Verified talent directory</a><div className="hero"><div className="eyebrow">{s.issuer}</div><h1>{s.name}</h1><p>{s.background}</p><span className="badge good">Ed25519 signature verified</span></div>
    <section className="card"><h2>Verified facts</h2>{s.claims.map((c,i)=><article key={i} className="py-2 border-b border-slate-800">
      <h3>{c.facts.title}</h3><small>{c.source}</small><p>{c.facts.summary}</p>{c.facts.tags.map(t=><span className="chip" key={t}>{t}</span>)}{c.proof&&<a className="ml-2" href={c.proof} rel="noreferrer">Proof of work</a>}</article>)}</section>
    <ReferralForm id={passportHash}/>
    <details className="card"><summary>Verification record</summary><p>SHA-256 <code>{hash}</code></p><p>Signature <code>{p.signature}</code></p><pre className="whitespace-pre-wrap">{publicKey()}</pre></details>
  </main>;
}
