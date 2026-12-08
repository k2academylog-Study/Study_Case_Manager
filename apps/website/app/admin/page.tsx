import { redirect } from "next/navigation";
import { adminSession } from "@/lib/website-auth";
export default async function Page() { const admin = await adminSession(); redirect(admin ? "/admin/dashboard" : "/admin/login"); }
