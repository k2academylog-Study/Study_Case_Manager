"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Activity, ArrowLeft, ArrowUpRight, BookOpen, CalendarClock, CalendarDays, ChartNoAxesCombined, ClipboardCheck, ClipboardList, Clock, FileCheck2, GraduationCap, Layers, Mail, Plus, Search, Sparkles, UsersRound, type LucideIcon } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { list, rowName, type Data, type Role } from "@/lib/catalog";
import { academicDate, academicDateTime, attendance, average, byPeriod, dateKey, inRange, marks, relativeDate, scope, subjectBreakdown, support, syllabusProgress, workCompletion, type Filters } from "@/lib/metrics";
import { formatAbsenceAlert, getStudentAbsenceAlerts } from "@/lib/attendance-streaks";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { AcademicCharts } from "./academic-charts";
import { AnimatedAccordion, AnimatedCard, AnimatedChart, AnimatedCounter, AnimatedProgressBar } from "./motion";
import { Empty, Initials, PageHeading, Status } from "./ui";
import { upcomingSchoolExams } from "@/lib/exam-schedule";
import { SchoolExamRows, StaffDashboard } from "./staff-dashboard";
import "./staff-analytics.css";
import { StaffPracticeCoverage } from "./staff-practice-coverage";

const pct = (value: number | null) => value === null ? "—" : value + "%";
function subjectTone(value: number | null) {
  if (value === null) return "score-none";
  if (value >= 75) return "score-good";
  if (value >= 50) return "score-mid";
  return "score-low";
}
function Stat({ title, value, suffix = "", note, icon: Icon, tone, link, index = 0 }: { title: string; value: number | null; suffix?: string; note: string; icon: LucideIcon; tone: string; link: string; index?: number }) {
  return <AnimatedCard index={index} interactive><Link className={`stat-card tone-${tone}`} href={link}><span className={"feature-icon " + tone}><Icon size={21} /></span><span className="stat-label">{title}</span><strong><AnimatedCounter value={value} suffix={suffix} /></strong><span className="stat-note">{note}</span></Link></AnimatedCard>;
}
export function FilterBar({ data, filters, setFilters, dates = true, showStaff = true, showClass = true, showBatch = true }: { data: Data; filters: Filters; setFilters: (filter: Filters) => void; dates?: boolean; showStaff?: boolean; showClass?: boolean; showBatch?: boolean }) {
  const assignments = list(data, "staff_assignments");
  function allowedSubjectsFor(nextClassId?: string, nextBatchId?: string) {
    if (!(nextClassId || nextBatchId) || assignments.length === 0) return null;
    const batchIds = new Set(list(data, "batches").filter(b => (!nextClassId || b.class_id === nextClassId) && (!nextBatchId || b.id === nextBatchId)).map(b => String(b.id)));
    return new Set(assignments.filter(a => a.active !== false && batchIds.has(String(a.batch_id))).map(a => String(a.subject_id)));
  }
  function select(key: keyof Filters, text: string, table: string) {
    const allowedSubjects = key === "subjectId" ? allowedSubjectsFor(filters.classId, filters.batchId) : null;
    const rows = list(data, table).filter(r => {
      if (key === "batchId" && filters.classId) return r.class_id === filters.classId;
      if (key === "subjectId" && allowedSubjects) return allowedSubjects.has(String(r.id));
      return true;
    });
    return <select aria-label={text} value={filters[key] ?? ""} onChange={event => {
      const value = event.target.value || undefined;
      const next: Filters = { ...filters, [key]: value, ...(key === "classId" ? { batchId: undefined } : {}) };
      if (key === "classId" || key === "batchId") {
        const nextAllowed = allowedSubjectsFor(next.classId, next.batchId);
        if (next.subjectId && nextAllowed && !nextAllowed.has(next.subjectId)) next.subjectId = undefined;
      }
      setFilters(next);
    }}><option value="">{text}</option>{rows.map(r => <option key={r.id} value={r.id}>{rowName(data, table, r.id)}</option>)}</select>;
  }
  return <div className="filter-bar" aria-label="Academic filters">{showClass && select("classId", "All classes", "classes")}{showBatch && select("batchId", "All batches", "batches")}{select("subjectId", "All subjects", "subjects")}{showStaff && list(data, "staff").length > 1 && select("staffId", "All staff", "staff")}{dates && <><label>From <input aria-label="From date" type="date" value={filters.from ?? ""} max={filters.to} onChange={e => setFilters({ ...filters, from: e.target.value || undefined })} /></label><label>To <input aria-label="To date" type="date" value={filters.to ?? ""} min={filters.from} onChange={e => setFilters({ ...filters, to: e.target.value || undefined })} /></label></>}{Object.entries(filters).some(([key,value]) => value && (showClass || key !== "classId")) && <button className="button button-ghost" onClick={() => setFilters(showClass ? {} : {classId: filters.classId})}>Clear</button>}</div>;
}
function Trend({ data, filters, today, metric = "Attendance" }: { data: Data; filters: Filters; today: string; metric: "Attendance" | "Assessment" | "Submissions" }) {
  const reduced = useReducedMotion();
  const values = useMemo(() => byPeriod(data, filters, today), [data, filters, today]);
  return <AnimatedChart chartKey={metric} className="chart-wrap">{values.some(row => row[metric] !== null) ? <ResponsiveContainer width="100%" height={235} minWidth={0}><AreaChart data={values} margin={{ left: -19, right: 10, top: 12, bottom: 0 }}>
    <defs><linearGradient id={"trend-" + metric} x1="0" x2="0" y1="0" y2="1"><stop offset="5%" stopColor="var(--cobalt-bright)" stopOpacity={0.27} /><stop offset="98%" stopColor="var(--cobalt-bright)" stopOpacity={0.02} /></linearGradient></defs>
    <CartesianGrid stroke="#edf0f5" vertical={false} strokeDasharray="4 4" /><XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "#657084", fontSize: 12 }} tickMargin={11} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#657084", fontSize: 12 }} tickFormatter={value => value + "%"} domain={[0, 100]} tickCount={5} /><Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #dbeafe", boxShadow: "0 10px 24px rgba(15, 35, 95, 0.12)", fontSize: "0.82rem" }} cursor={{ stroke: "#93c5fd", strokeDasharray: "4 4" }} formatter={value => [String(value) + "%", metric]} /><Area type="monotone" dataKey={metric} stroke="var(--cobalt)" fill={"url(#trend-" + metric + ")"} strokeWidth={2.75} dot={{ r: 3.5, fill: "#fff", stroke: "var(--cobalt)", strokeWidth: 2 }} activeDot={{ r: 6, fill: "var(--cobalt)", stroke: "#fff", strokeWidth: 2 }} isAnimationActive={!reduced} animationDuration={420} /></AreaChart></ResponsiveContainer> : <Empty title="No trend data" text="Trend points appear as academic records are submitted." />}</AnimatedChart>;
}

