import {mkdirSync,readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";

if(process.env.DATABASE_URL) throw new Error("Local schema setup requires DATABASE_URL to be unset.");
mkdirSync(".placeos",{recursive:true});
const db=new DatabaseSync(".placeos/local.db");
try{
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;");
  const {user_version}=db.prepare("PRAGMA user_version").get();
  if(user_version===0){
    db.exec(readFileSync("db/sqlite-baseline.sql","utf8"));
    db.exec("PRAGMA user_version=1;");
  }else if(user_version!==1) throw new Error("Unsupported demo schema version.");
  db.exec(readFileSync("db/sqlite-guards.sql","utf8"));
  db.exec("COMMIT;");
  console.log("Local SQLite schema and governance guards ready.");
}catch(error){
  db.exec("ROLLBACK;");
  throw error;
}finally{db.close();}
