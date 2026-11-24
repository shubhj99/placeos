import {spawnSync} from "node:child_process";
import {mkdirSync} from "node:fs";

if(process.env.DATABASE_URL) {
  console.error("ClearPlace demo requires local SQLite. Remove DATABASE_URL for this command.");
  process.exit(1);
}
mkdirSync(".placeos",{recursive:true});
const npm=process.env.npm_execpath;
if(!npm) throw new Error("Run with npm run demo.");
const run=(name,args=[])=>{
  const result=spawnSync(process.execPath,[npm,"run",name,...args],{stdio:"inherit",env:{...process.env,CLEARPLACE_DEMO:"1",APP_ORIGIN:process.env.APP_ORIGIN??"http://127.0.0.1:3000"}});
  if(result.status!==0) process.exit(result.status??1);
};
run("db:local");
run("seed");
run("dev",["--","--hostname","127.0.0.1","--port","3000"]);
