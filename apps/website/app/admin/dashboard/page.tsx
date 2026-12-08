import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/website-auth";
import { dashboardRange } from "@/lib/dashboard-data";
import { websiteDashboard } from "@/lib/dashboard-store";
import { AdminDashboard } from "@/components/admin-dashboard";
import { AdminShell } from "@/components/admin-shell";

export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string; days?: string }> }) {
  const query = await searchParams;
  const admin = await requireAdmin();
  if (query.page !== undefined) redirect(`/admin/editor?page=${encodeURIComponent(query.page)}`);
  const data = await websiteDashboard(dashboardRange(query.days));
  return <AdminShell section="dashboard" username={admin.username}><AdminDashboard data={data} /></AdminShell>;
}
