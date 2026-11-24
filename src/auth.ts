import { createHash,randomBytes,scrypt,timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Role } from "./contracts";
import { database,type Actor } from "./db";

const secret=()=>randomBytes(32).toString("hex");
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const derive=promisify(scrypt);
export const demoEnabled=()=>process.env.CLEARPLACE_DEMO==="1"&&!process.env.DATABASE_URL;
export const tokenFor=(request:Request)=>request.headers.get("cookie")?.match(/(?:^|;\s*)clearplace=([a-f0-9]{64})(?:;|$)/)?.[1];
export const cookie=(token:string,seconds:number,secure:boolean)=>"clearplace="+token+"; HttpOnly; SameSite=Lax; Path=/; Max-Age="+seconds+(secure?"; Secure":"");

export async function passwordHash(password:string) {
  const salt=randomBytes(16).toString("hex");
  return salt+"."+((await derive(password,salt,64)) as Buffer).toString("hex");
}
export async function openSession(userId:string,jobId:string|null=null) {
  const token=secret();
  await database().session.create({data:{hash:hash(token),userId,jobId,expiresAt:new Date(Date.now()+28800000)}});
  return token;
}
export async function passwordLogin(userId:string,password:string) {
  const user=await database().user.findUnique({where:{id:userId}});
  const [salt,digest]=(user?.passwordHash??"0".repeat(32)+"."+"0".repeat(128)).split(".");
  const derived=(await derive(password,salt,64)) as Buffer, expected=Buffer.from(digest,"hex");
  if(expected.length!==64||!timingSafeEqual(derived,expected)||!user?.passwordHash||user.role==="RECRUITER_MAGIC_LINK") return null;
  return openSession(userId);
}
export async function actorFor(token:string|undefined):Promise<Actor|null> {
  if(!token) return null;
  const session=await database().session.findUnique({where:{hash:hash(token)},include:{user:true}});
  if(!session||session.expiresAt<=new Date()) return null;
  const {id,institutionId,role,name,studentId}=session.user;
  return {id,institutionId,role:role as Role,name,studentId,jobId:session.jobId};
}
export async function endSession(token:string|undefined) {
  if(token) await database().session.deleteMany({where:{hash:hash(token)}});
}
export async function mintMagicLink(userId:string,jobId:string) {
  const token=secret();
  await database().magicLink.create({data:{hash:hash(token),userId,jobId,expiresAt:new Date(Date.now()+15*60*1000)}});
  return token;
}
export async function redeemMagicLink(token:string) {
  const newToken=secret();
  const result=await database().$transaction(async tx=>{
    const now=new Date();
    const claimed=await tx.magicLink.updateMany({where:{hash:hash(token),consumedAt:null,expiresAt:{gt:now}},data:{consumedAt:now}});
    if(claimed.count!==1) return null;
    const link=await tx.magicLink.findUniqueOrThrow({where:{hash:hash(token)}});
    const user=await tx.user.findUnique({where:{id:link.userId}});
    if(!user||user.role!=="RECRUITER_MAGIC_LINK") throw new Error("Invalid recruiter seat");
    // Every recruiter read and mutation independently verifies the scoped job owner.
    await tx.session.create({data:{hash:hash(newToken),userId:link.userId,jobId:link.jobId,expiresAt:new Date(now.getTime()+28800000)}});
    return newToken;
  });
  return result;
}
