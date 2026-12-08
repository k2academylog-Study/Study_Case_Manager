"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, BookOpen, CalendarDays, Check, ClipboardList, MessageSquare, Sparkles, UserPlus } from "lucide-react";
import { percentageChange, programmeName, shortEnquiryId, statusLabels, type DashboardData, type EnquiryRow } from "@/lib/dashboard-data";
import "./admin-dashboard.css";

const integer = (value: number) => value.toLocaleString("en-IN");
const dateLabel = (date: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(new Date(date.length === 10 ? date + "T00:00:00+05:30" : date));
export function EnquiryStatusBadge({ status }: { status: EnquiryRow["status"] }) { return <span className={`ad-status ad-status-${status}`}>{statusLabels[status]}</span>; }
function Comparison({ current, previous }: { current: number; previous: number }) {
  const change = percentageChange(current, previous);
  if (change === null) return <span className="ad-stat-neutral">{current ? "No enquiries in previous period" : "No change from previous period"}</span>;
  if (change === 0) return <span className="ad-stat-neutral">No change from previous period</span>;
  const Icon = change > 0 ? ArrowUp : ArrowDown;
  return <span className={`ad-stat-change ${change < 0 ? "negative" : ""}`}><Icon size={13} strokeWidth={2.6} />{Math.abs(change)}%<small>vs previous period</small></span>;
}
function Distribution({ data }: { data: DashboardData }) {
  const circumference = 2 * Math.PI * 76;
  let offset = 0;
  return <section className="ad-panel ad-programme-panel"><div className="ad-panel-title"><h2>Enquiries by Programme</h2><span>Last {data.days} days</span></div><div className="ad-distribution"><div className="ad-donut"><svg viewBox="0 0 210 210" role="img" aria-label={`${data.total} enquiries by programme`}><circle cx="105" cy="105" r="76" fill="none" stroke="#edf2f9" strokeWidth="23" />{data.distribution.filter(row => row.count > 0).map(row => {
    const length = data.total ? row.count / data.total * circumference : 0;
    const start = offset; offset += length;
    return <circle key={row.slug} cx="105" cy="105" r="76" fill="none" stroke={row.color} strokeWidth="23" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-start} transform="rotate(-90 105 105)"><title>{row.name}: {row.count}</title></circle>;
  })}<text x="105" y="104" textAnchor="middle" className="ad-donut-total">{integer(data.total)}</text><text x="105" y="126" textAnchor="middle" className="ad-donut-label">Total enquiries</text></svg></div><ul className="ad-chart-legend">{data.distribution.map(row => <li key={row.slug}><span className="ad-legend-dot" style={{ background: row.color }} /><span>{row.name}</span><strong>{data.total ? Math.round(row.count / data.total * 100) : 0}%</strong><small>{integer(row.count)}</small></li>)}</ul></div>{!data.total && <p className="ad-chart-empty-note">Your programme breakdown will appear when enquiries arrive.</p>}</section>;
}
function EnquiryTrend({ data }: { data: DashboardData }) {
  const gradient = "trend-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selected, setSelected] = useState<number | null>(null);
  const max = Math.max(4, Math.ceil(Math.max(...data.trend.map(point => point.count), 0) / 4) * 4);
  const plot = { x: 39, y: 18, width: 580, height: 170 };
  const points = data.trend.map((point, i) => ({ x: plot.x + i / Math.max(1, data.trend.length - 1) * plot.width, y: plot.y + plot.height * (1 - point.count / max) }));
  const line = points.map((point, i) => `${i ? "L" : "M"}${point.x},${point.y}`).join(" ");
  const area = `${line} L${plot.x + plot.width},${plot.y + plot.height} L${plot.x},${plot.y + plot.height} Z`;
  const indexes = [...new Set([0, ...Array.from({ length: 5 }, (_, i) => Math.round((i + 1) / 5 * (points.length - 1)))])];
  const highlight = selected === null ? null : points[selected];
  return <section className="ad-panel ad-trend-panel"><div className="ad-panel-title"><h2>Enquiry Trend</h2><span>{selected === null ? `Daily enquiries · ${data.days} days` : `${dateLabel(data.trend[selected].date)} · ${data.trend[selected].count} enquiries`}</span></div><div className="ad-trend-chart"><svg viewBox="0 0 640 224" role="img" aria-label={`Daily enquiry counts over the last ${data.days} days`} onPointerLeave={() => setSelected(null)}><defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#3271f0" stopOpacity=".25" /><stop offset="100%" stopColor="#3271f0" stopOpacity=".015" /></linearGradient></defs>{[0, 1, 2, 3, 4].map(tick => {
    const y = plot.y + tick / 4 * plot.height;
    return <g key={tick}><line x1={plot.x} x2={plot.x + plot.width} y1={y} y2={y} stroke="#edf1f7" /><text x={plot.x - 10} y={y + 4} textAnchor="end">{integer(max - tick / 4 * max)}</text></g>;
  })}<path d={area} fill={`url(#${gradient})`} /><path className="ad-trend-line" d={line} fill="none" stroke="#1555e6" strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round" />{highlight && <g><line x1={highlight.x} x2={highlight.x} y1={plot.y} y2={plot.y + plot.height} stroke="#9fbbea" strokeDasharray="3 4" /><circle cx={highlight.x} cy={highlight.y} r="4.5" fill="#1555e6" stroke="white" strokeWidth="2" /></g>}{indexes.map(index => <text key={index} x={points[index].x} y="212" textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>{dateLabel(data.trend[index].date)}</text>)}{points.map((point, i) => <rect key={i} x={point.x - plot.width / points.length / 2} y={plot.y} width={plot.width / points.length} height={plot.height} fill="transparent" onPointerEnter={() => setSelected(i)}><title>{dateLabel(data.trend[i].date)}: {data.trend[i].count} enquiries</title></rect>)}</svg></div><details className="ad-chart-values"><summary>View daily counts</summary><div className="ad-trend-counts">{data.trend.map(point => <div key={point.date}><span>{dateLabel(point.date)}</span><strong>{point.count}</strong></div>)}</div></details></section>;
}
export function AdminDashboard({ data }: { data: DashboardData }) {
  const router = useRouter();
  const cards = [
    { title: "Total Enquiries", value: data.total, previous: data.previousTotal, Icon: ClipboardList, color: "blue", href: `/admin/enquiries?days=${data.days}` },
    { title: "New Enquiries", value: data.newEnquiries, previous: data.previousNew, Icon: UserPlus, color: "red", href: `/admin/enquiries?days=${data.days}&status=new` },
    { title: "Admissions", value: data.admissions, previous: data.previousAdmissions, Icon: Check, color: "green", href: `/admin/enquiries?days=${data.days}&status=admission_confirmed` },
    { title: "Programmes", value: data.programmeCount, previous: null, Icon: BookOpen, color: "rose", href: "/admin/editor?page=%2Fprogrammes" },
  ];
  return <div className="ad-dashboard"><header className="ad-page-header"><div><h1>Dashboard</h1><p><strong>Welcome back, Admin!</strong> <span className="ad-welcome-spark"><Sparkles size={15} /></span></p></div><label className="ad-period"><CalendarDays size={15} /><select aria-label="Dashboard date range" value={data.days} onChange={event => router.push(`/admin/dashboard?days=${event.target.value}`)}><option value="7">Last 7 Days</option><option value="30">Last 30 Days</option><option value="90">Last 90 Days</option></select></label></header>
    <div className="ad-stat-grid">{cards.map(({ title, value, previous, Icon, color, href }) => <Link href={href} className="ad-stat-card" key={title}><span className={`ad-stat-icon ad-stat-icon-${color}`}><Icon size={23} strokeWidth={1.9} /></span><div><h2>{title}</h2><strong>{integer(value)}</strong>{previous === null ? <span className="ad-stat-neutral">Published programme pages</span> : <Comparison current={value} previous={previous} />}</div></Link>)}</div>
    <div className="ad-charts-grid"><Distribution data={data} /><EnquiryTrend key={data.days} data={data} /></div>
    <section className="ad-panel ad-recent-panel"><div className="ad-panel-title"><h2>Recent Enquiries</h2><Link href={`/admin/enquiries?days=${data.days}`}>View All<ArrowRight size={14} /></Link></div>{data.recent.length ? <div className="ad-table-scroll"><table className="ad-table"><thead><tr><th scope="col">Enquiry</th><th scope="col">Student / Parent</th><th scope="col">Programme</th><th scope="col">Date</th><th scope="col">Status</th></tr></thead><tbody>{data.recent.map(row => <tr key={row.id}><td className="ad-enquiry-reference">{shortEnquiryId(row.id)}</td><td><strong>{row.student_name || row.parent_name}</strong>{!row.student_name && <small className="ad-parent-note">Parent / guardian</small>}<small className="ad-mobile-date">{dateLabel(row.created_at)}</small></td><td>{programmeName(row.programme)}</td><td>{dateLabel(row.created_at)}</td><td><EnquiryStatusBadge status={row.status} /></td></tr>)}</tbody></table></div> : <div className="ad-empty"><MessageSquare size={29} strokeWidth={1.4} /><h3>No enquiries in this period</h3><p>New website enquiries will appear here as they arrive.</p></div>}</section>
    <p className="ad-dashboard-footnote">Enquiry figures follow the selected period in India Standard Time. Admissions are confirmed enquiries received in that period.</p>
  </div>;
}
