import type {Metadata} from "next";import "./globals.css";
export const metadata:Metadata={title:"RequestFlow — Request management",description:"A thoughtful, clear workspace for every request."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
