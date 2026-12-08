import { programmes } from "./programmes";

export const enquiryStatuses = ["new", "contacted", "follow_up_required", "interested", "admission_confirmed", "closed"] as const;
export type EnquiryStatus = typeof enquiryStatuses[number];
export const statusLabels: Record<EnquiryStatus, string> = { new: "New", contacted: "Contacted", follow_up_required: "Follow-up", interested: "Interested", admission_confirmed: "Admission confirmed", closed: "Closed" };
export type DashboardRange = 7 | 30 | 90;
export function dashboardRange(value?: string): DashboardRange { return value === "7" ? 7 : value === "90" ? 90 : 30; }
export function indiaDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return `${parts.find(p => p.type === "year")!.value}-${parts.find(p => p.type === "month")!.value}-${parts.find(p => p.type === "day")!.value}`;
}
export function dashboardWindow(days: DashboardRange, now = new Date()) {
  const today = new Date(`${indiaDate(now)}T00:00:00+05:30`);
  const day = 86400000;
  const start = new Date(today.getTime() - (days - 1) * day);
  const end = new Date(today.getTime() + day);
  const previousStart = new Date(start.getTime() - days * day);
  const dates = Array.from({ length: days }, (_, i) => indiaDate(new Date(start.getTime() + i * day)));
  return { start, end, previousStart, dates };
}
export function percentageChange(current: number, previous: number) { return previous > 0 ? Math.round((current - previous) / previous * 100) : null; }
export function programmeName(slug: string) { return programmes.find(p => p.slug === slug)?.name ?? (slug === "general" ? "General enquiry" : "Other programmes"); }
export type EnquiryRow = { id: string; parent_name: string; student_name: string | null; programme: string; status: EnquiryStatus; created_at: string };
export type EnquiryDetail = EnquiryRow & { phone: string; email: string; current_class: string; preferred_contact: string; message: string };
export type DashboardData = {
  days: DashboardRange;
  total: number; previousTotal: number;
  newEnquiries: number; previousNew: number;
  admissions: number; previousAdmissions: number;
  programmeCount: number;
  distribution: { slug: string; name: string; count: number; color: string }[];
  trend: { date: string; count: number }[];
  recent: EnquiryRow[];
};
const colors = ["#1659ed", "#f97335", "#9143bd", "#d06ab1", "#f3b51b", "#12a283", "#7891b2"];
export function enquiryDistribution(rows: { programme: string; count: number }[]) {
  return [...programmes.map(p => p.slug), "general"].map((slug, i) => ({ slug, name: programmeName(slug), count: rows.filter(row => row.programme === slug || (slug === "general" && !programmes.some(p => p.slug === row.programme))).reduce((sum, row) => sum + Number(row.count), 0), color: colors[i] }));
}
export function enquiryTrend(dates: string[], rows: { date: string; count: number }[]) {
  const counts = new Map(rows.map(row => [row.date, Number(row.count)]));
  return dates.map(date => ({ date, count: counts.get(date) ?? 0 }));
}
export function shortEnquiryId(id: string) { return `EQ-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`; }
