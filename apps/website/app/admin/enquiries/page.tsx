import Link from "next/link";
import { Search } from "lucide-react";
import { requireAdmin } from "@/lib/website-auth";
import { dashboardRange, enquiryStatuses, statusLabels } from "@/lib/dashboard-data";
import { websiteEnquiries } from "@/lib/dashboard-store";
import { AdminShell } from "@/components/admin-shell";
import { AdminEnquiries } from "@/components/admin-enquiries";

export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string; status?: string; q?: string; page?: string }> }) {
  const admin = await requireAdmin();
  const query = await searchParams;
  const days = dashboardRange(query.days);
  const status = enquiryStatuses.some(status => status === query.status) ? query.status! : "";
  const search = typeof query.q === "string" ? query.q.trim().slice(0,100) : "";
  const page = typeof query.page === "string" && /^\d{1,6}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const result = await websiteEnquiries({ days, status, search, page });
  const pageLink = (page: number) => `/admin/enquiries?${new URLSearchParams({ days: String(days), status, q: search, page: String(page) })}`;
  return <AdminShell section="enquiries" username={admin.username}><div><header className="ad-page-header"><div><h1>Enquiries</h1><p>Website conversations, all in one place.</p></div><span className="ad-record-count">{result.total.toLocaleString("en-IN")} enquiries</span></header><form className="ad-filter-bar" method="get"><label className="ad-search-filter"><Search size={16} /><input aria-label="Search enquiries" name="q" type="search" defaultValue={search} placeholder="Search student or parent…" maxLength={100} /></label><label><span className="ad-sr-only">Enquiry date range</span><select name="days" defaultValue={days}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></label><label><span className="ad-sr-only">Enquiry status</span><select name="status" defaultValue={status}><option value="">All statuses</option>{enquiryStatuses.map(status => <option value={status} key={status}>{statusLabels[status]}</option>)}</select></label><button className="wa-button" type="submit">Apply filters</button></form><section className="ad-panel"><AdminEnquiries rows={result.rows} /></section><div className="ad-pagination"><span>Page {result.page} of {result.lastPage}</span><div>{result.page > 1 && <Link className="wa-button wa-ghost" href={pageLink(result.page - 1)}>Previous</Link>}{result.page < result.lastPage && <Link className="wa-button wa-ghost" href={pageLink(result.page + 1)}>Next</Link>}</div></div></div></AdminShell>;
}
