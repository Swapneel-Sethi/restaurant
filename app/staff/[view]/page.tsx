import StaffConsole from "@/components/StaffConsole";
export default async function StaffView({params}:{params:Promise<{view:string}>}){return <StaffConsole view={(await params).view}/>}
