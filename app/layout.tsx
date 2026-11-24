import type { Metadata } from "next";
import "./globals.css";

export const metadata:Metadata={title:"ClearPlace OS",description:"Institutional placement clearinghouse and governance."};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
