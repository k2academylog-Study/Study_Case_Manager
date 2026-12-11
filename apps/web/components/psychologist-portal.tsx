"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ClipboardPlus,
  FileCheck2,
  HeartPulse,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import { stressDescriptor } from "@/lib/psychology";
import { AnimatedCard, AnimatedCounter } from "./motion";
import { Empty, Initials, PageHeading } from "./ui";

function PsychStat({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | string;
  icon: React.ComponentType<{ size?: number }>;
  tone: "cobalt" | "navy" | "crimson" | "blue";
}) {
  return (
    <AnimatedCard interactive>
      <div className={`stat-card tone-${tone}`}>
        <span className={`feature-icon ${tone}`}>
          <Icon size={20} />
        </span>
        <span className="stat-label">{label}</span>
        <strong>{typeof value === "number" ? <AnimatedCounter value={value} /> : value}</strong>
      </div>
    </AnimatedCard>
  );
}

export type PsychCommandRunner = (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;

export function resolveAssignedStudents(data: Data, psychologistId?: string | null, allowPreScopedRoster = true): Item[] {
  const allStudents = list(data, "students").filter(s => s.active !== false);
  const batches = list(data, "batches");
  const batchById = new Map(batches.map(b => [b.id, b]));
  const scopes = list(data, "psychologist_scope_assignments").filter(
    s => s.is_active !== false && (!psychologistId || s.psychologist_id === psychologistId)
  );
  const direct = list(data, "psychologist_student_assignments").filter(
    s => s.is_active !== false && (!psychologistId || s.psychologist_id === psychologistId)
  );
  if (!scopes.length && !direct.length) {
    // In live database mode, RLS already filters `students` to assigned caseload; fallback safely
    return allowPreScopedRoster ? allStudents : [];
  }
  const directIds = new Set(direct.map(d => d.student_id));
  const batchIds = new Set(scopes.map(s => s.batch_id).filter(Boolean));
  const classIds = new Set(scopes.filter(s => s.class_id && !s.batch_id).map(s => s.class_id));

  return allStudents.filter(st => {
    if (directIds.has(st.id)) return true;
    if (batchIds.has(st.batch_id)) return true;
    const b = batchById.get(String(st.batch_id ?? ""));
    if (b && classIds.has(b.class_id)) return true;
    return false;
  });
}

export function PsychologistDashboard({
  data,
  base,
  psychologistId,
  name,
}: {
  data: Data;
  base: string;
  psychologistId?: string | null;
  name: string;
}) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);
  const currentMonth = today.slice(0, 7);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const assignedIds = useMemo(() => new Set(students.map(s => s.id)), [students]);

  const assessments = useMemo(
    () =>
      list(data, "psychology_assessments")
        .filter(a => assignedIds.has(String(a.student_id ?? "")) && (!psychologistId || a.psychologist_id === psychologistId))
        .sort((a, b) => String(b.assessment_date ?? "").localeCompare(String(a.assessment_date ?? ""))),
    [data, assignedIds, psychologistId]
  );

  const stressRecords = useMemo(
    () =>
      list(data, "student_stress_assessments")
        .filter(s => assignedIds.has(String(s.student_id ?? "")) && (!psychologistId || s.psychologist_id === psychologistId))
        .sort((a, b) => String(b.assessment_date ?? "").localeCompare(String(a.assessment_date ?? ""))),
    [data, assignedIds, psychologistId]
  );

  const followups = useMemo(
    () =>
      list(data, "psychology_followups")
        .filter(f => assignedIds.has(String(f.student_id ?? "")) && (!psychologistId || f.psychologist_id === psychologistId))
        .sort((a, b) => String(a.scheduled_date ?? "").localeCompare(String(b.scheduled_date ?? ""))),
    [data, assignedIds, psychologistId]
  );

  const guidanceReports = useMemo(
    () =>
      list(data, "psychology_guidance_reports").filter(
        g => assignedIds.has(String(g.student_id ?? "")) && (!psychologistId || g.psychologist_id === psychologistId)
      ),
    [data, assignedIds, psychologistId]
  );

  const shares = useMemo(
    () =>
      list(data, "psychology_report_shares").filter(
        s => s.is_active && !s.revoked_at && s.recipient_type !== "psychologist_only" && (!psychologistId || s.psychologist_id === psychologistId)
      ),
    [data, psychologistId]
  );

  const assessedThisMonthIds = new Set(
    assessments
      .filter(a => String(a.assessment_month ?? "").startsWith(currentMonth) && a.status !== "draft")
      .map(a => String(a.student_id ?? ""))
  );

  const pendingAssessmentCount = Math.max(0, students.length - assessedThisMonthIds.size);
  const scheduledFollowups = followups.filter(f => f.status === "pending" || f.status === "rescheduled");

  const latestStressByStudent = useMemo(() => {
    const map = new Map<string, Item>();
    for (const r of stressRecords) {
      const sid = String(r.student_id ?? "");
      if (sid && !map.has(sid)) map.set(sid, r);
    }
    return map;
  }, [stressRecords]);

  const priorityStudents = students.filter(st => {
    const stStress = latestStressByStudent.get(st.id);
    const highStress = stStress?.stress_level != null && Number(stStress.stress_level) >= 4;
    const latestAssess = assessments.find(a => a.student_id === st.id && a.overall_monthly_rating != null);
    const needsSupportRating = latestAssess && Number(latestAssess.overall_monthly_rating) === 1;
    return highStress || needsSupportRating;
  });

  const sharedGuidanceIds = new Set(shares.filter(s => s.resource_type === "guidance_report").map(s => s.resource_id));
  const sharedGuidanceCount = guidanceReports.filter(
    g => (g.status === "published" || g.status === "updated") && sharedGuidanceIds.has(g.id)
  ).length;

  return (
    <div className="panel-stack">
      <PageHeading
        title={`Welcome, ${name}`}
        detail="Private psychologist counselling & student guidance workspace. Records created here remain strictly confidential unless you explicitly publish or share them."
      >
        <Link className="button button-secondary" href={base + "/psychology/students"}>
          <Users size={16} /> Select Student
        </Link>
        <Link className="button button-primary" href={base + "/psychology/assessment"}>
          <ClipboardPlus size={16} /> New Assessment
        </Link>
      </PageHeading>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderRadius: 10,
          background: "var(--cobalt-soft)",
          border: "1px solid var(--cobalt-line)",
          color: "var(--cobalt-dark)",
          fontSize: ".85rem",
        }}
      >
        <ShieldCheck size={18} style={{ flexShrink: 0 }} />
        <span>
          <strong>Confidentiality by default:</strong> Assessments, clinical notes, and stress logs are scoped to your assigned students and excluded from academic analytics, admin portals, and AI agents until explicitly shared.
        </span>
      </div>

      <section className="stats-grid" style={{ marginBottom: 0 }}>
        <PsychStat label="Total assigned students" value={students.length} icon={Users} tone="cobalt" />
        <PsychStat label="Assessed this month" value={assessedThisMonthIds.size} icon={CheckCircle2} tone="navy" />
        <PsychStat label="Pending assessment" value={pendingAssessmentCount} icon={ClipboardList} tone="crimson" />
        <PsychStat label="Follow-ups scheduled" value={scheduledFollowups.length} icon={CalendarClock} tone="blue" />
        <PsychStat label="Priority review" value={priorityStudents.length} icon={AlertTriangle} tone="crimson" />
        <PsychStat label="Guidance reports shared" value={sharedGuidanceCount} icon={FileCheck2} tone="cobalt" />
        <PsychStat label="Recent assessments" value={assessments.length} icon={HeartPulse} tone="blue" />
      </section>

      <div className="dashboard-grid">
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Recent Assessment Activity</h2>
              <p>Draft and completed behavioural observations</p>
            </div>
            <Link className="text-link" href={base + "/psychology/history"}>
              View history
            </Link>
          </div>
          {assessments.length ? (
            <div className="simple-list">
              {assessments.slice(0, 6).map(a => {
                const st = students.find(s => s.id === a.student_id);
                return (
                  <div className="simple-item" key={a.id}>
                    <div>
                      <strong>{String(st?.name ?? "Assigned student")}</strong>
                      <small>
                        {String(a.assessment_date)} · Month {String(a.assessment_month)} ·{" "}
                        <span style={{ textTransform: "capitalize", fontWeight: 700 }}>{String(a.status)}</span>
                      </small>
                    </div>
                    <Link
                      className="text-link"
                      href={`${base}/psychology/assessment?student=${a.student_id}&assessment=${a.id}`}
                    >
                      {a.status === "draft" ? "Resume draft" : "Open"}
                    </Link>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty title="No assessments recorded yet" text="Select an assigned student to start an assessment." />
          )}
        </section>

        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Upcoming Follow-ups</h2>
              <p>Scheduled counselling and check-in sessions</p>
            </div>
            <Link className="text-link" href={base + "/psychology/followups"}>
              Manage follow-ups
            </Link>
          </div>
          {scheduledFollowups.length ? (
            <div className="simple-list">
              {scheduledFollowups.slice(0, 6).map(f => {
                const st = students.find(s => s.id === f.student_id);
                return (
                  <div className="simple-item" key={f.id}>
                    <div>
                      <strong>{String(st?.name ?? "Assigned student")}</strong>
                      <small>
                        {String(f.scheduled_date)} {f.scheduled_time ? "· " + String(f.scheduled_time) : ""} — {String(f.purpose)}
                      </small>
                    </div>
                    <span className="tag" style={{ background: "#eff6ff", color: "#1d4ed8", textTransform: "capitalize" }}>
                      {String(f.status)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty title="No upcoming follow-ups" text="Schedule individual check-ins from Follow-up Management or Card 7." />
          )}
        </section>
      </div>

      <section className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Assigned Students Overview</h2>
            <p>Scoped to your institutional caseload ({students.length} students)</p>
          </div>
          <Link className="text-link" href={base + "/psychology/students"}>
            Full student selector &amp; filters
          </Link>
        </div>
        {students.length ? (
          <>
            <div className="desktop-table-only table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>ID</th>
                    <th>Class &amp; Batch</th>
                    <th>Last Assessed</th>
                    <th>Current Stress Level</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {students.slice(0, 12).map(st => {
                    const batch = list(data, "batches").find(b => b.id === st.batch_id);
                    const latest = assessments.find(a => a.student_id === st.id);
                    const stress = latestStressByStudent.get(st.id);
                    const desc = stressDescriptor(stress?.stress_level as number | undefined);
                    return (
                      <tr key={st.id}>
                        <td>
                          <span className="person-cell">
                            <Initials name={String(st.name)} />
                            {String(st.name)}
                          </span>
                        </td>
                        <td>{String(st.admission_number ?? "—")}</td>
                        <td>
                          {batch ? rowName(data, "classes", batch.class_id) + " · " + String(batch.name) : "—"}
                        </td>
                        <td>{latest ? String(latest.assessment_date) : "Not yet assessed"}</td>
                        <td>
                          {desc ? (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                padding: "2px 10px",
                                borderRadius: 999,
                                fontSize: ".75rem",
                                fontWeight: 700,
                                background: desc.bg,
                                color: desc.color,
                                border: `1px solid ${desc.border}`,
                              }}
                            >
                              <i style={{ width: 8, height: 8, borderRadius: "50%", background: desc.swatch }} />
                              Level {desc.value} · {desc.label}
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted)", fontSize: ".82rem" }}>Not Assessed</span>
                          )}
                        </td>
                        <td>
                          <div className="row-field">
                            <Link className="text-link" href={`${base}/psychology/assessment?student=${st.id}`}>
                              Create New Assessment
                            </Link>
                            <Link className="text-link" href={`${base}/psychology/stress?student=${st.id}`}>
                              Stress
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-only">
              {students.slice(0, 12).map(st => {
                const batch = list(data, "batches").find(b => b.id === st.batch_id);
                const latest = assessments.find(a => a.student_id === st.id);
                const stress = latestStressByStudent.get(st.id);
                const desc = stressDescriptor(stress?.stress_level as number | undefined);
                return (
                  <div key={st.id} className="mobile-record-card">
                    <div className="mobile-record-card-head">
                      <span className="person-cell">
                        <Initials name={String(st.name)} />
                        <div>
                          <strong>{String(st.name)}</strong>
                          <small style={{ display: "block", color: "var(--muted)" }}>
                            {String(st.admission_number ?? "—")}
                          </small>
                        </div>
                      </span>
                      {desc ? (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "3px 9px",
                            borderRadius: 999,
                            fontSize: ".73rem",
                            fontWeight: 700,
                            background: desc.bg,
                            color: desc.color,
                            border: `1px solid ${desc.border}`,
                          }}
                        >
                          <i style={{ width: 7, height: 7, borderRadius: "50%", background: desc.swatch }} />
                          L{desc.value} · {desc.label}
                        </span>
                      ) : (
                        <span className="tag">Not Assessed</span>
                      )}
                    </div>

                    <div className="mobile-record-card-meta">
                      <div>
                        <small>Class &amp; Batch</small>
                        <strong>{batch ? rowName(data, "classes", batch.class_id) + " · " + String(batch.name) : "—"}</strong>
                      </div>
                      <div>
                        <small>Last Assessed</small>
                        <strong>{latest ? String(latest.assessment_date) : "Not yet assessed"}</strong>
                      </div>
                    </div>

                    <div className="mobile-record-card-actions">
                      <Link className="button button-primary" href={`${base}/psychology/assessment?student=${st.id}`}>
                        New Assessment
                      </Link>
                      <Link className="button button-secondary" href={`${base}/psychology/stress?student=${st.id}`}>
                        Stress Log
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <Empty title="No students assigned yet" text="Ask an administrator to assign classes, batches, or students in Psychologist Management." />
        )}
      </section>
    </div>
  );
}

export function PsychologistStudentsPage({
  data,
  base,
  demo,
  psychologistId,
  initialStudentId,
}: {
  data: Data;
  base: string;
  demo: boolean;
  psychologistId?: string | null;
  initialStudentId?: string;
}) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const currentMonth = dateKey(new Date(), timezone).slice(0, 7);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const years = useMemo(() => list(data, "academic_years"), [data]);
  const classes = useMemo(() => {
    const all = list(data, "classes");
    return all;
  }, [data]);
  const batches = useMemo(() => list(data, "batches"), [data]);
  const assessments = useMemo(
    () =>
      list(data, "psychology_assessments")
        .filter(a => !psychologistId || a.psychologist_id === psychologistId)
        .sort((a, b) => String(b.assessment_date ?? "").localeCompare(String(a.assessment_date ?? ""))),
    [data, psychologistId]
  );
  const stressRecords = useMemo(
    () =>
      list(data, "student_stress_assessments")
        .filter(s => !psychologistId || s.psychologist_id === psychologistId)
        .sort((a, b) => String(b.assessment_date ?? "").localeCompare(String(a.assessment_date ?? ""))),
    [data, psychologistId]
  );
  const followups = useMemo(
    () =>
      list(data, "psychology_followups")
        .filter(f => !psychologistId || f.psychologist_id === psychologistId)
        .sort((a, b) => String(b.scheduled_date ?? "").localeCompare(String(a.scheduled_date ?? ""))),
    [data, psychologistId]
  );

  const [yearFilter, setYearFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [assessStatusFilter, setAssessStatusFilter] = useState<"all" | "assessed_month" | "pending" | "draft">("all");
  const [lastAssessFrom, setLastAssessFrom] = useState("");
  const [followupFilter, setFollowupFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState(initialStudentId || students[0]?.id || "");
  const [imgError, setImgError] = useState<Record<string, boolean>>({});

  const batchById = useMemo(() => new Map(batches.map(b => [b.id, b])), [batches]);

  const filteredStudents = useMemo(() => {
    return students.filter(st => {
      const batch = batchById.get(String(st.batch_id ?? ""));
      if (yearFilter && String(batch?.academic_year_id ?? "") !== yearFilter) return false;
      if (classFilter && String(batch?.class_id ?? "") !== classFilter) return false;
      if (batchFilter && st.batch_id !== batchFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = String(st.name ?? "").toLowerCase().includes(q);
        const matchId = String(st.admission_number ?? "").toLowerCase().includes(q);
        if (!matchName && !matchId) return false;
      }

      const stAssessments = assessments.filter(a => a.student_id === st.id);
      const latestCompleted = stAssessments.find(a => a.status !== "draft");
      const hasThisMonth = stAssessments.some(
        a => String(a.assessment_month ?? "") === currentMonth && a.status !== "draft"
      );
      const hasDraft = stAssessments.some(a => a.status === "draft");

      if (assessStatusFilter === "assessed_month" && !hasThisMonth) return false;
      if (assessStatusFilter === "pending" && hasThisMonth) return false;
      if (assessStatusFilter === "draft" && !hasDraft) return false;
      if (lastAssessFrom && (!latestCompleted || String(latestCompleted.assessment_date) < lastAssessFrom)) return false;

      const latestFollowup = followups.find(f => f.student_id === st.id);
      if (followupFilter === "none" && latestFollowup) return false;
      if (!["all", "none"].includes(followupFilter) && String(latestFollowup?.status ?? "") !== followupFilter) {
        return false;
      }

      return true;
    });
  }, [
    students,
    batchById,
    yearFilter,
    classFilter,
    batchFilter,
    searchQuery,
    assessments,
    currentMonth,
    assessStatusFilter,
    lastAssessFrom,
    followups,
    followupFilter,
  ]);

  const selectedStudent =
    students.find(s => s.id === selectedId) ?? filteredStudents[0] ?? null;

  const selectedBatch = selectedStudent ? batchById.get(String(selectedStudent.batch_id ?? "")) : undefined;
  const selectedAssessments = selectedStudent
    ? assessments.filter(a => a.student_id === selectedStudent.id)
    : [];
  const selectedLatestStress = selectedStudent
    ? stressRecords.find(s => s.student_id === selectedStudent.id)
    : undefined;
  const selectedFollowups = selectedStudent
    ? followups.filter(f => f.student_id === selectedStudent.id)
    : [];
  const stressDesc = stressDescriptor(selectedLatestStress?.stress_level as number | undefined);

  return (
    <div className="panel-stack">
      <PageHeading
        title="Student Selection"
        detail="Search and filter your assigned students (Class 6 to 12) to review profile details or start an assessment."
      >
        {selectedStudent && (
          <Link
            className="button button-primary"
            href={`${base}/psychology/assessment?student=${selectedStudent.id}`}
          >
            <ClipboardPlus size={16} /> Create New Assessment
          </Link>
        )}
      </PageHeading>

      <div className="panel padded-panel" style={{ display: "grid", gap: 12 }}>
        <div className="filter-bar" style={{ margin: 0 }}>
          <label className="search-field" style={{ flex: "1 1 250px" }}>
            <Search size={16} />
            <input
              aria-label="Search student name or ID"
              placeholder="Search by student name or student ID (e.g. SCM-1001)…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </label>
          <select aria-label="Filter by academic year" value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
            <option value="">All academic years</option>
            {years.map(y => (
              <option key={y.id} value={y.id}>
                {String(y.name)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by class"
            value={classFilter}
            onChange={e => {
              setClassFilter(e.target.value);
              setBatchFilter("");
            }}
          >
            <option value="">All classes (6th–12th)</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {String(c.name)}
              </option>
            ))}
          </select>
          <select aria-label="Filter by batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)}>
            <option value="">All batches</option>
            {batches
              .filter(b => !classFilter || b.class_id === classFilter)
              .map(b => (
                <option key={b.id} value={b.id}>
                  {rowName(data, "classes", b.class_id)} · {String(b.name)}
                </option>
              ))}
          </select>
        </div>

        <div className="filter-bar" style={{ margin: 0 }}>
          <select
            aria-label="Filter by assessment status"
            value={assessStatusFilter}
            onChange={e => setAssessStatusFilter(e.target.value as typeof assessStatusFilter)}
          >
            <option value="all">Assessment status: All</option>
            <option value="assessed_month">Assessed this month</option>
            <option value="pending">Pending this month</option>
            <option value="draft">Has draft assessment</option>
          </select>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: ".82rem" }}>
            <span>Assessed on/after:</span>
            <input type="date" value={lastAssessFrom} onChange={e => setLastAssessFrom(e.target.value)} />
          </label>
          <select aria-label="Filter by follow-up status" value={followupFilter} onChange={e => setFollowupFilter(e.target.value)}>
            <option value="all">Follow-up status: All</option>
            <option value="pending">Pending follow-up</option>
            <option value="rescheduled">Rescheduled</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="none">No follow-up recorded</option>
          </select>
        </div>
      </div>

      <div className="dashboard-grid" style={{ alignItems: "start" }}>
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Assigned Cohort ({filteredStudents.length})</h2>
              <p>Select a student to inspect details</p>
            </div>
          </div>
          {filteredStudents.length ? (
            <div className="simple-list" style={{ maxHeight: 540, overflowY: "auto" }}>
              {filteredStudents.map(st => {
                const batch = batchById.get(String(st.batch_id ?? ""));
                const latest = assessments.find(a => a.student_id === st.id);
                const active = selectedStudent?.id === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedId(st.id)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: active ? "2px solid var(--cobalt)" : "1px solid var(--line)",
                      background: active ? "var(--cobalt-soft)" : "#fff",
                    }}
                  >
                    <span className="person-cell">
                      <Initials name={String(st.name)} />
                      <span>
                        <strong style={{ display: "block", fontSize: ".9rem" }}>{String(st.name)}</strong>
                        <small style={{ color: "var(--muted)" }}>
                          {String(st.admission_number)} · {batch ? rowName(data, "classes", batch.class_id) + " · " + String(batch.name) : "—"}
                        </small>
                      </span>
                    </span>
                    <small style={{ color: active ? "var(--cobalt-dark)" : "var(--muted)", fontWeight: 600 }}>
                      {latest ? String(latest.assessment_date) : "New"}
                    </small>
                  </button>
                );
              })}
            </div>
          ) : (
            <Empty title="No matching assigned students" text="Adjust your search or filters." />
          )}
        </section>

        <section className="panel padded-panel">
          {selectedStudent ? (
            <div className="panel-stack" style={{ gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {!demo && !imgError[selectedStudent.id] ? (
                    <img
                      src={`/scm/api/files?type=student&id=${selectedStudent.id}`}
                      alt={String(selectedStudent.name)}
                      onError={() => setImgError(prev => ({ ...prev, [selectedStudent.id]: true }))}
                      style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover", border: "2px solid var(--cobalt-line)" }}
                    />
                  ) : (
                    <Initials name={String(selectedStudent.name)} />
                  )}
                  <div>
                    <h2 style={{ margin: 0 }}>{String(selectedStudent.name)}</h2>
                    <p style={{ margin: "2px 0 0", fontSize: ".86rem" }}>
                      Student ID: <strong>{String(selectedStudent.admission_number ?? "—")}</strong> ·{" "}
                      {selectedBatch
                        ? `${rowName(data, "classes", selectedBatch.class_id)} · ${String(selectedBatch.name)}`
                        : "—"}
                    </p>
                  </div>
                </div>
                <Link
                  className="button button-primary"
                  href={`${base}/psychology/assessment?student=${selectedStudent.id}`}
                >
                  <ClipboardPlus size={16} /> Create New Assessment
                </Link>
              </div>

              <div className="stats-grid-3">
                <div style={{ padding: "12px 14px", borderRadius: 12, background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)", border: "1px solid var(--cobalt-line)", borderLeft: "4px solid var(--cobalt)" }}>
                  <small style={{ color: "var(--cobalt-dark)", fontWeight: 700, display: "block", marginBottom: 4 }}>Last Assessment Date</small>
                  <strong style={{ color: "var(--navy)" }}>{selectedAssessments[0]?.assessment_date ? String(selectedAssessments[0].assessment_date) : "None yet"}</strong>
                </div>
                <div style={{ padding: "12px 14px", borderRadius: 12, background: stressDesc ? stressDesc.bg : "linear-gradient(145deg, #ffffff 0%, #fffbeb 100%)", border: `1px solid ${stressDesc ? stressDesc.border : "#fde68a"}`, borderLeft: `4px solid ${stressDesc ? stressDesc.color : "#f59e0b"}` }}>
                  <small style={{ color: stressDesc ? stressDesc.color : "#92400e", fontWeight: 700, display: "block", marginBottom: 4 }}>Current Stress Level</small>
                  {stressDesc ? (
                    <strong style={{ color: stressDesc.color }}>
                      Level {stressDesc.value} · {stressDesc.label}
                    </strong>
                  ) : (
                    <strong style={{ color: "#b45309" }}>Not Assessed</strong>
                  )}
                </div>
                <div style={{ padding: "12px 14px", borderRadius: 12, background: "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)", border: "1px solid #bfdbfe", borderLeft: "4px solid #2563eb" }}>
                  <small style={{ color: "#1e40af", fontWeight: 700, display: "block", marginBottom: 4 }}>Follow-up Status</small>
                  <strong style={{ textTransform: "capitalize", color: "#1d4ed8" }}>
                    {selectedFollowups[0]
                      ? `${String(selectedFollowups[0].status)} (${String(selectedFollowups[0].scheduled_date)})`
                      : "None scheduled"}
                  </strong>
                </div>
              </div>

              <div>
                <h3 style={{ fontSize: ".95rem", marginBottom: 8 }}>Assessment History ({selectedAssessments.length})</h3>
                {selectedAssessments.length ? (
                  <div className="simple-list">
                    {selectedAssessments.slice(0, 5).map(a => (
                      <div className="simple-item" key={a.id}>
                        <div>
                          <strong>
                            {String(a.assessment_date)} ({String(a.assessment_month)})
                          </strong>
                          <small>
                            Status: {String(a.status)} · Rev #{String(a.revision_number ?? 1)} · Overall Rating:{" "}
                            {a.overall_monthly_rating != null ? `${a.overall_monthly_rating} / 5` : "Not Assessed"}
                          </small>
                        </div>
                        <Link
                          className="text-link"
                          href={`${base}/psychology/assessment?student=${selectedStudent.id}&assessment=${a.id}`}
                        >
                          Open
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ fontSize: ".85rem" }}>No prior psychological assessments recorded for this student.</p>
                )}
              </div>

              <div className="row-field" style={{ flexWrap: "wrap", gap: 8 }}>
                <Link className="button button-secondary" href={`${base}/psychology/student-details?student=${selectedStudent.id}`}>
                  <ClipboardList size={15} /> Student Details
                </Link>
                <Link className="button button-secondary" href={`${base}/psychology/stress?student=${selectedStudent.id}`}>
                  <HeartPulse size={15} /> Stress Level Tracking
                </Link>
                <Link className="button button-secondary" href={`${base}/psychology/guidance?student=${selectedStudent.id}`}>
                  <FileCheck2 size={15} /> Create Guidance Report
                </Link>
                <Link className="button button-secondary" href={`${base}/psychology/followups?student=${selectedStudent.id}`}>
                  <CalendarClock size={15} /> Schedule Follow-up
                </Link>
              </div>
            </div>
          ) : (
            <Empty title="Select a student" text="Choose a student from the assigned cohort list." />
          )}
        </section>
      </div>
    </div>
  );
}

export function PsychologistProfilePage({ data, psychologistId, name }: { data: Data; psychologistId?: string | null; name: string }) {
  const profile = list(data, "psychologist_profiles").find(p => !psychologistId || p.id === psychologistId);
  const staffRow = profile ? list(data, "staff").find(s => s.id === profile.staff_id) : undefined;
  const students = resolveAssignedStudents(data, psychologistId);
  const scopes = list(data, "psychologist_scope_assignments").filter(s => s.is_active !== false);

  return (
    <div className="panel-stack">
      <PageHeading title="My Psychologist Profile" detail="Role details and assigned institutional caseload." />
      <section className="panel padded-panel">
        <div className="panel-head">
          <div className="person-cell">
            <Initials name={name} />
            <div>
              <h2>{String(staffRow?.name ?? name)}</h2>
              <p>{String(profile?.designation ?? "School Psychologist")}</p>
            </div>
          </div>
          <span className="tag" style={{ background: "#ecfdf5", color: "#047857" }}>
            <UserRound size={13} /> Active Psychologist Role
          </span>
        </div>
        <dl className="details-grid">
          <div>
            <dt>Email</dt>
            <dd>{String(staffRow?.email ?? "—")}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{String(staffRow?.phone ?? "—")}</dd>
          </div>
          <div>
            <dt>Qualification</dt>
            <dd>{String(profile?.qualification ?? staffRow?.qualifications ?? "—")}</dd>
          </div>
          <div>
            <dt>Designation</dt>
            <dd>{String(profile?.designation ?? "School Psychologist")}</dd>
          </div>
          <div>
            <dt>Assigned Students</dt>
            <dd>{students.length} students</dd>
          </div>
          <div>
            <dt>Assigned Scope Entries</dt>
            <dd>{scopes.length} class/batch scopes</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
