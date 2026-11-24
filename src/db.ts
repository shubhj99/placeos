import { PrismaClient as SQLiteClient, Prisma } from "@clearplace/sqlite";
import { PrismaClient as PostgresClient } from "@clearplace/postgres";
import { canonicalJSON,sha,signed,authentic } from "./crypto";
import type { Role } from "./contracts";

export type DB=Prisma.TransactionClient;
export const pg=Boolean(process.env.DATABASE_URL);
const cache=globalThis as typeof globalThis&{clearplaceDB?:SQLiteClient};
export function database() {
  return cache.clearplaceDB??=pg?new PostgresClient() as unknown as SQLiteClient:new SQLiteClient({datasourceUrl:process.env.CLEARPLACE_SQLITE_URL});
}
export interface Actor {id:string;institutionId:string;role:Role;name:string;studentId:string|null;jobId:string|null;dbActorId?:string}
export class Problem extends Error {
  constructor(public status:number,message:string,public objectId?:string){super(message);}
}
export function assert(value:unknown,status:number,message:string):asserts value {
  if(!value) throw new Problem(status,message);
}
export function allow(a:Actor,...roles:Role[]) {
  assert(roles.includes(a.role),403,"This role cannot perform the requested operation.");
}
export function scoped<T>(a:Actor,write:boolean,action:(tx:DB)=>Promise<T>) {
  return database().$transaction(async tx=>{
    if(pg) await tx.$queryRaw`SELECT set_config('app.actor_id',${a.dbActorId??a.id},true), set_config('app.job_scope',${a.jobId??""},true), set_config('app.institution_id',${a.institutionId},true)`;
    if(write) await tx.institution.update({where:{id:a.institutionId},data:{sequence:{increment:0}},select:{sequence:true}});
    return action(tx);
  },{maxWait:8000,timeout:18000});
}

export function ledgerContent(row:{institutionId:string;sequence:number;actorId:string;actorRole:string;severity:string;event:string;objectId:string;at:Date|string;payload:unknown;previousHash:string}) {
  return canonicalJSON({institutionId:row.institutionId,sequence:row.sequence,actorId:row.actorId,actorRole:row.actorRole,severity:row.severity,event:row.event,objectId:row.objectId,
    at:new Date(row.at).toISOString(),payload:row.payload,previousHash:row.previousHash});
}
export async function append(tx:DB,a:Actor,event:string,objectId:string,payload:Prisma.InputJsonValue,severity="NORMAL") {
  const head=await tx.institution.findUniqueOrThrow({where:{id:a.institutionId},select:{ledgerHead:true,sequence:true}});
  const row={institutionId:a.institutionId,sequence:head.sequence+1,actorId:a.id,actorRole:a.role,severity,event,objectId,at:new Date(),payload,previousHash:head.ledgerHead};
  const hash=sha(ledgerContent(row)),signature=signed(hash);
  await tx.ledger.create({data:{...row,hash,signature}});
  await tx.institution.update({where:{id:a.institutionId},data:{ledgerHead:hash,sequence:row.sequence}});
  return {hash,signature,sequence:row.sequence};
}
export function verifyLedger(rows:Parameters<typeof ledgerContent>[0][] & {hash:string;signature:string}[],expectedHead:string) {
  let head="",sequence=0;
  for(const row of rows) {
    if(row.previousHash!==head||row.sequence!==++sequence||sha(ledgerContent(row))!==row.hash||!authentic(row.hash,row.signature)) return {valid:false,sequence};
    head=row.hash;
  }
  return {valid:head===expectedHead,sequence};
}
