import { PortalHome } from "@/components/portal-home";
import { actor } from "@/lib/db";
import { redirect } from "next/navigation";

export default async function Page({ searchParams }: { searchParams: Promise<{ password?: string }> }) {
  const params = await searchParams;
  if (params.password !== "updated") {
    const [admin, staff] = await Promise.all([actor("admin"), actor("staff")]);
    if (admin?.role === "admin") redirect("/admin/dashboard");
    if (staff && ["staff", "psychologist"].includes(staff.role)) {
      if (staff.mustChangePassword) redirect("/staff/set-password");
      redirect(staff.role === "psychologist" ? "/staff/psychology/dashboard" : "/staff/dashboard");
    }
  }
  return <PortalHome passwordUpdated={params.password === "updated"} />;
}
