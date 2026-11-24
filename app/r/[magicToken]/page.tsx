import { notFound } from "next/navigation";
import { MagicEntry } from "../../magic-entry";
export default async function MagicLink({params}:{params:Promise<{magicToken:string}>}) {
  const {magicToken}=await params;
  if(!/^[0-9a-f]{64}$/.test(magicToken))notFound();
  return <MagicEntry token={magicToken}/>;
}
