export const SLOT_MS=30*60*1000;
export interface Window {jobId:string;panel:string;room:string;start:number;end:number}
export interface Slot {jobId:string;studentId:string;id:string;panel:string;room:string;start:number;end:number}
export interface Interview {id:string;jobId:string;studentId:string;priority:number}
export const overlap=(a:Pick<Slot,"start"|"end">,b:Pick<Slot,"start"|"end">)=>a.start<b.end&&b.start<a.end;
export const collision=(slot:Slot,others:Slot[])=>others.some(x=>x.id!==slot.id&&overlap(x,slot)&&(x.room===slot.room||x.panel===slot.panel||x.studentId===slot.studentId));
export function insideWindow(slot:Slot,windows:Window[]) {
  return slot.end-slot.start===SLOT_MS&&windows.some(w=>w.jobId===slot.jobId&&w.panel===slot.panel&&w.room===slot.room&&
    w.start<=slot.start&&w.end>=slot.end&&(slot.start-w.start)%SLOT_MS===0);
}
export function optimizeSlots(interviews:Interview[],windows:Window[],occupied:Slot[]=[]) {
  const options=Map.groupBy(windows.flatMap(w=>{
    const slots=[];
    for(let start=w.start;start+SLOT_MS<=w.end;start+=SLOT_MS) slots.push({...w,start,end:start+SLOT_MS});
    return slots;
  }),w=>w.jobId);
  const active=[...occupied], assigned:Slot[]=[], unassigned:string[]=[];
  const queue=[...interviews].filter(x=>!active.some(s=>s.id===x.id)).sort((a,b)=>
    (options.get(a.jobId)?.length??0)-(options.get(b.jobId)?.length??0)||a.priority-b.priority||a.id.localeCompare(b.id));
  for(const interview of queue) {
    const person=active.filter(s=>s.studentId===interview.studentId);
    const gap=(s:Window)=>person.length?Math.min(...person.map(x=>Math.min(Math.abs(s.start-x.end),Math.abs(s.end-x.start)))):0;
    const slot=(options.get(interview.jobId)??[]).map(x=>({...x,...interview})).filter(s=>!collision(s,active))
      .sort((a,b)=>gap(a)-gap(b)||a.start-b.start||a.room.localeCompare(b.room)||a.panel.localeCompare(b.panel))[0];
    if(!slot) {unassigned.push(interview.id);continue;}
    active.push(slot);assigned.push(slot);
  }
  return {assigned,unassigned};
}