function assessmentBadge(type: unknown) {
  const t = String(type ?? "other");
  const badges: Record<string, { label: string; bg: string; color: string; border: string }> = {
    weekly_test: { label: "Weekly Test", bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe" },
    unit_test: { label: "Unit Test", bg: "var(--cobalt-soft)", color: "var(--cobalt-dark)", border: "var(--cobalt-line)" },
    quiz: { label: "Quiz", bg: "#fffbeb", color: "#b45309", border: "#fde68a" },
    monthly_test: { label: "Monthly Test", bg: "#ecfdf5", color: "#047857", border: "#a7f3d0" },
    revision_test: { label: "Revision Test", bg: "var(--cobalt-soft)", color: "var(--cobalt-dark)", border: "var(--cobalt-line)" },
    model_examination: { label: "Model Exam", bg: "#fff1f2", color: "#be123c", border: "#fecdd3" },
    term_examination: { label: "Term Exam", bg: "#fdf2f8", color: "#be185d", border: "#fbcfe8" },
    assignment_assessment: { label: "Assignment Assessment", bg: "#f0f9ff", color: "#0369a1", border: "#bae6fd" }
  };
  const b = badges[t] ?? { label: t.replaceAll("_", " "), bg: "#f8fafc", color: "#475569", border: "#e2e8f0" };
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "3px 10px",
        borderRadius: "999px",
        fontSize: "0.74rem",
        fontWeight: 750,
        background: b.bg,
        color: b.color,
        border: `1px solid ${b.border}`,
        whiteSpace: "nowrap"
      }}
    >
      {b.label}
    </span>
  );
}
export function Dashboard({ data, role, base, name, demo, staffId, analytics, initialStudentId, renderStudentReport, initialStaffId, renderStaffReport }: { data: Data; role: Role; base: string; name: string; demo: boolean; staffId?: string | null; analytics?: string; initialStudentId?: string; renderStudentReport?: (studentId: string) => ReactNode; initialStaffId?: string; renderStaffReport?: (staffId: string) => ReactNode }) {
  const academic = analytics === "academic";
  const [filters, setFilters] = useState<Filters>({});
  const [showFilters, setShowFilters] = useState(Boolean(analytics) && analytics !== "staff" && analytics !== "students");
  const [metric, setMetric] = useState<"Attendance" | "Assessment" | "Submissions">("Attendance");
  const [activeStaffFilter, setActiveStaffFilter] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId ?? "");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentPage, setStudentPage] = useState(0);
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState(initialStaffId ?? "");
  const [staffSearch, setStaffSearch] = useState("");
  const today = dateKey(new Date(), String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata"));
  const settings = list(data, "institution_settings")[0];
  const scoped = useMemo(() => scope(data, filters), [data, filters]);
  const allStaffAssignments = list(data, "staff_assignments");
  const assignmentMap = useMemo(() => new Map(allStaffAssignments.map(a => [a.id, a])), [allStaffAssignments]);
  const staffMap = useMemo(() => new Map(list(data, "staff").map(s => [s.id, s])), [data]);
  const allScores = list(data, "assessment_scores");
  const staffAssessments = useMemo(() => {
    return scoped.assessments
      .filter(a => {
        if (!activeStaffFilter) return true;
        const asgn = assignmentMap.get(String(a.staff_assignment_id));
        return asgn?.staff_id === activeStaffFilter;
      })
      .slice()
      .sort((a, b) => String(b.assessment_on).localeCompare(String(a.assessment_on)));
  }, [scoped.assessments, activeStaffFilter, assignmentMap]);
  const totalAttendance = attendance(scoped.records, settings).rate;
  const latest = scope(data, { ...filters, from: today, to: today });
  const work = workCompletion(data, scoped, today);
  const needsSupport = support(data, scoped);
  const absenceAlerts = useMemo(() => getStudentAbsenceAlerts(data), [data]);
  const bySubject = useMemo(() => subjectBreakdown(data, scoped), [data, scoped]);
  const staffSubjectScope = useMemo(() => role === "staff" ? resolveStaffSubjectScope(data, staffId, name) : null, [data, name, role, staffId]);
  const targetRows = list(data, "syllabus_targets");
  const planned = average(scoped.assignments.flatMap(assignment => {
    const latest = targetRows.filter(row => row.staff_assignment_id === assignment.id && String(row.target_on) <= (filters.to ?? today)).sort((a, b) => String(b.target_on).localeCompare(String(a.target_on)))[0];
    return latest ? [Number(latest.target_completion)] : [];
  }));
  const latestAnalysis = list(data, "ai_analysis_results")[0];
  const staffMessages = list(data, "sent_staff_messages").slice(0, 4);
  const summaries = (latestAnalysis?.result as { findings?: { summary: string }[] } | undefined)?.findings ?? [];
  const classes = list(data, "classes").filter(row => !filters.classId || row.id === filters.classId);
  const [cohort, setCohort] = useState<"class" | "batch">("class");
  const cohortMetrics = (academic ? [] : cohort === "class" ? classes : scoped.batches).map(row => {
    const subset = scope(data, { ...filters, [cohort === "class" ? "classId" : "batchId"]: row.id });
    return { name: cohort === "class" ? String(row.name) : rowName(data, "batches", row.id), average: average(marks(data, subset.scores)) };
  }).filter(row => row.average !== null).slice(0, 16);
  const tabs = [{ name: "Attendance", icon: ClipboardCheck, href: "attendance" }, { name: "Class session", icon: ClipboardList, href: "class-sessions" }, { name: "Syllabus", icon: BookOpen, href: "syllabus" }, { name: "Timetable", icon: CalendarDays, href: "timetable" }, { name: "Ask AI assistant", icon: Sparkles, href: "ai/assistant" }];
  const activeSession = latest.scheduled.filter(row => row.status !== "cancelled");
  const pastWithoutSession = scoped.scheduled.filter(row => row.status !== "cancelled" && String(row.starts_at).slice(0, 10) <= today && !scoped.sessions.some(s => s.timetable_id === row.id));
  const events = [...list(data, "calendar_events"), ...scoped.scheduled.filter(row => row.status !== "cancelled").map(row => ({ ...row, event_type: "class", starts_at: row.starts_at, title: row.title }))].filter(row => inRange(row.starts_at, today, relativeDate(today, 60))).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at))).slice(0, 5);
  const delayed = scoped.progress.filter(row => row.target_on && String(row.target_on) < today && Number(row.completion) < 100);
  const staffCount = filters.batchId || filters.classId || filters.subjectId || filters.staffId ? new Set(scoped.assignments.map(a => a.staff_id)).size : list(data, "staff").filter(s => s.active !== false).length;
  const title = analytics ? ({ "students": "Student analytics", "staff": "Staff analytics", "academic": "Academic analytics" }[analytics] ?? "Academic analytics") : "Dashboard";
  const firstName = name.split(" ")[0];
  const reportHref = base + "/reports";
  const analyticsStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return scoped.students
      .filter(s => !q || String(s.name).toLowerCase().includes(q) || String(s.admission_number ?? "").toLowerCase().includes(q))
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [scoped.students, studentSearch]);
  const analyticsStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    const hasScopeFilter = Boolean(filters.batchId || filters.classId || filters.subjectId || filters.staffId);
    const scopedStaffIds = new Set(scoped.assignments.map(a => a.staff_id));
    return list(data, "staff")
      .filter(s => (!hasScopeFilter || scopedStaffIds.has(s.id) || s.id === filters.staffId))
      .filter(s => !q || String(s.name).toLowerCase().includes(q) || String(s.email ?? "").toLowerCase().includes(q) || String(s.handled_subjects ?? "").toLowerCase().includes(q))
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [data, scoped.assignments, filters, staffSearch]);
  const activeStudentReport = analytics === "students" && selectedStudentId && renderStudentReport;
  const activeStaffReport = analytics === "staff" && selectedStaffId && renderStaffReport;
  const firstChart = analytics === "staff" ? "Teaching activity" : metric === "Attendance" ? "Attendance overview" : metric === "Assessment" ? "Assessment trends" : "Assignment submissions";
  if (role === "staff" && !analytics) return <StaffDashboard
    data={data} name={name} base={base} staffId={staffId} demo={demo} filters={filters}
    filtersOpen={showFilters} toggleFilters={() => setShowFilters(value => !value)}
    filterBar={<FilterBar data={data} filters={filters} setFilters={setFilters} showStaff={false} />}
    trend={<Trend data={data} filters={filters} today={today} metric={metric} />}
    metricPicker={<select aria-label="Trend metric" value={metric} onChange={event => setMetric(event.target.value as typeof metric)}><option>Attendance</option><option>Assessment</option><option>Submissions</option></select>}
  />;
  const schoolExams = upcomingSchoolExams(data, today).filter(exam => !filters.classId || exam.classId === filters.classId);
  const upcomingEvents = <section aria-label="Upcoming events" className="panel dashboard-panel panel-accent-crimson"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon crimson"><CalendarDays size={19} /></span><div><h2>Upcoming events</h2><p>School exams, classes, and deadlines</p></div></div><Link className="text-link panel-action-link" href={base + "/calendar"}>Calendar <ArrowUpRight size={14} /></Link></div>{schoolExams.length || events.length ? <div className="event-rows">
    <SchoolExamRows data={data} exams={schoolExams} />
    {events.map(row => <div key={row.id}><span className="small-icon crimson"><CalendarDays size={17} /></span><div><strong>{String(row.title)}</strong><small>{academicDateTime(row.starts_at, String(settings?.timezone ?? "Asia/Kolkata"))}</small></div><Status value={row.event_type} /></div>)}</div> : <Empty title="No upcoming events" />}</section>;
  const selectedTeacher = list(data, "staff").find(member => member.id === selectedStaffId);
  const staffOptions = selectedTeacher && !analyticsStaff.includes(selectedTeacher) ? [selectedTeacher, ...analyticsStaff] : analyticsStaff;
  function chooseStaff(id: string) {
    setStaffSearch("");
    setSelectedStaffId(id);
  }
  return <div className={analytics === "staff" || analytics === "students" ? "dashboard staff-analytics" : "dashboard"}>
    <PageHeading title={title} detail={analytics === "staff" ? "Monitor teaching activity, syllabus progress, and practice mode completion across faculty." : analytics === "students" ? "Monitor student attendance, assessment trends, and inspect individual student reports." : academic ? "Compare attendance, assessment results, submissions, and syllabus coverage." : analytics ? "Review performance and academic operations across your institution." : "Here’s what’s happening across your academic workspace today."}>
      {!activeStudentReport && !activeStaffReport && <button className={"button button-secondary" + (Object.values(filters).some(Boolean) ? " filter-active" : "")} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><Layers size={16} /> Filters</button>}
      {activeStudentReport && <button type="button" className="button button-secondary" onClick={() => setSelectedStudentId("")}><ArrowLeft size={16} /> All student analytics</button>}
      {activeStaffReport && <button type="button" className="button button-secondary" onClick={() => chooseStaff("")}><ArrowLeft size={16} /> All staff analytics</button>}
      <Link className="button button-primary" href={role === "admin" ? reportHref : base + "/class-sessions?create=1"}>{role === "admin" ? <FileCheck2 size={17} /> : <Plus size={17} />} {role === "admin" ? "View reports" : "Record session"}</Link>
    </PageHeading>
    {showFilters && !activeStudentReport && !activeStaffReport && (
      <FilterBar
        data={data}
        filters={filters}
        setFilters={setFilters}
        showClass={analytics !== "students"}
        showBatch={analytics !== "students"}
        showStaff={role === "admin" && analytics !== "staff" && analytics !== "students"}
      />
    )}
    {analytics === "staff" && (
      <section className="sa-picker no-print" aria-label="Staff report selection">
        <label htmlFor="sa-staff"><GraduationCap size={19} /> Staff member</label>
        <div className="sa-search">
          <Search size={16} />
          <input type="search" aria-label="Search staff" placeholder="Search name, email or subject"
            value={staffSearch} onChange={e => setStaffSearch(e.target.value)} />
        </div>
        <select id="sa-staff" aria-label="Select staff for report" value={selectedStaffId} onChange={e => chooseStaff(e.target.value)}>
          <option value="">All staff ({analyticsStaff.length})</option>
          {staffOptions.map(member => (
            <option key={member.id} value={member.id}>
              {String(member.name)}{member.handled_subjects ? " · " + String(member.handled_subjects) : ""}
            </option>
          ))}
        </select>
        {(selectedStaffId || staffSearch) && (
          <button type="button" className="button button-ghost" onClick={() => { setStaffSearch(""); setSelectedStaffId(""); }}>Clear</button>
        )}
        {staffSearch && <small role="status">{analyticsStaff.length} matching staff</small>}
      </section>
    )}
    {analytics === "students" && (
      <section className="sa-picker no-print" aria-label="Student report selection">
        <label htmlFor="sa-student"><UsersRound size={19} /> Student</label>
        <div className="sa-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search student"
            placeholder="Search name or admission no."
            value={studentSearch}
            onChange={e => setStudentSearch(e.target.value)}
          />
        </div>
        <select
          id="sa-student"
          aria-label="Select student for report"
          value={selectedStudentId}
          onChange={e => setSelectedStudentId(e.target.value)}
        >
          <option value="">All students ({analyticsStudents.length})</option>
          {analyticsStudents.map(s => {
            const rosterLabel = s.batch_id
              ? rowName(data, "batches", s.batch_id)
              : s.class_id
                ? rowName(data, "classes", s.class_id)
                : "—";
            return (
              <option key={s.id} value={s.id}>
                {String(s.name)} ({String(s.admission_number ?? "—")} · {rosterLabel})
              </option>
            );
          })}
        </select>
        {(selectedStudentId || studentSearch) && (
          <button type="button" className="button button-ghost" onClick={() => { setStudentSearch(""); setSelectedStudentId(""); }}>Clear student</button>
        )}
        {studentSearch && <small role="status">{analyticsStudents.length} matching students</small>}
      </section>
    )}
    {activeStudentReport ? (
      renderStudentReport(selectedStudentId)
    ) : activeStaffReport ? (
      renderStaffReport(selectedStaffId)
    ) : (
      <>
        {analytics === "staff" && renderStaffReport && (() => {
          const staffRows = analyticsStaff.map(member => {
            const memberAsgns = scoped.assignments.filter(a => a.staff_id === member.id);
            const memberAsgnIds = new Set(memberAsgns.map(a => a.id));
            const memberScheduled = scoped.scheduled.filter(s => s.status !== "cancelled" && memberAsgnIds.has(String(s.staff_assignment_id)));
            const memberSessions = scoped.sessions.filter(s => memberAsgnIds.has(String(s.staff_assignment_id)));
            const memberProg = scoped.progress.filter(p => memberAsgnIds.has(String(p.staff_assignment_id)));
            const actual = syllabusProgress(data, memberProg, memberAsgns);
            const memberTarget = average(memberAsgns.flatMap(a => {
              const latestT = targetRows.filter(row => row.staff_assignment_id === a.id && String(row.target_on) <= (filters.to ?? today)).sort((a, b) => String(b.target_on).localeCompare(String(a.target_on)))[0];
              return latestT ? [Number(latestT.target_completion)] : [];
            }));
            const gap = memberTarget !== null && actual !== null ? Math.round((actual - memberTarget) * 10) / 10 : null;
            const lessonsLess = Math.max(0, memberScheduled.length - memberSessions.length);
            const hours = Math.round(memberSessions.reduce((sum, s) => sum + Number(s.duration_minutes ?? 0), 0) / 6) / 10;
            return { member, scheduledCount: memberScheduled.length, sessionCount: memberSessions.length, actual, memberTarget, gap, lessonsLess, hours };
          });
          const totalScheduled = staffRows.reduce((sum, r) => sum + r.scheduledCount, 0);
          const totalCompleted = staffRows.reduce((sum, r) => sum + r.sessionCount, 0);
          const totalRemaining = Math.max(0, totalScheduled - totalCompleted);
          const totalHours = Math.round(staffRows.reduce((sum, r) => sum + r.hours, 0) * 10) / 10;
          const avgActual = average(staffRows.flatMap(r => r.actual !== null ? [r.actual] : []));
          const avgTarget = average(staffRows.flatMap(r => r.memberTarget !== null ? [r.memberTarget] : []));
          return <>
            <div className="sa-overview-kpis" aria-label="Staff summary metrics">
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Teaching staff</span>
                  <span className="sa-kpi-icon cobalt"><UsersRound size={17} /></span>
                </div>
                <strong>{staffRows.length}</strong>
                <small>{staffSearch || Object.values(filters).some(Boolean) ? "Matching active filter" : "Active faculty members"}</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Sessions completed</span>
                  <span className="sa-kpi-icon emerald"><ClipboardCheck size={17} /></span>
                </div>
                <strong>{totalCompleted} / {totalScheduled}</strong>
                <small>{totalRemaining > 0 ? `${totalRemaining} scheduled remaining` : "All scheduled sessions logged"}</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Average syllabus</span>
                  <span className="sa-kpi-icon blue"><BookOpen size={17} /></span>
                </div>
                <strong>{pct(avgActual)}</strong>
                <small>Planned target {pct(avgTarget)}</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Teaching hours</span>
                  <span className="sa-kpi-icon amber"><Clock size={17} /></span>
                </div>
                <strong>{totalHours.toFixed(1)} hrs</strong>
                <small>Logged in selected period</small>
              </div>
            </div>
            <section className="panel dashboard-panel sa-directory">
              <div className="panel-head">
                <div className="panel-title-group">
                  <span className="feature-icon cobalt"><GraduationCap size={19} /></span>
                  <div>
                    <h2>Staff performance</h2>
                    <p>Compare class delivery, syllabus targets, and open an individual staff report</p>
                  </div>
                </div>
                <span className="sa-count-pill">{staffRows.length} {staffRows.length === 1 ? "staff member" : "staff members"}</span>
              </div>
              {staffRows.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr><th>Staff member</th><th>Sessions</th><th>Syllabus target</th><th>Coverage</th><th>Progress</th><th>Report</th></tr>
                    </thead>
                    <tbody>
                      {staffRows.map(({ member, scheduledCount, sessionCount, actual, memberTarget, gap, lessonsLess }) => (
                        <tr key={member.id}>
                          <td><span className="person-cell"><Initials name={String(member.name)} /><div><strong>{String(member.name)}</strong>{Boolean(member.handled_subjects) && <small style={{ display: "block", color: "#64748b" }}>{String(member.handled_subjects)}</small>}</div></span></td>
                          <td data-label="Sessions"><strong>{sessionCount}</strong> / {scheduledCount}{lessonsLess > 0 && <small style={{ display: "block", color: "#b45309", fontWeight: 600 }}>{lessonsLess} remaining</small>}</td>
                          <td data-label="Syllabus target">{pct(memberTarget)}</td>
                          <td data-label="Coverage"><span className="sa-progress"><span>{pct(actual)}</span>
                            {actual !== null && <progress aria-label={String(member.name) + " syllabus coverage"} value={actual} max={100} />}
                          </span></td>
                          <td data-label="Progress">
                            {gap === null ? (
                              <span className="sa-variance-pill neutral">—</span>
                            ) : gap < 0 ? (
                              <span className="sa-variance-pill warn">{gap}% behind</span>
                            ) : gap > 0 ? (
                              <span className="sa-variance-pill good">+{gap}% ahead</span>
                            ) : (
                              <span className="sa-variance-pill good">On target</span>
                            )}
                          </td>
                          <td><button type="button" className="text-link" onClick={() => chooseStaff(member.id)}>View report <ArrowUpRight size={14} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty title="No matching staff" />}
            </section>
          </>;
        })()}
        {analytics === "students" && (() => {
          const avgScore = average(marks(data, scoped.scores));
          const supportIds = new Set(needsSupport.map(item => String(item.student.id)));
          const streakAlertCount = scoped.students.filter(student => !supportIds.has(String(student.id)) && absenceAlerts.has(String(student.id))).length;
          const totalAlerts = needsSupport.length + streakAlertCount;
          return (
            <div className="sa-overview-kpis" aria-label="Student summary metrics">
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Students in scope</span>
                  <span className="sa-kpi-icon cobalt"><UsersRound size={17} /></span>
                </div>
                <strong>{analyticsStudents.length}</strong>
                <small>{studentSearch || Object.values(filters).some(Boolean) ? "Matching active filter" : "Active enrolled students"}</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Attendance rate</span>
                  <span className="sa-kpi-icon emerald"><ClipboardCheck size={17} /></span>
                </div>
                <strong>{pct(totalAttendance)}</strong>
                <small>Recorded class average</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Assessment average</span>
                  <span className="sa-kpi-icon blue"><ChartNoAxesCombined size={17} /></span>
                </div>
                <strong>{pct(avgScore)}</strong>
                <small>{work.handedIn} / {work.expected} assignments submitted</small>
              </div>
              <div className="sa-kpi-card">
                <div className="sa-kpi-top">
                  <span>Need support</span>
                  <span className="sa-kpi-icon crimson"><Activity size={17} /></span>
                </div>
                <strong>{totalAlerts}</strong>
                <small>{totalAlerts > 0 ? "Threshold or attendance alerts" : "No threshold alerts"}</small>
              </div>
            </div>
          );
        })()}
        {analytics === "staff" && role === "admin" && (
          <StaffPracticeCoverage data={data} filters={filters} selectedStaffId="" through={filters.to || today} />
        )}
        {!academic && !analytics && role === "admin" && (
          <div className="stats-grid">
            <Stat index={0} title="Active students" value={scoped.students.length} note="In selected academic scope" icon={UsersRound} tone="cobalt" link={base + "/students"} />
            <Stat index={1} title="Attendance rate" value={totalAttendance} suffix="%" note="Recorded session average" icon={ClipboardCheck} tone="blue" link={base + "/attendance"} />
            <Stat index={2} title="Teaching staff" value={staffCount} note="Active faculty members" icon={GraduationCap} tone="navy" link={base + "/staff"} />
            <Stat index={3} title="Pending records" value={pastWithoutSession.length} note="Sessions awaiting entry" icon={CalendarClock} tone="crimson" link={base + "/class-sessions"} />
          </div>
        )}
        {!academic && analytics !== "staff" && analytics !== "students" && <div className="dashboard-grid">
          <section className="panel dashboard-panel panel-accent-cobalt"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon cobalt"><ChartNoAxesCombined size={19} /></span><div><h2>Subject performance</h2><p>Average finalized score and weighted syllabus progress</p></div></div></div>{staffSubjectScope && staffSubjectScope.handledSubjects.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>{staffSubjectScope.handledSubjects.map(sub => <span key={sub.id} style={{ display: "inline-flex", alignItems: "center", padding: "3px 10px", borderRadius: 999, fontSize: ".78rem", fontWeight: 700, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", border: "1px solid var(--cobalt-line)" }}>{sub.name}</span>)}</div>}{bySubject.length ? <div className="subject-rows">{bySubject.slice(0, 8).map(row => <div key={row.name}><span>{row.name}</span><AnimatedProgressBar percentage={row["Average score"] ?? 0} label={row.name + " average score"} /><strong className={"score-badge " + subjectTone(row["Average score"])}>{pct(row["Average score"])}</strong><small>{pct(row.Syllabus)} syllabus</small></div>)}</div> : <Empty text={staffSubjectScope && staffSubjectScope.handledSubjects.length > 0 ? "Subject metrics will appear once sessions or assessments are recorded." : ""} />}</section>
          {upcomingEvents}
        </div>}
        {role === "staff" && <div className="quick-grid">{tabs.map(({ name, icon: Icon, href }) => <Link href={base + "/" + href} key={href}><Icon size={19} /><span>{name}</span></Link>)}</div>}
        <div className="dashboard-grid">
          {academic ? upcomingEvents : <section className="panel dashboard-panel panel-accent-cobalt"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon blue"><Activity size={19} /></span><div><h2>{firstChart}</h2><p>{analytics === "staff" ? "Completed teaching hours by staff member" : "Weekly trends for the selected academic scope"}</p></div></div>{analytics !== "staff" && <select aria-label="Trend metric" value={metric} onChange={e => setMetric(e.target.value as typeof metric)}><option>Attendance</option><option>Assessment</option><option>Submissions</option></select>}</div>
            {analytics === "staff" ? <div className="chart-wrap"><ResponsiveContainer width="100%" height={235} minWidth={0}><BarChart data={analyticsStaff.map(s => ({ name: String(s.name).split(" ")[0], hours: Math.round(scoped.sessions.filter(c => scoped.assignments.some(a => a.id === c.staff_assignment_id && a.staff_id === s.id)).reduce((sum, c) => sum + Number(c.duration_minutes), 0) / 6) / 10 }))}><CartesianGrid stroke="#edf0f5" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis tickFormatter={v => `${v}h`} /><Tooltip formatter={v => [`${v} hrs`, "Teaching hours"]} contentStyle={{ borderRadius: 10, border: "1px solid #dbeafe", boxShadow: "0 10px 24px rgba(15, 35, 95, 0.12)" }} /><Bar dataKey="hours" fill="var(--cobalt)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Trend data={data} filters={filters} today={today} metric={metric} />}
          </section>}
          {analytics === "students" ? (
            <section className="panel dashboard-panel panel-accent-indigo">
              <div className="panel-head">
                <div className="panel-title-group">
                  <span className="feature-icon indigo"><ChartNoAxesCombined size={19} /></span>
                  <div>
                    <h2>Performance by cohort</h2>
                    <p>Average finalized assessment results</p>
                  </div>
                </div>
                {role === "admin" && <select aria-label="Performance grouping" value={cohort} onChange={e => setCohort(e.target.value as typeof cohort)}><option value="class">Class</option><option value="batch">Batch</option></select>}
              </div>
              {cohortMetrics.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height={221} minWidth={0}><BarChart data={cohortMetrics}><CartesianGrid vertical={false} stroke="#edf0f5" /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={value => value + "%"} /><Tooltip formatter={value => [String(value) + "%", "Average score"]} /><Bar dataKey="average" fill="var(--cobalt-bright)" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty title="No assessment results" />}
            </section>
          ) : (
            <section className="panel dashboard-panel panel-accent-indigo"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon indigo"><CalendarClock size={19} /></span><div><h2>{analytics ? "Academic snapshot" : "Today at a glance"}</h2><p>{analytics ? "Progress in the selected scope" : "Classes and work that need your attention"}</p></div></div></div>
              <div className="snapshot">{[
                [academic ? "Scheduled today" : "Scheduled classes", activeSession.length, CalendarDays, "cobalt", "calendar"], [academic ? "Completed today" : "Completed sessions", latest.sessions.length, ClipboardCheck, "emerald", "class-sessions"], ["Pending session records", pastWithoutSession.length, ClipboardList, "crimson", "class-sessions"],
                ...(role === "admin" ? [["Overdue assignments", work.overdue, BookOpen, "amber", "class-sessions"], ["Assessment average", pct(average(marks(data, scoped.scores))), Activity, "indigo", "#staff-assessments"]] : []),
              ].map(([text, value, icon, tone, url]) => { const Icon = icon as LucideIcon; return <Link href={base + "/" + url} key={String(text)}><span className={"small-icon " + tone}><Icon size={16} /></span><span>{String(text)}</span><strong className="snapshot-value">{String(value)}</strong><ArrowUpRight size={14} className="snapshot-arrow" /></Link>; })}</div>
            </section>
          )}
        </div>
        {(role !== "admin" || (Boolean(analytics) && analytics !== "staff" && analytics !== "students")) && (
          <>
            {!academic && <div className="dashboard-grid">
              <section className="panel dashboard-panel"><div className="panel-head"><div><h2>Subject performance</h2><p>Average finalized score and weighted syllabus progress</p></div></div>{bySubject.length ? <div className="subject-rows">{bySubject.slice(0, 8).map(row => <div key={row.name}><span>{row.name}</span><AnimatedProgressBar percentage={row["Average score"] ?? 0} label={row.name + " average score"} /><strong>{pct(row["Average score"])}</strong><small>{pct(row.Syllabus)} syllabus</small></div>)}</div> : <Empty />}</section>
              {upcomingEvents}
            </div>}
            <div className={academic ? undefined : "dashboard-grid"} style={academic ? { marginBottom: 14 } : undefined}>{!academic && <section className="panel dashboard-panel">
              <div className="panel-head"><div><h2>{role === "admin" ? "Performance by cohort" : "Teaching progress against target"}</h2><p>{role === "admin" ? "Average finalized assessment results" : "Weighted topic completion across assigned classes"}</p></div>{role === "admin" && <select aria-label="Performance grouping" value={cohort} onChange={e => setCohort(e.target.value as typeof cohort)}><option value="class">Class</option><option value="batch">Batch</option></select>}</div>
              {role === "admin" ? cohortMetrics.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height={221} minWidth={0}><BarChart data={cohortMetrics}><CartesianGrid vertical={false} stroke="#edf0f5" /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={value => value + "%"} /><Tooltip formatter={value => [String(value) + "%", "Average score"]} /><Bar dataKey="average" fill="var(--cobalt-bright)" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <Empty title="No assessment results" /> : <div className="report-kpis"><div><span>Actual completion</span><strong>{pct(syllabusProgress(data, scoped.progress, scoped.assignments))}</strong></div><div><span>Planned completion</span><strong>{pct(planned)}</strong></div><div><span>Past target</span><strong>{delayed.length}</strong></div></div>}
            </section>}
              <section className="panel dashboard-panel"><div className="panel-head"><div><h2>{role === "admin" ? "Recent academic activity" : "Syllabus deadlines"}</h2><p>{role === "admin" ? "Submitted teaching records and notices" : "Upcoming targets in your syllabus"}</p></div></div>
                <div className="event-rows">{role === "admin" ? scoped.sessions.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 4).map(row => <div key={row.id}><span className="small-icon cobalt"><ClipboardCheck size={17} /></span><div><strong>{rowName(data, "staff_assignments", row.staff_assignment_id)}</strong><small>Completed session ? {String(row.date)}</small></div></div>) : scoped.progress.filter(row => row.target_on && String(row.target_on) >= today && Number(row.completion) < 100).sort((a, b) => String(a.target_on).localeCompare(String(b.target_on))).slice(0, 4).map(row => <div key={row.id}><span className="small-icon crimson"><BookOpen size={17} /></span><div><strong>{rowName(data, "topics", row.topic_id)}</strong><small>Target {String(row.target_on)}</small></div></div>)}</div>
                {role === "admin" && list(data, "notifications").slice(0, 1).map(row => <Link key={row.id} className="text-link" href={base + "/notifications"}>{String(row.title)}</Link>)}
              </section></div>
          </>
        )}
        {role === "admin" && analytics !== "staff" && <section className="panel dashboard-panel support-panel panel-accent-amber"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon amber"><UsersRound size={19} /></span><div><h2>Students who may benefit from support</h2><p>Based on the institution’s attendance and assessment thresholds.</p></div></div><Link className="button button-secondary" href={base + "/ai/student-performance"}><Sparkles size={16} /> Performance analysis</Link></div>{(() => {
          const supportIds = new Set(needsSupport.map(item => String(item.student.id)));
          const streakOnly = scoped.students
            .filter(student => !supportIds.has(String(student.id)) && absenceAlerts.has(String(student.id)))
            .map(student => {
              const stuRecords = scoped.records.filter(r => String(r.student_id) === String(student.id));
              const stuScores = scoped.scores.filter(r => String(r.student_id) === String(student.id));
              return {
                student,
                rate: attendance(stuRecords, settings).rate,
                score: average(marks(data, stuScores)),
                issues: ["3+ continuous absences"],
              };
            });
          const supportRows = [...needsSupport, ...streakOnly];
          return supportRows.length ? <div className="table-scroll"><table><thead><tr><th>Student</th><th>Attendance</th><th>Assessment</th><th>Review area</th>{analytics === "students" && renderStudentReport && <th>Report</th>}</tr></thead><tbody>{supportRows.slice(0, 8).map(({ student, rate, score, issues }) => {
            const alert = absenceAlerts.get(String(student.id));
            const alertMeta = alert ? formatAbsenceAlert(alert, filters.subjectId) : null;
            return <tr key={student.id} className={alertMeta ? "absence-alert-row" : undefined}><td><Link href={base + "/students/" + student.id} className="person-cell"><Initials name={String(student.name)} /><span className={alertMeta ? "absence-alert-name" : undefined} title={alertMeta?.title}>{String(student.name)}</span></Link></td><td>{pct(rate)}</td><td>{pct(score)}</td><td>{issues.join(" and ")}</td>{analytics === "students" && renderStudentReport && <td><button type="button" className="text-link" onClick={() => setSelectedStudentId(student.id)}>View report</button></td>}</tr>;
          })}</tbody></table></div> : <Empty title="No threshold alerts" />;
        })()}</section>}
        {analytics === "students" && renderStudentReport && (() => {
          const perPage = 25;
          const totalStudents = analyticsStudents.length;
          const pageCount = Math.max(1, Math.ceil(totalStudents / perPage));
          const safePage = Math.min(studentPage, pageCount - 1);
          const visibleStudents = showAllStudents
            ? analyticsStudents
            : analyticsStudents.slice(safePage * perPage, safePage * perPage + perPage);
          const startIdx = totalStudents === 0 ? 0 : showAllStudents ? 1 : safePage * perPage + 1;
          const endIdx = showAllStudents ? totalStudents : Math.min(totalStudents, safePage * perPage + perPage);
          return (
            <section className="panel dashboard-panel sa-directory" style={{ marginTop: 16 }}>
              <div className="panel-head">
                <div className="panel-title-group">
                  <span className="feature-icon cobalt"><UsersRound size={19} /></span>
                  <div>
                    <h2>Student reports directory</h2>
                    <p>Click any student below to view their Day, Week, Month, or All-time complete report.</p>
                  </div>
                </div>
                <span className="sa-count-pill">{totalStudents} {totalStudents === 1 ? "student" : "students"}</span>
              </div>
              {totalStudents ? (
                <>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr><th>Student</th><th>Admission no.</th><th>Class &amp; batch</th><th>Attendance</th><th>Assessment</th><th>Status</th><th>Report</th></tr>
                      </thead>
                      <tbody>
                        {visibleStudents.map(student => {
                          const rosterLabel = student.batch_id
                            ? rowName(data, "batches", student.batch_id)
                            : student.class_id
                              ? rowName(data, "classes", student.class_id)
                              : "—";
                          const stuRecords = scoped.records.filter(r => String(r.student_id) === String(student.id));
                          const stuScores = scoped.scores.filter(r => String(r.student_id) === String(student.id));
                          const stuRate = attendance(stuRecords, settings).rate;
                          const stuScore = average(marks(data, stuScores));
                          const alert = absenceAlerts.get(String(student.id));
                          const alertMeta = alert ? formatAbsenceAlert(alert, filters.subjectId) : null;
                          return (
                            <tr key={student.id} className={alertMeta ? "absence-alert-row" : undefined}>
                              <td><span className="person-cell"><Initials name={String(student.name)} /><span className={alertMeta ? "absence-alert-name" : undefined} title={alertMeta?.title}>{String(student.name)}</span></span></td>
                              <td data-label="Admission no.">{String(student.admission_number ?? "—")}</td>
                              <td data-label="Class & batch">{rosterLabel}</td>
                              <td data-label="Attendance">{pct(stuRate)}</td>
                              <td data-label="Assessment">{pct(stuScore)}</td>
                              <td data-label="Status"><Status value={student.academic_status} /></td>
                              <td><button type="button" className="text-link" onClick={() => setSelectedStudentId(student.id)}>View report <ArrowUpRight size={14} /></button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {totalStudents > perPage && (
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12 }}>
                      <small style={{ color: "#64748b", fontSize: ".82rem" }}>
                        Showing {startIdx}–{endIdx} of {totalStudents} students
                      </small>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        {!showAllStudents && (
                          <>
                            <button type="button" className="button button-secondary" disabled={safePage === 0} onClick={() => setStudentPage(p => Math.max(0, p - 1))} style={{ minHeight: 34, padding: "4px 12px", fontSize: ".82rem" }}>
                              Previous
                            </button>
                            <span style={{ fontSize: ".82rem", color: "#475569", fontWeight: 600 }}>
                              Page {safePage + 1} of {pageCount}
                            </span>
                            <button type="button" className="button button-secondary" disabled={safePage >= pageCount - 1} onClick={() => setStudentPage(p => Math.min(pageCount - 1, p + 1))} style={{ minHeight: 34, padding: "4px 12px", fontSize: ".82rem" }}>
                              Next
                            </button>
                          </>
                        )}
                        <button type="button" className="button button-ghost" onClick={() => setShowAllStudents(prev => !prev)} style={{ minHeight: 34, padding: "4px 12px", fontSize: ".82rem" }}>
                          {showAllStudents ? `Show ${perPage} per page` : `Show all ${totalStudents}`}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : <Empty title="No matching students" />}
            </section>
          );
        })()}
        {role === "admin" && analytics !== "students" && (
          <section id="staff-assessments" className="panel dashboard-panel panel-accent-emerald" style={{ marginTop: 16 }}>
            <div className="panel-head" style={{ alignItems: "center" }}>
              <div className="panel-title-group">
                <span className="feature-icon emerald"><ClipboardCheck size={19} /></span>
                <div>
                  <h2>Daily staff assessment activity</h2>
                  <p>Assessments conducted by teaching staff, showing assessment types, subjects, and student evaluations</p>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <select
                  aria-label="Filter activity by staff"
                  value={activeStaffFilter}
                  onChange={e => setActiveStaffFilter(e.target.value)}
                  style={{ fontSize: "0.82rem", padding: "6px 28px 6px 12px" }}
                >
                  <option value="">All teaching staff</option>
                  {list(data, "staff")
                    .filter(s => s.active !== false)
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {String(s.name)}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {staffAssessments.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Staff member</th>
                      <th>Date</th>
                      <th>Assessment type</th>
                      <th>Title</th>
                      <th>Subject & Batch</th>
                      <th>Max / Pass marks</th>
                      <th>Evaluation status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffAssessments.slice(0, 15).map(a => {
                      const asgn = assignmentMap.get(String(a.staff_assignment_id));
                      const teacher = asgn ? staffMap.get(String(asgn.staff_id)) : undefined;
                      const scores = allScores.filter(s => s.assessment_id === a.id);
                      const evaluated = scores.filter(s => s.status === "evaluated" && s.draft !== true);
                      const avg = evaluated.length > 0 ? Math.round(evaluated.reduce((sum, s) => sum + Number(s.marks ?? 0), 0) / evaluated.length * 10) / 10 : null;

                      return (
                        <tr key={a.id}>
                          <td>
                            {teacher ? (
                              <Link href={base + "/staff/" + teacher.id} className="person-cell">
                                <Initials name={String(teacher.name)} />
                                <strong>{String(teacher.name)}</strong>
                              </Link>
                            ) : (
                              <span className="person-cell">
                                <Initials name="Staff" />
                                <strong>Assigned staff</strong>
                              </span>
                            )}
                          </td>
                          <td style={{ whiteSpace: "nowrap", fontSize: "0.82rem" }}>
                            {String(a.assessment_on)}
                          </td>
                          <td>{assessmentBadge(a.assessment_type)}</td>
                          <td>
                            <strong>{String(a.title)}</strong>
                          </td>
                          <td>
                            <span style={{ fontSize: "0.84rem", color: "#334155" }}>
                              {rowName(data, "subjects", asgn?.subject_id)} · <small style={{ color: "#64748b" }}>{rowName(data, "batches", asgn?.batch_id)}</small>
                            </span>
                          </td>
                          <td style={{ fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                            <strong>{String(a.max_marks)} marks</strong>
                            {a.pass_marks != null && <span style={{ color: "#64748b" }}> (Pass: {String(a.pass_marks)})</span>}
                          </td>
                          <td>
                            {evaluated.length > 0 ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.82rem", color: "#047857", fontWeight: 650 }}>
                                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#10b981" }} />
                                {evaluated.length} evaluated {avg !== null ? `(${avg} avg)` : ""}
                              </span>
                            ) : (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.82rem", color: "#b45309", fontWeight: 600 }}>
                                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#f59e0b" }} />
                                Scheduled / Awaiting marks
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No staff assessments recorded" text="When teaching staff plan or record assessments, they will appear here as daily activity." />
            )}
          </section>
        )}
        {role === "admin" && analytics !== "students" && <div className="dashboard-grid" style={{ marginTop: 14 }}><section className="panel dashboard-panel panel-accent-navy"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon navy"><BookOpen size={19} /></span><div><h2>Planned and actual syllabus</h2><p>Scheduled targets as of {filters.to ?? today}</p></div></div></div><div className="report-kpis"><div className="kpi-emerald"><span>Weighted actual</span><strong>{pct(syllabusProgress(data, scoped.progress, scoped.assignments))}</strong></div><div className="kpi-cobalt"><span>Planned target</span><strong>{pct(planned)}</strong></div><div className="kpi-amber"><span>Topics past target</span><strong>{delayed.length}</strong></div></div>{summaries[0] && <p className="syllabus-ai-note"><Sparkles size={14} style={{ display: "inline", marginRight: 6 }} />{summaries[0].summary}</p>}</section>
          <section className="panel dashboard-panel panel-accent-cobalt"><div className="panel-head"><div className="panel-title-group"><span className="feature-icon cobalt"><Mail size={19} /></span><div><h2>Staff messages</h2><p>Recent messages sent through the website</p></div></div><Link className="text-link panel-action-link" href={base + "/ai/communication"}>Open communication <ArrowUpRight size={14} /></Link></div>{staffMessages.length ? <div className="event-rows">{staffMessages.map(row => <div key={row.id}><span className="small-icon cobalt"><Mail size={16} /></span><div><strong>{String(row.title)}</strong><small>{String(row.staff_message_recipient_count)} {row.staff_message_recipient_count === 1 ? "recipient" : "recipients"}</small></div></div>)}</div> : <Empty title="No staff messages yet" />}</section></div>}
      </>
    )}
    {demo && <p className="demo-foot">Northview Academy is a fictional institution. All records in this workspace are demonstration data.</p>}
  </div>;
}
