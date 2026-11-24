import type { Compensation } from "./contracts";

export type Market={students:{id:string;choices:string[]}[];roles:{id:string;capacity:number;preferences:string[]}[]};
export function deferredAcceptance(market:Market) {
  const roles=new Map(market.roles.map(role=>[role.id,{...role,orders:new Map(role.preferences.map((id,n)=>[id,n])),held:[] as string[]}]));
  const students=new Map(market.students.map(s=>[s.id,{...s,next:0}]));
  const queue=[...students.keys()].sort();
  const assignments=new Map<string,string>();
  let proposals=0;
  for(let i=0;i<queue.length;i++) {
    const id=queue[i], student=students.get(id)!;
    while(student.next<student.choices.length) {
      const role=roles.get(student.choices[student.next++]);
      if(!role||!role.orders.has(id)||role.capacity===0) continue;
      proposals++;
      role.held.push(id);
      role.held.sort((a,b)=>role.orders.get(a)!-role.orders.get(b)!);
      const rejected=role.held.length>role.capacity?role.held.pop():undefined;
      if(rejected===id) continue;
      if(rejected) {assignments.delete(rejected);queue.push(rejected);}
      assignments.set(id,role.id);
      break;
    }
  }
  const pairs=[...assignments].sort(([a],[b])=>a.localeCompare(b)).map(([studentId,jobId])=>({studentId,jobId}));
  const waitlists=Object.fromEntries(market.roles.map(role=>[role.id,role.preferences.filter(id=>assignments.get(id)!==role.id&&students.get(id)?.choices.includes(role.id))]));
  return {assignments:pairs,unmatched:[...students.keys()].filter(id=>!assignments.has(id)).sort(),
    blockingPairs:verifyStability(market,pairs),waitlists,proposals};
}

export function verifyStability(market:Market,assignments:{studentId:string;jobId:string}[]) {
  const assigned=new Map(assignments.map(x=>[x.studentId,x.jobId]));
  const held=Map.groupBy(assignments,x=>x.jobId);
  const priorities=new Map(market.roles.map(r=>[r.id,{capacity:r.capacity,rank:new Map(r.preferences.map((id,i)=>[id,i]))}]));
  const pairs:{student:string;job:string}[]=[];
  for(const student of market.students) for(const job of student.choices) {
    if(assigned.get(student.id)===job) break;
    const role=priorities.get(job),rank=role?.rank.get(student.id),seats=held.get(job)??[];
    if(!role||rank===undefined||!role.capacity) continue;
    if(seats.length<role.capacity||seats.some(x=>(role.rank.get(x.studentId)??Infinity)>rank)) pairs.push({student:student.id,job});
  }
  return pairs;
}

export function compensationHeads(c:Compensation) {
  const totalGuaranteed=c.fixedYearly+c.oneTime;
  const yearOneVested=c.yearOneVested??Math.round(c.esopGrant/4);
  return {fixedYearly:c.fixedYearly,oneTime:c.oneTime,totalGuaranteed,yearOneVested,
    yearOneMEP:totalGuaranteed+c.variableMax+yearOneVested+c.yearOneBenefits,
    vestingAssumed:c.yearOneVested===undefined,excludedBeyondYearOne:c.beyondYearOne,currency:c.currency,country:c.country};
}

export function summarizeCompensation(values:Compensation[]) {
  const groups=new Map<string,Compensation[]>();
  for(const row of values) for(const [dimension,category] of [
    ["Market",row.locationType],["Sector",row.sector],["Function",row.functionRole],["Location",row.city]
  ]) {
    const key=[row.currency,dimension,category].join(" / ");
    const group=groups.get(key)??[];
    group.push(row);groups.set(key,group);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,rows])=>{
    const heads=rows.map(compensationHeads);
    const summary=(key:"fixedYearly"|"oneTime"|"totalGuaranteed"|"yearOneMEP")=>{
      const points=heads.map(h=>h[key]).sort((a,b)=>a-b), n=points.length;
      const median=Math.round(n%2?points[(n-1)/2]:(points[n/2-1]+points[n/2])/2);
      return {min:points[0],median,max:points[n-1],mean:Math.round(points.reduce((a,b)=>a+b,0)/n)};
    };
    return {group,count:rows.length,fixedYearly:summary("fixedYearly"),oneTime:summary("oneTime"),totalGuaranteed:summary("totalGuaranteed"),yearOneMEP:summary("yearOneMEP")};
  });
}
