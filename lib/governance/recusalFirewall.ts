import { Problem, type Actor, type DB } from "../../src/db";

export async function requireUnrecused(tx:DB,a:Actor,jobId:string) {
  const result=await tx.$queryRaw<{jobId:string}[]>`SELECT "jobId" FROM "OpsPipelineAccess" WHERE "opsId"=${a.id} AND "jobId"=${jobId}`;
  if(!result.length) throw new Problem(403,"RECUSAL_FIREWALL_TRIGGERED",jobId);
}
