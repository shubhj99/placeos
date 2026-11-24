import { createCipheriv,createDecipheriv,createHash,createHmac,createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,sign,verify,type KeyObject } from "node:crypto";
import { mkdirSync,readFileSync,writeFileSync } from "node:fs";
import { join } from "node:path";

export function canonicalJSON(value:unknown):string {
  if(value===null||typeof value!=="object") return JSON.stringify(value);
  if(Array.isArray(value)) return "["+value.map(canonicalJSON).join(",")+"]";
  return "{"+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0)
    .map(([key,v])=>JSON.stringify(key)+":"+canonicalJSON(v)).join(",")+"}";
}
export const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
const local=()=>!process.env.DATABASE_URL;
let cached:{signing:KeyObject;publicKey:KeyObject;vault:Buffer;blind:Buffer}|undefined;
function keys() {
  if(cached) return cached;
  let signing=process.env.CLEARPLACE_SIGNING_KEY?.replaceAll("\\n","\n"), vault=process.env.CLEARPLACE_VAULT_KEY, blind=process.env.CLEARPLACE_BLIND_KEY;
  if(local()&&(!signing||!vault||!blind)) {
    const directory=join(process.cwd(),".placeos");
    mkdirSync(directory,{recursive:true});
    const path=join(directory,"keys.json");
    try {
      const generated=generateKeyPairSync("ed25519").privateKey.export({format:"pem",type:"pkcs8"}).toString();
      writeFileSync(path,JSON.stringify({signing:generated,vault:randomBytes(32).toString("base64"),blind:randomBytes(32).toString("base64")}),{mode:0o600,flag:"wx"});
    } catch(error) {if((error as NodeJS.ErrnoException).code!=="EEXIST") throw error;}
    const persisted=JSON.parse(readFileSync(path,"utf8")) as {signing:string;vault:string;blind:string};
    signing??=persisted.signing;vault??=persisted.vault;blind??=persisted.blind;
  }
  if(!signing||!vault||!blind) throw new Error("Configure signing, vault and blind keys before connecting PostgreSQL.");
  const key=createPrivateKey(signing), v=Buffer.from(vault,"base64"), b=Buffer.from(blind,"base64");
  if(key.asymmetricKeyType!=="ed25519"||v.length!==32||b.length!==32) throw new Error("Invalid ClearPlace key material");
  return cached={signing:key,publicKey:createPublicKey(key),vault:v,blind:b};
}
export const signed=(value:string)=>sign(null,Buffer.from(value),keys().signing).toString("base64url");
export const publicKey=()=>keys().publicKey.export({type:"spki",format:"pem"}).toString();
export const authentic=(value:string,signature:string)=>verify(null,Buffer.from(value),keys().publicKey,Buffer.from(signature,"base64url"));
export const blindId=(job:string,student:string)=>"CP-"+createHmac("sha256",keys().blind).update(job+"\0"+student).digest("hex").slice(0,20);
export function encrypt(message:string,institution:string) {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",keys().vault,iv);
  cipher.setAAD(Buffer.from(institution));
  const bytes=Buffer.concat([cipher.update(message,"utf8"),cipher.final()]);
  return [iv,cipher.getAuthTag(),bytes].map(b=>b.toString("base64url")).join(".");
}
export function decrypt(value:string,institution:string) {
  const [iv,tag,data]=value.split(".").map(x=>Buffer.from(x,"base64url"));
  const cipher=createDecipheriv("aes-256-gcm",keys().vault,iv);
  cipher.setAAD(Buffer.from(institution));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data),cipher.final()]).toString("utf8");
}
export function totp(key:string,now=Date.now()) {
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
  const mac=createHmac("sha1",Buffer.from(key,"hex")).update(counter).digest();
  const offset=mac[mac.length-1]&15;
  return ((mac.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,"0");
}
