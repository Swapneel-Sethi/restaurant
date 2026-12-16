import "./globals.css";import type {Metadata} from "next";
export const metadata:Metadata={title:"DineFlow | Restaurant Commerce",description:"QR ordering, kitchen operations, billing and analytics."};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}