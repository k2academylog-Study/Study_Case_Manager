import "server-only";
import { database } from "./db";
import { programmes } from "./programmes";
import { dashboardWindow, enquiryDistribution, enquiryTrend, type DashboardData, type DashboardRange, type EnquiryRow, type EnquiryDetail } from "./dashboard-data";

export async function websiteDashboard(days: DashboardRange): Promise<DashboardData> {
  const window = dashboardWindow(days);
  const [summary, distribution, trend, recent] = await Promise.all([
    database().query(`SELECT
      count(*) FILTER (WHERE created_at >= $1)::int AS total,
      count(*) FILTER (WHERE created_at < $1)::int AS previous_total,
      count(*) FILTER (WHERE created_at >= $1 AND status='new')::int AS new_enquiries,
      count(*) FILTER (WHERE created_at < $1 AND status='new')::int AS previous_new,
      count(*) FILTER (WHERE created_at >= $1 AND status='admission_confirmed')::int AS admissions,
      count(*) FILTER (WHERE created_at < $1 AND status='admission_confirmed')::int AS previous_admissions
      FROM k2_website.enquiries WHERE created_at >= $2 AND created_at < $3`, [window.start, window.previousStart, window.end]),
    database().query("SELECT programme,count(*)::int AS count FROM k2_website.enquiries WHERE created_at >= $1 AND created_at < $2 GROUP BY programme", [window.start, window.end]),
    database().query("SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS date,count(*)::int AS count FROM k2_website.enquiries WHERE created_at >= $1 AND created_at < $2 GROUP BY date ORDER BY date", [window.start, window.end]),
    database().query<EnquiryRow>("SELECT id,parent_name,student_name,programme,status,created_at FROM k2_website.enquiries WHERE created_at >= $1 AND created_at < $2 ORDER BY created_at DESC,id DESC LIMIT 6", [window.start, window.end]),
  ]);
  const s = summary.rows[0];
  return { days, total: s.total, previousTotal: s.previous_total, newEnquiries: s.new_enquiries, previousNew: s.previous_new, admissions: s.admissions, previousAdmissions: s.previous_admissions, programmeCount: programmes.length, distribution: enquiryDistribution(distribution.rows), trend: enquiryTrend(window.dates, trend.rows), recent: recent.rows.map(row => ({ ...row, created_at: new Date(row.created_at).toISOString() })) };
}

export async function websiteEnquiries({ days, status, search, page }: { days: DashboardRange; status: string; search: string; page: number }) {
  const window = dashboardWindow(days);
  const escaped = search.replace(/[\\%_]/g, "\\$&");
  const args = [window.start, window.end, status, escaped ? `%${escaped}%` : ""];
  const where = "created_at >= $1 AND created_at < $2 AND ($3='' OR status=$3) AND ($4='' OR parent_name ILIKE $4 OR student_name ILIKE $4)";
  const count = await database().query(`SELECT count(*)::int AS count FROM k2_website.enquiries WHERE ${where}`, args);
  const total = count.rows[0].count;
  const lastPage = Math.max(1, Math.ceil(total / 25));
  const current = Math.min(page, lastPage);
  const result = await database().query<EnquiryDetail>(`SELECT id,parent_name,student_name,programme,status,created_at,phone,email,current_class,preferred_contact,message FROM k2_website.enquiries WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET $5`, [...args, (current - 1) * 25]);
  return { total, page: current, lastPage, rows: result.rows.map(row => ({ ...row, created_at: new Date(row.created_at).toISOString() })) };
}
