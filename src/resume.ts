import { PDFDocument,StandardFonts,rgb } from "pdf-lib";
import type { Facts } from "./contracts";

const safe=(value:string)=>value.normalize("NFKD").replace(/[^\x20-\x7e]/g," ").trim();
export async function resumePDF(name:string,facts:{kind:string;facts:Facts}[]) {
  const pdf=await PDFDocument.create(),page=pdf.addPage([595,842]), regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const line=(text:string,y:number,size:number,heading=false)=>{
    const font=heading?bold:regular;
    const raw=safe(text);
    let value=raw;
    while(value.length&&font.widthOfTextAtSize(value,size)>490)value=value.slice(0,-1);
    page.drawText(value===raw?value:value.slice(0,-3)+"...",{x:52,y,size,font,color:rgb(.09,.15,.23)});
  };
  pdf.setTitle("Verified resume | "+safe(name));
  line(name,780,28,true);line("CLEARPLACE OS  /  VERIFIED FACTS",754,10,true);
  page.drawLine({start:{x:52,y:736},end:{x:543,y:736},thickness:1,color:rgb(.3,.47,.62)});
  let y=708;
  const selected=facts.slice(0,17);
  for(const row of selected) {
    const f=row.facts;
    const academic=f.ug!==undefined?"10th "+f.tenth+"% | 12th "+f.twelfth+"% | UG "+f.ug+"%":f.cgpa!==undefined?"MBA CGPA "+f.cgpa+"/10":"";
    const work=f.months!==undefined?f.months+" months | "+(f.domain??""):"";
    line(f.title,y,11,true);
    line([academic,work,f.summary,f.tags.join(", ")].filter(Boolean).join(" | "),y-14,9);
    y-=36;
  }
  line(selected.length+" of "+facts.length+" verified claims shown",52,9);
  return pdf.save();
}
