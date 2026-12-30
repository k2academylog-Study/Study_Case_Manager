"use client";
import { useMemo, useState } from "react";
import { scmFetch, scmJson } from "@/lib/scm-browser";
import { scmPath } from "@/lib/scm-path";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, BookOpen, Calendar, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Download, FileCheck2, FileText, Printer, SlidersHorizontal, Trash2, UsersRound } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { list, modules, rowName, type Data, type Item } from "@/lib/catalog";
import { makeReport, reportTypes, type PieSlice, type ReportFilters } from "@/lib/report";
import { dateKey, relativeDate, type Filters } from "@/lib/metrics";
import { StaffPracticeCoverage } from "./staff-practice-coverage";
import { FilterBar } from "./dashboard";
import { Modal, RecordTable, recordValue, StaffInvite, type RunCommand } from "./records";
import { StudentGuidanceReportTab, StudentStressLevelSection } from "./psychologist-guidance";
import { useSharedGuidance } from "./use-shared-guidance";
import { Empty, Initials, Notice, PageHeading } from "./ui";
import { RecordFile } from "./record-file";

export type ReportPeriod = "day" | "week" | "month" | "all" | "custom";

function monthRange(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return { from: undefined, to: undefined };
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, "0")}` };
}

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

function renderStatusPill(header: string, value: string) {
  const h = header.toLowerCase();
  if (!["status", "result", "attentive", "active", "gap / variance"].includes(h)) return value;
  const v = value.trim().toLowerCase();
  let bg = "#f1f5f9";
  let color = "#475569";
  let border = "#cbd5e1";

  if (v === "present" || v === "pass" || v === "submitted" || v === "evaluated" || v === "yes" || v === "completed" || v === "employed" || v === "on target" || v.includes("ahead")) {
    bg = "#ecfdf5";
    color = "#047857";
    border = "#a7f3d0";
  } else if (v.startsWith("late") || v.includes("pending") || v === "revision required" || v === "rescheduled" || v === "on leave") {
    bg = "#fffbeb";
    color = "#b45309";
    border = "#fde68a";
  } else if (v.startsWith("absent") || v === "below pass mark" || v.includes("not submitted") || v === "no" || v === "delayed" || v === "cancelled" || v.includes("behind") || v === "departed") {
    bg = "#fef2f2";
    color = "#dc2626";
    border = "#fecaca";
  } else if (v.startsWith("excused") || v === "under review" || v === "in progress") {
    bg = "#eff6ff";
    color = "#1d4ed8";
    border = "#bfdbfe";
  } else {
    return value;
  }

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 9px",
        borderRadius: 999,
        fontSize: ".74rem",
        fontWeight: 700,
        background: bg,
        color,
        border: `1px solid ${border}`,
        whiteSpace: "nowrap",
        textTransform: "capitalize",
      }}
    >
      {value}
    </span>
  );
}

function DonutCard({
  title,
  subtitle,
  slices,
  centerValue,
  centerLabel,
  emptyText,
}: {
  title: string;
  subtitle: string;
  slices: PieSlice[];
  centerValue: string;
  centerLabel: string;
  emptyText: string;
}) {
  const total = slices.reduce((sum, item) => sum + item.value, 0);
  return (
    <div
      className="panel interactive-card"
      style={{
        padding: 16,
        borderRadius: 13,
        border: "1px solid #e2e8f5",
        background: "#ffffff",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: ".96rem", fontWeight: 700, color: "#0f172a" }}>{title}</h3>
        <p style={{ margin: "3px 0 0", fontSize: ".78rem", color: "#64748b" }}>{subtitle}</p>
      </div>

      {total > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <div style={{ position: "relative", width: 170, height: 170, flex: "0 0 auto" }}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={74}
                  paddingAngle={3}
                  strokeWidth={0}
                >
                  {slices.map(slice => (
                    <Cell key={slice.name} fill={slice.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value, name) => [`${value} (${Math.round((Number(value) * 100) / total)}%)`, String(name)]} />
              </PieChart>
            </ResponsiveContainer>
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                pointerEvents: "none",
              }}
            >
              <strong style={{ fontSize: "1.2rem", fontWeight: 800, color: "#0f172a", lineHeight: 1.1 }}>{centerValue}</strong>
              <span style={{ fontSize: ".7rem", color: "#64748b", fontWeight: 600 }}>{centerLabel}</span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "1 1 140px", minWidth: 140 }}>
            {slices.map(slice => {
              const share = Math.round((slice.value * 100) / total);
              return (
                <div key={slice.name} className="donut-slice-row">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: ".8rem", fontWeight: 600, color: "#334155" }}>
                    <i style={{ width: 9, height: 9, borderRadius: "50%", background: slice.color, display: "inline-block", flexShrink: 0 }} />
                    {slice.name}
                  </span>
                  <strong style={{ fontSize: ".82rem", color: "#0f172a", whiteSpace: "nowrap" }}>
                    {slice.value} <small style={{ fontWeight: 600, color: "#64748b" }}>({share}%)</small>
                  </strong>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ padding: "26px 12px", textAlign: "center", color: "#64748b", fontSize: ".84rem", background: "#f8fafc", borderRadius: 10 }}>
          {emptyText}
        </div>
      )}
    </div>
  );
}

export function ReportPage({
  data,
  base,
  demo,
  type = "attendance",
  personId,
  embedded = false,
  embeddedAnalytics = false,
  defaultPeriod,
  viewerRole,
}: {
  data: Data;
  base: string;
  demo: boolean;
  type?: string;
  personId?: string;
  embedded?: boolean;
  embeddedAnalytics?: boolean;
  defaultPeriod?: Exclude<ReportPeriod, "custom">;
  viewerRole?: "admin" | "staff";
}) {
  const today = dateKey(new Date(), String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata"));
  const initialMode: Exclude<ReportPeriod, "custom"> = defaultPeriod ?? (type === "student" || type === "staff" ? "month" : "all");

  const [kind, setKind] = useState(type);
  const [selectedPerson, setSelectedPerson] = useState(personId ?? "");
  const person = personId ?? selectedPerson;
  const setPerson = setSelectedPerson;
  const [studentViewTab, setStudentViewTab] = useState<"academic" | "guidance">("academic");
  const [periodMode, setPeriodMode] = useState<ReportPeriod>(initialMode);
  const [selectedDay, setSelectedDay] = useState(today);
  const [weekEnd, setWeekEnd] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [filters, setFilters] = useState<Filters>(() => {
    if (initialMode === "day") return { from: today, to: today };
    if (initialMode === "week") return { from: relativeDate(today, -6), to: today };
    if (initialMode === "month") return monthRange(today.slice(0, 7));
    return {};
  });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const portal = viewerRole ?? (base.endsWith("/admin") ? "admin" : "staff");
  const sharedGuidance = useSharedGuidance(portal, !demo && kind === "student" && Boolean(person), person);
  const guidanceData = demo ? data : sharedGuidance.data && { ...data, ...sharedGuidance.data };
  const guidanceLoading = <p role="status">Loading shared guidance and stress information…</p>;

  const applyPeriod = (mode: Exclude<ReportPeriod, "custom">, anchor?: string) => {
    setPeriodMode(mode);
    if (mode === "day") {
      const d = anchor ?? selectedDay;
      setSelectedDay(d);
      setFilters(prev => ({ ...prev, from: d, to: d }));
    } else if (mode === "week") {
      const end = anchor ?? weekEnd;
      setWeekEnd(end);
      setFilters(prev => ({ ...prev, from: relativeDate(end, -6), to: end }));
    } else if (mode === "month") {
      const ym = anchor ?? selectedMonth;
      setSelectedMonth(ym);
      const range = monthRange(ym);
      setFilters(prev => ({ ...prev, from: range.from, to: range.to }));
    } else {
      setFilters(prev => ({ ...prev, from: undefined, to: undefined }));
    }
  };

  const handleFilterChange = (next: Filters) => {
    if (next.from !== filters.from || next.to !== filters.to) {
      setPeriodMode(!next.from && !next.to ? "all" : "custom");
    }
    setFilters(next);
  };

  const people = kind === "student" ? "students" : kind === "staff" ? "staff" : null;
  const parameters: ReportFilters = { ...filters, type: kind, personId: person || undefined };
  const report = useMemo(() => makeReport(data, parameters), [data, kind, person, filters]);
  const available = !people || Boolean(person);
  const metricMap = useMemo(() => new Map(report.metrics), [report.metrics]);
  const isStudentView = kind === "student" && Boolean(person);
  const isStaffView = kind === "staff" && Boolean(person);
  const staffAnalytics = embeddedAnalytics && isStaffView;
  const [showReportFilters, setShowReportFilters] = useState(false);
  const selectedStudentObj = useMemo(
    () => (isStudentView ? list(data, "students").find(s => s.id === person) : undefined),
    [data, isStudentView, person]
  );
  const selectedStaffObj = useMemo(
    () => (isStaffView ? list(data, "staff").find(s => s.id === person) : undefined),
    [data, isStaffView, person]
  );

  async function download() {
    setNotice("");
    setBusy(true);
    try {
      if (demo) {
        const [{ pdf }, { AcademicPdf }] = await Promise.all([import("@react-pdf/renderer"), import("@/lib/pdf")]);
        const url = URL.createObjectURL(await pdf(<AcademicPdf report={report} demo />).toBlob());
        const link = document.createElement("a");
        link.href = url;
        link.download = "demo-academic-report.pdf";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } else {
        const res = await scmFetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parameters) });
        const result = await scmJson<{ error?: string; url?: string }>(res, "Report generation failed.");
        if (!res.ok) throw new Error(result.error);
        const link = document.createElement("a");
        link.href = scmPath(String(result.url ?? ""));
        link.download = "academic-report.pdf";
        link.click();
      }
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={staffAnalytics ? "panel-stack sa-report" : "panel-stack"}>
      {!embedded && !embeddedAnalytics && (
        <PageHeading title={personId ? report.title : "Report centre"} detail="Preview academic records and generate a confidential PDF for review.">
          {personId && <Link className="button button-secondary" href={base + "/reports"}>All reports</Link>}
          <button className="button button-secondary" disabled={!available} onClick={() => window.print()}><Printer size={16} /> Print</button>
          <button className="button button-primary" disabled={busy || !available} onClick={download}><Download size={16} />{busy ? "Generating…" : "Download PDF"}</button>
        </PageHeading>
      )}

      {(!embeddedAnalytics || !embedded) && (
        <div
          className="panel no-print sa-toolbar"
          style={staffAnalytics ? undefined : {
            padding: "14px 16px",
            borderRadius: 13,
            border: "1px solid #dbe4f3",
            background: "linear-gradient(180deg, #fafcff 0%, #ffffff 100%)",
            display: "grid",
            gap: 12,
          }}
        >
          <div className="sa-toolbar-inner"
            style={staffAnalytics ? undefined : {
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "flex-start",
              gap: 12,
              paddingBottom: 12,
              borderBottom: "1px solid #eef2f8",
            }}
          >
              {!embeddedAnalytics && !personId && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>
                    <span>Report:</span>
                    <select
                      aria-label="Report type"
                      value={kind}
                      onChange={e => { setKind(e.target.value); setPerson(""); }}
                      style={{
                        height: 36,
                        padding: "0 12px",
                        borderRadius: 8,
                        border: "1.5px solid var(--cobalt-line)",
                        background: "var(--cobalt-soft)",
                        color: "var(--cobalt-dark)",
                        fontWeight: 700,
                        fontSize: ".86rem",
                      }}
                    >
                      {Object.entries(reportTypes).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                    </select>
                  </label>
                  {people && (
                    <select
                      aria-label="Report subject"
                      value={person}
                      onChange={e => setPerson(e.target.value)}
                      style={{ height: 36, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: ".86rem" }}
                    >
                      <option value="">Select {kind === "staff" ? "staff member" : "student"}</option>
                      {list(data, people).map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}
                    </select>
                  )}
                </div>
              )}

              {/* Day / Week / Month / All Period Controls */}
              <div className="sa-period" style={staffAnalytics ? undefined : { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-start", gap: 10 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569", marginRight: 2, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Calendar size={14} style={{ color: "var(--cobalt)" }} /> Period:
                  </span>
                  <div className="sa-modes" role="group" aria-label="Report period" style={{ display: "inline-flex", background: "#f1f5f9", padding: 3, borderRadius: 8, border: "1px solid #e2e8f0", gap: 2 }}>
                    {(["day", "week", "month", "all"] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={periodMode === mode}
                        onClick={() => applyPeriod(mode)}
                        className={"button " + (periodMode === mode ? "button-primary" : "button-ghost")}
                        style={{ padding: "5px 11px", minHeight: 30, fontSize: ".8rem", textTransform: "capitalize" }}
                      >
                        {mode === "all" ? "All" : mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sa-dates" style={staffAnalytics ? undefined : { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  {periodMode === "day" && (
                    <>
                      <button type="button" className="button button-secondary" aria-label="Previous day" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("day", relativeDate(selectedDay, -1))}><ChevronLeft size={15} /></button>
                      <input type="date" aria-label="Select report day" value={selectedDay} onChange={e => e.target.value && applyPeriod("day", e.target.value)} />
                      <button type="button" className="button button-secondary" aria-label="Next day" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("day", relativeDate(selectedDay, 1))}><ChevronRight size={15} /></button>
                    </>
                  )}
                  {periodMode === "week" && (
                    <>
                      <button type="button" className="button button-secondary" aria-label="Previous week" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("week", relativeDate(weekEnd, -7))}><ChevronLeft size={15} /></button>
                      <label style={{ fontSize: ".82rem" }}>
                        Week ending
                        <input type="date" aria-label="Week ending date" value={weekEnd} onChange={e => e.target.value && applyPeriod("week", e.target.value)} />
                      </label>
                      <button type="button" className="button button-secondary" aria-label="Next week" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("week", relativeDate(weekEnd, 7))}><ChevronRight size={15} /></button>
                    </>
                  )}
                  {periodMode === "month" && (
                    <>
                      <button type="button" className="button button-secondary" aria-label="Previous month" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("month", shiftMonth(selectedMonth, -1))}><ChevronLeft size={15} /></button>
                      <input type="month" aria-label="Select report month" value={selectedMonth} onChange={e => e.target.value && applyPeriod("month", e.target.value)} />
                      <button type="button" className="button button-secondary" aria-label="Next month" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => applyPeriod("month", shiftMonth(selectedMonth, 1))}><ChevronRight size={15} /></button>
                    </>
                  )}
                  {periodMode === "all" && (
                    <span style={{ fontSize: ".78rem", color: "var(--cobalt-dark)", background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)", borderRadius: 999, padding: "4px 10px", fontWeight: 700 }}>
                      All dates included
                    </span>
                  )}
                </div>
                  {embeddedAnalytics && (
                    <div className="sa-exports" style={staffAnalytics ? undefined : { display: "inline-flex", gap: 6, marginLeft: 8 }}>
                      {staffAnalytics && <button type="button" className="button button-secondary"
                        aria-expanded={showReportFilters} onClick={() => setShowReportFilters(open => !open)}>
                        <SlidersHorizontal size={15} /> Filters{(filters.classId || filters.batchId || filters.subjectId || periodMode === "custom") ? " (on)" : ""}
                      </button>}
                      <button className="button button-secondary" disabled={!available} onClick={() => window.print()} style={{ padding: "6px 12px", fontSize: ".82rem" }}><Printer size={15} /> Print</button>
                      <button className="button button-primary" disabled={busy || !available} onClick={download} style={{ padding: "6px 12px", fontSize: ".82rem" }}><Download size={15} />{busy ? "Generating…" : "Download PDF"}</button>
                    </div>
                  )}
              </div>
          </div>

          {(!staffAnalytics || showReportFilters) && <div className="report-inline-filters">
            <FilterBar
              data={data}
              filters={filters}
              showClass={!(embeddedAnalytics && isStudentView)}
              showBatch={!(embeddedAnalytics && isStudentView)}
              showStaff={!staffAnalytics && !(embeddedAnalytics && isStudentView)}
              setFilters={handleFilterChange}
            />
          </div>}
        </div>
      )}
      {notice && <Notice type="error">{notice}</Notice>}

      {available ? (
        <section className="panel padded-panel" style={{ background: isStudentView || isStaffView ? "#fcfcfd" : undefined }}>
          {/* Report Header */}
          {isStudentView ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                padding: "14px 18px",
                borderRadius: 12,
                background: "linear-gradient(120deg, #f5f3ff 0%, #eff6ff 100%)",
                border: "1px solid #e0e7ff",
                marginBottom: 16,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Initials name={String(report.person ?? "Student")} />
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.22rem", color: "#0f172a" }}>{report.person}</h2>
                  <p style={{ margin: "3px 0 0", fontSize: ".82rem", color: "#475569" }}>
                    {selectedStudentObj ? `${String(selectedStudentObj.admission_number ?? "—")} · ${rowName(data, "batches", selectedStudentObj.batch_id)} · ` : ""}
                    {report.institution} · {report.academicYear}
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <span style={{ padding: "4px 10px", borderRadius: 999, background: "#ffffff", border: "1px solid #cbd5e1", fontSize: ".78rem", fontWeight: 700, color: "#334155" }}>
                  {report.period}
                </span>
                {Boolean(selectedStudentObj?.academic_status) && renderStatusPill("status", String(selectedStudentObj?.academic_status))}
              </div>
            </div>
          ) : staffAnalytics ? (
            <header className="sa-profile">
              <Initials name={String(report.person ?? "Staff")} />
              <div className="sa-identity">
                <div><h2>{report.person}</h2>
                  {Boolean(selectedStaffObj?.employment_status) && renderStatusPill("status", String(selectedStaffObj?.employment_status))}
                </div>
                <p>{[selectedStaffObj?.handled_subjects, selectedStaffObj?.email].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="sa-range">
                <strong>{[filters.from, filters.to].map((day,i) => day
                  ? new Date(day + "T12:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})
                  : i ? "Latest record" : "Earliest record").filter((day,i,dates) => !i || day !== dates[0]).join(" – ")}</strong>
                <p>{report.institution} · {report.academicYear}</p>
              </div>
            </header>
          ) : isStaffView ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                padding: "14px 18px",
                borderRadius: 12,
                background: "linear-gradient(120deg, #f5f3ff 0%, #ecfdf5 100%)",
                border: "1px solid #ddd6fe",
                marginBottom: 16,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Initials name={String(report.person ?? "Staff")} />
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.22rem", color: "#0f172a" }}>{report.person}</h2>
                  <p style={{ margin: "3px 0 0", fontSize: ".82rem", color: "#475569" }}>
                    {selectedStaffObj?.email ? `${String(selectedStaffObj.email)} · ` : ""}
                    {selectedStaffObj?.handled_subjects ? `${String(selectedStaffObj.handled_subjects)} · ` : ""}
                    {report.institution} · {report.academicYear}
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <span style={{ padding: "4px 10px", borderRadius: 999, background: "#ffffff", border: "1px solid #cbd5e1", fontSize: ".78rem", fontWeight: 700, color: "#334155" }}>
                  {report.period}
                </span>
                {Boolean(selectedStaffObj?.employment_status) && renderStatusPill("status", String(selectedStaffObj?.employment_status))}
              </div>
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                padding: "14px 18px",
                borderRadius: 12,
                background: "linear-gradient(120deg, #f8fafc 0%, #eff6ff 100%)",
                border: "1px solid #dbeafe",
                marginBottom: 16,
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "1.22rem", color: "#0f172a" }}>{report.person ?? report.title}</h2>
                <p style={{ margin: "3px 0 0", fontSize: ".84rem", color: "#475569" }}>
                  {report.institution} · {report.academicYear} · {report.period}
                </p>
              </div>
              <span className="feature-icon cobalt"><FileText size={20} /></span>
            </div>
          )}

          {/* Student Report Sub-tabs (Academic Report vs Guidance Reports & Stress Level) */}
          {isStudentView && (
            <div className="section-tabs no-print" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className={studentViewTab === "academic" ? "selected" : ""}
                onClick={() => setStudentViewTab("academic")}
              >
                Academic Report
              </button>
              <button
                type="button"
                className={studentViewTab === "guidance" ? "selected" : ""}
                onClick={() => setStudentViewTab("guidance")}
              >
                Guidance Reports &amp; Stress Level
              </button>
            </div>
          )}

          {isStudentView && studentViewTab === "academic" && (
            <div style={{ marginBottom: 14 }}>
              {guidanceData ? (
                <StudentStressLevelSection data={guidanceData} studentId={person} unavailable={sharedGuidance.errors?.stress} />
              ) : guidanceLoading}
            </div>
          )}
          {isStudentView && studentViewTab === "guidance" ? (
            guidanceData ? <StudentGuidanceReportTab
              data={guidanceData}
              studentId={person}
              demo={demo}
              viewerRole={portal}
              errors={sharedGuidance.errors}
            /> : guidanceLoading
          ) : (
            <>
              {/* Student Hero Cards + Secondary Strip OR Generic KPIs */}
              {isStudentView ? (
                <>
                  <div className="perf-section-divider" style={{ marginTop: 4 }}>Performance Overview</div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 215px), 1fr))",
                      gap: 12,
                      marginBottom: 14,
                    }}
                  >
                    <div className="perf-hero-card tone-cobalt">
                      <span className="perf-hero-icon">
                        <CheckCircle2 size={21} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: ".74rem", fontWeight: 750, color: "var(--navy)", textTransform: "uppercase", letterSpacing: ".03em" }}>Attendance Rate</div>
                        <strong style={{ fontSize: "1.5rem", display: "block", lineHeight: 1.2 }}>{metricMap.get("Attendance rate") ?? "—"}</strong>
                        <small style={{ fontSize: ".76rem", color: "#475569" }}>
                          {metricMap.get("Present") ?? "0"} present · {metricMap.get("Absent") ?? "0"} absent / {metricMap.get("Classes conducted") ?? "0"} classes
                        </small>
                      </div>
                    </div>

                    <div className="perf-hero-card tone-crimson">
                      <span className="perf-hero-icon">
                        <Clock size={21} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: ".74rem", fontWeight: 750, color: "#991b1b", textTransform: "uppercase", letterSpacing: ".03em" }}>Late Attendance</div>
                        <strong style={{ fontSize: "1.5rem", display: "block", lineHeight: 1.2 }}>{metricMap.get("Late (Classes)") ?? "0"} classes</strong>
                        <small style={{ fontSize: ".76rem", color: "#475569" }}>
                          {metricMap.get("Missed teaching hours") ?? "0.0"} hrs missed · {metricMap.get("Attentive sessions") ?? "—"} attentive
                        </small>
                      </div>
                    </div>

                    <div className="perf-hero-card tone-navy">
                      <span className="perf-hero-icon">
                        <FileCheck2 size={21} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: ".74rem", fontWeight: 750, color: "var(--navy)", textTransform: "uppercase", letterSpacing: ".03em" }}>Assignments</div>
                        <strong style={{ fontSize: "1.5rem", display: "block", lineHeight: 1.2 }}>{metricMap.get("Assignments submitted") ?? "0 / 0"}</strong>
                        <small style={{ fontSize: ".76rem", fontWeight: 700, color: Number(metricMap.get("Late submissions") ?? 0) > 0 ? "var(--crimson)" : "var(--cobalt)" }}>
                          {metricMap.get("Late submissions") ?? "0"} late {Number(metricMap.get("Late submissions") ?? 0) === 1 ? "submission" : "submissions"}
                        </small>
                      </div>
                    </div>

                    <div className="perf-hero-card tone-blue">
                      <span className="perf-hero-icon">
                        <Award size={21} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: ".74rem", fontWeight: 750, color: "var(--cobalt-dark)", textTransform: "uppercase", letterSpacing: ".03em" }}>Average Score</div>
                        <strong style={{ fontSize: "1.5rem", display: "block", lineHeight: 1.2 }}>{metricMap.get("Average score") ?? "—"}</strong>
                        <small style={{ fontSize: ".76rem", color: "#475569" }}>
                          Pass rate {metricMap.get("Pass rate") ?? "—"} · Range {metricMap.get("Highest / Lowest") ?? "—"}
                        </small>
                      </div>
                      </div>
                    </div>

                    {/* Secondary Compact KPI Strip */}
                    <div className="perf-sub-strip">
                      {[
                        ["Classes conducted", metricMap.get("Classes conducted") ?? "0"],
                        ["Present / Absent", `${metricMap.get("Present") ?? "0"} / ${metricMap.get("Absent") ?? "0"}`],
                        ["Syllabus progress", metricMap.get("Syllabus progress") ?? "—"],
                        ["Latest score change", metricMap.get("Latest score change") ?? "—"],
                        ...(metricMap.has("Excused absences") ? [["Excused absences", metricMap.get("Excused absences") ?? "0"]] : []),
                      ].map(([labelText, val]) => (
                        <div key={labelText} className="perf-sub-card">
                          <div style={{ fontSize: ".74rem", color: "#64748b", fontWeight: 650 }}>{labelText}</div>
                          <strong style={{ fontSize: "1rem", color: "var(--navy)", display: "block", marginTop: 2 }}>{val}</strong>
                        </div>
                      ))}
                    </div>

                    <div className="perf-section-divider">Visual Breakdown &amp; Trends</div>

                    {/* Pie / Donut Charts Row */}
                    <div className="dashboard-grid" style={{ marginBottom: 14 }}>
                        <DonutCard
                          title="Attendance Breakdown"
                          subtitle="Present, late, and absent distribution for this period"
                          slices={report.attendanceBreakdown ?? []}
                          centerValue={metricMap.get("Attendance rate") ?? "0%"}
                          centerLabel="Attendance"
                          emptyText="No attendance records recorded for this period."
                        />
                        <DonutCard
                          title="Assignment Submissions"
                          subtitle="On-time, late submissions, and pending work"
                          slices={report.submissionBreakdown ?? []}
                          centerValue={String((report.submissionBreakdown ?? []).reduce((s, x) => s + x.value, 0))}
                          centerLabel="Assignments"
                          emptyText="No assignments scheduled or due in this period."
                        />
                      </div>
                    </>
                    ) : isStaffView ? (
                    <>
                      <div className="sa-metrics"
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                          gap: 12,
                          marginBottom: 12,
                        }}
                      >
                        <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ width: 42, height: 42, borderRadius: 10, background: "#ecfdf5", color: "#059669", display: "grid", placeItems: "center", flexShrink: 0 }}>
                            <CheckCircle2 size={21} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: ".76rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Sessions completed</div>
                            <strong style={{ fontSize: "1.45rem", color: "#0f172a", display: "block", lineHeight: 1.2 }}>
                              {metricMap.get("Completed sessions") ?? "0"} / {metricMap.get("Scheduled sessions") ?? "0"}
                            </strong>
                            <small style={{ fontSize: ".76rem", fontWeight: 700, color: Number(metricMap.get("Lessons less (uncompleted)") ?? 0) > 0 ? "#b45309" : "#059669" }}>
                              {metricMap.get("Lessons less (uncompleted)") ?? "0"} remaining · {metricMap.get("Pending session records") ?? "0"} pending
                            </small>
                          </div>
                        </div>

                        <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ width: 42, height: 42, borderRadius: 10, background: "#f5f3ff", color: "#7c3aed", display: "grid", placeItems: "center", flexShrink: 0 }}>
                            <BookOpen size={21} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: ".76rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Syllabus vs target</div>
                            <strong style={{ fontSize: "1.45rem", color: "#0f172a", display: "block", lineHeight: 1.2 }}>
                              {metricMap.get("Syllabus progress") ?? "—"} <small style={{ fontSize: ".82rem", color: "#64748b", fontWeight: 600 }}>/ {metricMap.get("Target syllabus") ?? "—"}</small>
                            </strong>
                            <small style={{ fontSize: ".76rem", fontWeight: 700, color: String(metricMap.get("Syllabus gap") ?? "").startsWith("-") ? "#dc2626" : "#059669" }}>
                              Gap {metricMap.get("Syllabus gap") ?? "—"}
                            </small>
                          </div>
                        </div>

                        <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ width: 42, height: 42, borderRadius: 10, background: "#fffbeb", color: "#d97706", display: "grid", placeItems: "center", flexShrink: 0 }}>
                            <Clock size={21} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: ".76rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Teaching hours</div>
                            <strong style={{ fontSize: "1.45rem", color: "#0f172a", display: "block", lineHeight: 1.2 }}>
                              {metricMap.get("Actual teaching hours") ?? "0.0"} hrs
                            </strong>
                            <small style={{ fontSize: ".76rem", color: "#475569" }}>
                              Planned {metricMap.get("Planned teaching hours") ?? "0.0"} hrs ({metricMap.get("Hours variance") ?? "0.0 hrs"})
                            </small>
                          </div>
                        </div>

                        <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ width: 42, height: 42, borderRadius: 10, background: "#eef2ff", color: "#4f46e5", display: "grid", placeItems: "center", flexShrink: 0 }}>
                            <UsersRound size={21} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: ".76rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Average score</div>
                            <strong style={{ fontSize: "1.45rem", color: "#0f172a", display: "block", lineHeight: 1.2 }}>
                              {metricMap.get("Student score avg") ?? "—"}
                            </strong>
                            <small style={{ fontSize: ".76rem", color: "#475569" }}>
                              Attendance {metricMap.get("Student attendance (classes)") ?? "—"} · Attentive {metricMap.get("Student attentiveness") ?? "—"}
                            </small>
                          </div>
                        </div>
                      </div>

                      {/* Secondary Compact KPI Strip */}
                      <div className="sa-activity"
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                          gap: 8,
                          marginBottom: 16,
                        }}
                      >
                        {[
                          ["Topics completed", metricMap.get("Topics completed") ?? "0"],
                          ["Topics behind target", metricMap.get("Topics behind target") ?? "0"],
                          ["Topics pending", metricMap.get("Tracked topics pending") ?? "0"],
                          ["On time / Late", `${metricMap.get("Met topic deadlines") ?? "0"} / ${metricMap.get("Completed after target") ?? "0"}`],
                          ["Tasks / Assessments", `${metricMap.get("Assignments") ?? "0"} / ${metricMap.get("Assessments") ?? "0"}`],
                          ["Observations logged", metricMap.get("Observations logged") ?? "0"],
                        ].map(([labelText, val]) => (
                          <div key={labelText} style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 9, padding: "8px 12px" }}>
                            <div style={{ fontSize: ".74rem", color: "#64748b", fontWeight: 600 }}>{labelText}</div>
                            <strong style={{ fontSize: ".96rem", color: "#0f172a" }}>{val}</strong>
                          </div>
                        ))}
                      </div>

                      {/* Pie / Donut Charts Row */}
                      <div className="dashboard-grid" style={{ marginBottom: 14 }}>
                        <DonutCard
                          title="Session delivery"
                          subtitle="Completed vs pending, rescheduled, and cancelled classes"
                          slices={report.staffSessionBreakdown ?? []}
                          centerValue={metricMap.get("Completed sessions") ?? "0"}
                          centerLabel="Completed"
                          emptyText="No scheduled or completed sessions in this period."
                        />
                        <DonutCard
                          title="Syllabus progress"
                          subtitle="Topics completed, in progress, behind target, or pending"
                          slices={report.staffTopicBreakdown ?? []}
                          centerValue={metricMap.get("Syllabus progress") ?? "0%"}
                          centerLabel="Covered"
                          emptyText="No syllabus topics tracked for this staff member."
                        />
                      </div>
                      {staffAnalytics && portal === "admin" && (
                        <StaffPracticeCoverage data={data} filters={filters} selectedStaffId={person}
                          through={filters.to && filters.to < today ? filters.to : today} />
                      )}
                    </>
                    ) : (
                    <div className="report-kpis" style={{ gap: 12, margin: "4px 0 14px" }}>
                      {report.metrics.map(([label, value], idx) => {
                        const lower = label.toLowerCase();
                        const numeric = parseFloat(String(value).replace(/[^0-9.]/g, ""));
                        const isPct = String(value).includes("%") && Number.isFinite(numeric);
                        let accent = "#2563eb";
                        let bg = "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)";
                        let border = "#bfdbfe";
                        let iconBg = "#dbeafe";
                        let iconFg = "#1d4ed8";
                        let Icon = FileCheck2;

                        if (lower.includes("attendance") && !lower.includes("entries")) {
                          Icon = CheckCircle2;
                          if (isPct && numeric < 75) {
                            accent = "#dc2626";
                            bg = "linear-gradient(145deg, #ffffff 0%, #fff1f2 100%)";
                            border = "#fecdd3";
                            iconBg = "#ffe4e6";
                            iconFg = "#be123c";
                          } else if (isPct && numeric < 85) {
                            accent = "#d97706";
                            bg = "linear-gradient(145deg, #ffffff 0%, #fffbeb 100%)";
                            border = "#fde68a";
                            iconBg = "#fef3c7";
                            iconFg = "#b45309";
                          } else {
                            accent = "#10b981";
                            bg = "linear-gradient(145deg, #ffffff 0%, #ecfdf5 100%)";
                            border = "#bbf7d0";
                            iconBg = "#d1fae5";
                            iconFg = "#047857";
                          }
                        } else if (lower.includes("entries") || lower.includes("sessions") || lower.includes("students")) {
                          Icon = UsersRound;
                          accent = "#2563eb";
                          bg = "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)";
                          border = "#bfdbfe";
                          iconBg = "#dbeafe";
                          iconFg = "#1d4ed8";
                        } else if (lower.includes("assessment") || lower.includes("score") || lower.includes("marks")) {
                          Icon = Award;
                          accent = "#4f46e5";
                          bg = "linear-gradient(145deg, #ffffff 0%, #eef2ff 100%)";
                          border = "#c7d2fe";
                          iconBg = "#e0e7ff";
                          iconFg = "#4338ca";
                        } else if (lower.includes("syllabus") || lower.includes("topic") || lower.includes("chapter")) {
                          Icon = BookOpen;
                          accent = "#0d9488";
                          bg = "linear-gradient(145deg, #ffffff 0%, #f0fdfa 100%)";
                          border = "#99f6e4";
                          iconBg = "#ccfbf1";
                          iconFg = "#0f766e";
                        } else if (idx % 2 === 1) {
                          accent = "#6366f1";
                          bg = "linear-gradient(145deg, #ffffff 0%, #f5f3ff 100%)";
                          border = "#ddd6fe";
                          iconBg = "#ede9fe";
                          iconFg = "#5b21b6";
                        }

                        return (
                          <div
                            key={label}
                            style={{
                              background: bg,
                              borderColor: border,
                              borderLeft: `4px solid ${accent}`,
                              padding: "13px 14px",
                              borderRadius: 12,
                              boxShadow: "0 4px 12px rgba(15, 23, 42, 0.04)",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <span style={{ fontSize: ".76rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".03em", color: "#475569" }}>
                                {label}
                              </span>
                              <span
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 8,
                                  background: iconBg,
                                  color: iconFg,
                                  display: "inline-grid",
                                  placeItems: "center",
                                  flexShrink: 0,
                                }}
                              >
                                <Icon size={15} />
                              </span>
                            </div>
                            <strong style={{ fontSize: "1.45rem", color: "#0f172a", marginTop: 4 }}>{value}</strong>
                          </div>
                        );
                      })}
                    </div>
              )}
              {(() => {
                const hasSyllabusChart = Boolean(report.staffSyllabusCompare?.length);
                const hasTrendChart = report.trend.some(point => point.Attendance !== null || point.Assessment !== null);
                const hasSubjectScores = Boolean(report.subjectScores?.length);
                const hasSubjectAttendance = Boolean(report.subjectAttendanceChart?.length);
                const chartCount = [hasSyllabusChart, hasTrendChart, hasSubjectScores, hasSubjectAttendance].filter(Boolean).length;
                if (chartCount === 0) return null;
                return (
                <div
                  className={chartCount > 1 ? "dashboard-grid" : undefined}
                  style={chartCount === 1 ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14, marginTop: 12, marginBottom: 14 } : { marginTop: 12, marginBottom: 14 }}
                >
                  {hasSyllabusChart && (
                    <div className="panel interactive-card panel-accent-cobalt" style={{ padding: 16, borderRadius: 13, border: "1px solid #e2e8f5" }}>
                      <h3 style={{ margin: "0 0 8px", fontSize: ".96rem", fontWeight: 700, color: "#0f172a" }}>Syllabus Target vs Actual Covered %</h3>
                      <div className="chart-wrap">
                        <ResponsiveContainer width="100%" height={215} minWidth={0}>
                          <BarChart data={report.staffSyllabusCompare} margin={{ left: -18, right: 12, top: 10 }}>
                            <CartesianGrid vertical={false} stroke="var(--line)" />
                            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                            <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={v => v + "%"} />
                            <Tooltip formatter={value => [String(value) + "%"]} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar dataKey="target" name="Target %" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="actual" name="Actual Covered %" fill="var(--cobalt)" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                  {hasTrendChart && (
                <div className="panel interactive-card panel-accent-cobalt" style={{ padding: 16, borderRadius: 13, border: "1px solid #e2e8f5" }}>
                  <h3 style={{ margin: "0 0 8px", fontSize: ".96rem", fontWeight: 700, color: "#0f172a" }}>Attendance &amp; Assessment Trend</h3>
                  <div className="chart-wrap">
                    <ResponsiveContainer width="100%" height={210} minWidth={0}>
                      <AreaChart data={report.trend} margin={{ left: -18, right: 12, top: 10 }}>
                        <CartesianGrid vertical={false} stroke="var(--line)" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Area dataKey="Attendance" stroke="var(--cobalt)" fill="var(--cobalt-tint)" type="monotone" />
                        <Area dataKey="Assessment" stroke="var(--crimson-dark)" fill="var(--crimson-soft)" strokeDasharray="5 3" type="monotone" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

                    {hasSubjectScores && (
                      <div className="panel interactive-card panel-accent-indigo" style={{ padding: 16, borderRadius: 13, border: "1px solid #e2e8f5" }}>
                        <h3 style={{ margin: "0 0 8px", fontSize: ".96rem", fontWeight: 700, color: "#0f172a" }}>Subject-wise Scores</h3>
                        <div className="chart-wrap">
                          <ResponsiveContainer width="100%" height={210} minWidth={0}>
                            <BarChart data={report.subjectScores} margin={{ left: -18, right: 12, top: 10 }}>
                              <CartesianGrid vertical={false} stroke="var(--line)" />
                              <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={v => v + "%"} />
                              <Tooltip formatter={value => [String(value) + "%", "Average score"]} />
                              <Bar dataKey="score" fill="var(--cobalt-bright)" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {hasSubjectAttendance && (
                      <div className="panel interactive-card panel-accent-emerald" style={{ padding: 16, borderRadius: 13, border: "1px solid #e2e8f5" }}>
                        <h3 style={{ margin: "0 0 8px", fontSize: ".96rem", fontWeight: 700, color: "#0f172a" }}>Subject-wise Attendance %</h3>
                        <div className="chart-wrap">
                          <ResponsiveContainer width="100%" height={210} minWidth={0}>
                            <BarChart data={report.subjectAttendanceChart} margin={{ left: -18, right: 12, top: 10 }}>
                              <CartesianGrid vertical={false} stroke="var(--line)" />
                              <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={v => v + "%"} />
                              <Tooltip formatter={value => [String(value) + "%", "Attendance"]} />
                              <Bar dataKey="attendance" fill="var(--cobalt)" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                </div>
                );
              })()}

                    <div className="perf-section-divider">Subject &amp; Activity Records</div>

                    {/* Unified All-Sections Display (No Tabs) */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 10 }}>
                      {report.sections.map((section, idx) => {
                        const expanded = Boolean(expandedSections[section.title]);
                        const collapsed = Boolean(collapsedSections[section.title]);
                        const sectionBodyId = `report-section-body-${idx}`;
                        const visibleRows = expanded ? section.rows : section.rows.slice(0, 50);
                        const isMissedSection = section.title.startsWith("Missed chapters");
                        const isAlert = isMissedSection && section.rows.length > 0;
                        return (
                          <div
                            key={section.title}
                            className={`perf-section-card${isAlert ? " is-alert" : ""}`}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 10,
                                flexWrap: "wrap",
                                marginBottom: collapsed ? 0 : 10,
                                paddingBottom: collapsed ? 0 : 8,
                                borderBottom: collapsed ? "none" : "1px solid #f1f5f9",
                              }}
                            >
                              <h3 style={{ margin: 0, fontSize: ".98rem", color: isAlert ? "var(--crimson-dark)" : "var(--navy)" }}>
                                {section.title}
                              </h3>
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <span
                                  className="tag"
                                  style={
                                    isAlert
                                      ? { background: "var(--crimson-soft)", color: "var(--crimson)", borderColor: "#fecaca" }
                                      : undefined
                                  }
                                >
                                  {section.rows.length} {section.rows.length === 1 ? "entry" : "entries"}
                                </span>
                                <button
                                  type="button"
                                  className="button button-secondary no-print"
                                  aria-expanded={!collapsed}
                                  aria-controls={sectionBodyId}
                                  onClick={() =>
                                    setCollapsedSections(prev => ({
                                      ...prev,
                                      [section.title]: !collapsed,
                                    }))
                                  }
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                    padding: "4px 10px",
                                    minHeight: 30,
                                    fontSize: ".78rem",
                                  }}
                                >
                                  {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                                  {collapsed ? "Expand" : "Collapse"}
                                </button>
                              </div>
                            </div>
                            {!collapsed && (
                              <div id={sectionBodyId}>
                                {section.rows.length ? (
                                  <div className="table-scroll">
                                    <table>
                                      <thead>
                                        <tr>{section.headers.map(value => <th key={value}>{value}</th>)}</tr>
                                      </thead>
                                      <tbody>
                                        {visibleRows.map((row, i) => (
                                          <tr key={i}>
                                            {row.map((value, j) => (
                                              <td key={j} style={{ whiteSpace: "pre-wrap", minWidth: 75, overflowWrap: "anywhere" }}>
                                                {renderStatusPill(section.headers[j] ?? "", value)}
                                              </td>
                                            ))}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                    {section.rows.length > 50 && (
                                      <div className="no-print" style={{ marginTop: 8 }}>
                                        <button type="button" className="text-link" onClick={() => setExpandedSections(prev => ({ ...prev, [section.title]: !expanded }))}>
                                          {expanded ? "Show fewer rows" : `Show all ${section.rows.length} rows`}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <p style={{ margin: 0, fontSize: ".85rem", color: "#64748b" }}>No records for this period.</p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
            </>
          )}
                    <p className="print-only">Authorized signature __________________________ · Generated {report.generated}</p>
                  </section>
                  ) : (
                  <div className="panel"><Empty title="Select a report subject" text="Choose a student or staff member to preview their report." /></div>
      )}

      {!embedded && !embeddedAnalytics && !personId && (
        <section className="no-print">
          <div className="panel-head"><h2>Saved reports</h2></div>
          <RecordTable
            data={data}
            items={list(data, "generated_reports")}
            columns={["title", "report_type", "created_at"]}
            renderAction={row => (
              <>
                <a className="text-link" href={scmPath("/api/reports?id=" + row.id)}>Download again</a>
                {row.subject_id && row.report_type === "staff" ? (
                  <Link className="text-link" href={base + "/ai/communication?recipient=" + row.subject_id}>Message staff member</Link>
                ) : null}
              </>
            )}
          />
        </section>
      )}
    </div>
  );
}

              export function PersonPage({module, entry, data, base, demo, run}: {module: "students" | "staff"; entry: Item; data: Data; base: string; demo: boolean; run: RunCommand }) {
  const router = useRouter();
              const [tab, setTab] = useState("Profile");
              const [confirmDelete, setConfirmDelete] = useState(false);
              const [busy, setBusy] = useState(false);
              const [error, setError] = useState("");
              const student = module === "students";
  const portal = base.endsWith("/admin") ? "admin" : "staff";
  const sharedGuidance = useSharedGuidance(portal, !demo && student && tab === "Guidance Reports", entry.id);
  const guidanceData = demo ? data : sharedGuidance.data && { ...data, ...sharedGuidance.data };
  const classId = student ? (entry.class_id ?? (entry.batch_id ? list(data, "batches").find(b => b.id === entry.batch_id)?.class_id : null)) : null;
  const staffDetail = entry.email ? String(entry.email) + (entry.handled_subjects ? " · " + String(entry.handled_subjects) : "") : "Staff profile";
  const studentDetail = student ? String(entry.admission_number) + (classId ? " · " + rowName(data, "classes", classId) : "")
    + " · " + rowName(data, "batches", entry.batch_id) + (entry.school_name ? " · " + String(entry.school_name) : "")
    + (entry.stream ? " · " + String(entry.stream) : "") : staffDetail;
  return (
    <>
      <PageHeading title={String(entry.name)} detail={student ? studentDetail : staffDetail}>
        <Link className="button button-secondary" href={base + "/" + module}>Back to {module}</Link>
        <Link className="button button-secondary" href={base + "/" + module + "/" + entry.id + "/edit"}>Edit profile</Link>
        <Link className="button button-primary" href={base + "/reports/" + module + "/" + entry.id}><Download size={16} /> Full report</Link>
        <button type="button" className="button button-secondary" style={{ color: "#dc2626", borderColor: "#fecaca" }} onClick={() => setConfirmDelete(true)}><Trash2 size={16} /> Delete {student ? "student" : "staff member"}</button>
      </PageHeading>
      <div className="section-tabs">
        {["Profile", student ? "Academic history" : "Teaching activity", ...(student ? ["Guidance Reports"] : [])].map(value => (
          <button className={tab === value ? "selected" : ""} key={value} onClick={() => setTab(value)}>
            {value}
          </button>
        ))}
      </div>
      {tab === "Profile" ? (
        <section className="panel padded-panel">
          <div className="panel-head"><div className="person-cell"><Initials name={String(entry.name)} /><h2>{student ? "Student details" : "Staff details"}</h2></div>{!student && <StaffInvite staff={list(data, "staff")} base={base} entry={entry} run={run} />}</div>
          {!demo && <div style={{ marginBottom: 13 }}><RecordFile type={student ? "student" : "staff"} id={entry.id} exists={Boolean(entry.photo_path)} /></div>}
          <dl className="details-grid">{modules[module].fields?.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{recordValue(data, entry, field.key)}</dd></div>)}</dl>
        </section>
      ) : tab === "Guidance Reports" && student ? (
        guidanceData ? (
          <StudentGuidanceReportTab data={guidanceData} studentId={entry.id} demo={demo} viewerRole={portal} errors={sharedGuidance.errors} />
        ) : <p role="status">Loading shared guidance and stress information…</p>
      ) : (
        <ReportPage data={data} base={base} demo={demo} type={student ? "student" : "staff"} personId={entry.id} embedded viewerRole={base.endsWith("/admin") ? "admin" : "staff"} />
      )}
      {confirmDelete && (
        <Modal title={"Delete " + (student ? "student" : "staff member")} close={() => setConfirmDelete(false)}>
          <div className="delete-confirm-box">
            <p>Are you sure you want to delete <strong>{String(entry.name)}</strong>?</p>
            {!student && <small style={{ color: "#b91c1c", display: "block", marginTop: 8 }}>Warning: This will permanently remove this staff member and all associated teaching assignments.</small>}
            {error && <Notice type="error">{error}</Notice>}
            <div className="form-actions" style={{ marginTop: 20 }}>
              <button className="button button-secondary" type="button" onClick={() => setConfirmDelete(false)} disabled={busy}>Cancel</button>
              <button className="button button-primary" style={{ background: "#dc2626", borderColor: "#dc2626" }} disabled={busy} onClick={async () => {
                setBusy(true); setError("");
                try {
                  await run({ operation: "delete", module, id: entry.id });
                  router.push(base + "/" + module);
                } catch (err) { setError((err as Error).message); setBusy(false); }
              }}>{busy ? "Deleting…" : "Confirm delete"}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
