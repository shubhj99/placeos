import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

test("SQLite schema denies recusal and PPO operations at the database boundary",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec(readFileSync("db/sqlite-baseline.sql","utf8"));
    db.exec(readFileSync("db/sqlite-guards.sql","utf8"));
    db.exec(`
      INSERT INTO "Institution" (id,name,day0,day3) VALUES('tenant','Campus',1000,2000);
      INSERT INTO "User" (id,"institutionId",role,name,"studentId") VALUES('clean','tenant','PLACECOM_OPS','Ops',NULL),('coi','tenant','PLACECOM_OPS','Conflicted','alice');
      INSERT INTO "Student" (id,"institutionId",name,background,"ppoAccepted") VALUES('alice','tenant','Alice','Commerce',0),('bob','tenant','Bob','Engineer',1),('carol','tenant','Carol','Commerce',0);
      INSERT INTO "Cluster" (id,"institutionId",label,"closesAt") VALUES('cluster','tenant','Day 0',2000);
      INSERT INTO "Job" (id,"institutionId","recruiterId","clusterId",title,company,description,benchmarks,cutoffs,capacity) VALUES('job','tenant','recruiter','cluster','Analyst','Example','Role','[]','{}',2);
      INSERT INTO "Application" (id,"studentId","jobId",state) VALUES('app-alice','alice','job','SHORTLISTED'),('app-carol','carol','job','SHORTLISTED');
      INSERT INTO "Shortlist" ("jobId",version,entries,diff,"eventHash",signature) VALUES('job',1,'[]','{}','hash','sig');
      INSERT INTO "Ledger" ("institutionId",sequence,"actorId",event,"actorRole","objectId",at,payload,"previousHash",hash,signature)
      VALUES('tenant',1,'clean','SCHEDULE','PLACECOM_OPS','app-alice',200,'{}','','hash','sig');
    `);
    assert.equal(db.prepare('SELECT count(*) AS n FROM "OpsPipelineAccess" WHERE "opsId"=?').get("coi")?.n,0);
    assert.throws(()=>db.exec(`INSERT INTO "Application" (id,"studentId","jobId",state) VALUES('app-bob','bob','job','APPLIED')`),/APPLICATION_GOVERNANCE_LOCK/);
    assert.throws(()=>db.exec(`INSERT INTO "InterviewSlot" VALUES('app-carol','coi','Panel','Room',200,230)`),/RECUSAL_FIREWALL_TRIGGERED/);
    db.exec(`INSERT INTO "InterviewSlot" VALUES('app-alice','clean','Panel','Room',200,230)`);
    assert.throws(()=>db.exec(`INSERT INTO "InterviewSlot" VALUES('app-carol','clean','Panel','Room 2',210,240)`),/SLOT_CONFLICT/);
    db.exec(`UPDATE "Application" SET state='WITHDRAWN' WHERE id='app-alice'`);
    db.exec(`INSERT INTO "InterviewSlot" VALUES('app-carol','clean','Panel','Room 2',210,240)`);
    assert.throws(()=>db.exec('UPDATE "Ledger" SET payload=\'{}\''),/LEDGER_APPEND_ONLY/);
    assert.throws(()=>db.exec('DELETE FROM "Shortlist"'),/SHORTLIST_APPEND_ONLY/);
    assert.throws(()=>db.exec('INSERT OR REPLACE INTO "Shortlist" SELECT * FROM "Shortlist"'),/SHORTLIST_APPEND_ONLY/);
    assert.throws(()=>db.exec('INSERT OR REPLACE INTO "Ledger" SELECT * FROM "Ledger"'),/LEDGER_APPEND_ONLY/);
  } finally {db.close();}
});
