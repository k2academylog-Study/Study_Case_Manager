"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import {
  Calendar as CalendarIcon,
  ClipboardPlus,
  HeartPulse,
  History,
  List as ListIcon,
  Plus,
  ShieldAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { useClientReducedMotion } from "./motion";
import { dateKey } from "@/lib/metrics";
import {
  MONTHLY_RATING_AREAS,
  PSYCHOLOGY_SECTIONS,
  RECIPIENT_TYPES,
  STRESS_LEVEL_SCALE,
  STRESS_SOURCES,
  stressDescriptor,
} from "@/lib/psychology";
import { resolveAssignedStudents, type PsychCommandRunner } from "./psychologist-portal";
import { Modal } from "./records";
import { Empty, Notice, PageHeading } from "./ui";

export function StressLevelTrackingPage({
  data,
  base,
  psychologistId,
  initialStudentId,
  runPsych,
}: {
  data: Data;
  base: string;
  psychologistId?: string | null;
  initialStudentId?: string;
  runPsych: PsychCommandRunner;
}) {
  const router = useRouter();
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const [studentId, setStudentId] = useState(initialStudentId || students[0]?.id || "");
  const [stressLevel, setStressLevel] = useState<number | null>(3);
  const [assessmentDate, setAssessmentDate] = useState(today);
  const [source, setSource] = useState("psychologist_observation");
  const [confidentialNotes, setConfidentialNotes] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [visibility, setVisibility] = useState<"psychologist_only" | "admin" | "staff" | "specific_staff" | "admin_and_staff">("psychologist_only");
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [includeTrend, setIncludeTrend] = useState(false);
  const [shareStudent, setShareStudent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  const selectedStudent = students.find(s => s.id === studentId);
  const authorisedTeachers = useMemo(() => {
    if (!selectedStudent) return [];
    const batchId = selectedStudent.batch_id;
    const teacherIds = new Set(
      list(data, "staff_assignments")
        .filter(a => a.active !== false && a.batch_id === batchId)
        .map(a => a.staff_id)
    );
    return list(data, "staff").filter(st => st.active !== false && teacherIds.has(st.id));
  }, [data, selectedStudent]);

  const history = useMemo(
    () =>
      list(data, "student_stress_assessments")
        .filter(s => s.student_id === studentId && (!psychologistId || s.psychologist_id === psychologistId))
        .sort((a, b) => String(a.assessment_date).localeCompare(String(b.assessment_date))),
    [data, studentId, psychologistId]
  );

  const chartSeries = history
    .filter(h => h.stress_level != null)
    .map(h => ({
      date: String(h.assessment_date),
      stress: Number(h.stress_level),
      label: stressDescriptor(Number(h.stress_level))?.label ?? "",
    }));

  async function submitStress(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !studentId) return;
    setNotice({});
    if (visibility === "specific_staff" && selectedStaffIds.length === 0) {
      setNotice({ error: "Select at least one authorised staff member assigned to this student." });
      return;
    }
    setBusy(true);
    try {
      await runPsych({
        operation: "save-stress",
        payload: {
          student_id: studentId,
          stress_level: stressLevel,
          assessment_date: assessmentDate,
          observation_source: source,
          confidential_notes: confidentialNotes.trim() || null,
          next_review_date: nextReviewDate || null,
          visibility,
          recipient_staff_ids: visibility === "specific_staff" ? selectedStaffIds : [],
          include_stress_trend: visibility !== "psychologist_only" && includeTrend,
          share_with_student: visibility !== "psychologist_only" && shareStudent,
        },
      });
      setConfidentialNotes("");
      setNotice({
        success:
          visibility === "psychologist_only"
            ? "New historical stress record saved privately (Psychologist Only)."
            : "New historical stress record saved with explicit sharing permission applied.",
      });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-stack">
      <PageHeading
        title="Student Stress Level Tracking"
        detail="Record chronological student stress observations independently of monthly progress scores. Every update appends to history."
      >
        {studentId && (
          <Link className="button button-secondary" href={`${base}/psychology/assessment?student=${studentId}`}>
            <ClipboardPlus size={16} /> Assessment Form
          </Link>
        )}
      </PageHeading>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderRadius: 10,
          background: "#fffbeb",
          border: "1px solid #fde68a",
          color: "#92400e",
          fontSize: ".84rem",
        }}
      >
        <ShieldAlert size={18} style={{ flexShrink: 0 }} />
        <span>
          <strong>Distinct scale &amp; non-diagnostic safeguard:</strong> Level 5 here means <em>Very high stress</em> (unlike Monthly Assessment ratings where 5 = Very good progress). Stress ratings are professional/student-reported indicators, never clinical diagnoses or automated alerts.
        </span>
      </div>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      <section className="panel padded-panel">
        <form onSubmit={submitStress} className="panel-stack" style={{ gap: 14 }}>
          <div className="form-grid">
            <label>
              <span>Assigned Student *</span>
              <select value={studentId} onChange={e => setStudentId(e.target.value)}>
                {students.map(st => (
                  <option key={st.id} value={st.id}>
                    {String(st.name)} ({String(st.admission_number)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Assessment Date *</span>
              <input type="date" value={assessmentDate} onChange={e => setAssessmentDate(e.target.value)} required />
            </label>
            <label>
              <span>Stress Observation Source *</span>
              <select value={source} onChange={e => setSource(e.target.value)}>
                {STRESS_SOURCES.map(src => (
                  <option key={src.value} value={src.value}>
                    {src.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Next Review Date</span>
              <input type="date" value={nextReviewDate} onChange={e => setNextReviewDate(e.target.value)} />
            </label>
          </div>

          {/* Interactive 5-level Stress Selector + Not Assessed */}
          <div style={{ display: "grid", gap: 8 }}>
            <strong style={{ fontSize: ".9rem" }}>Observed / Reported Stress Level (1–5)</strong>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: 8 }}>
              {STRESS_LEVEL_SCALE.map(item => {
                const selected = stressLevel === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    className="psych-option-card"
                    data-selected={selected ? "true" : "false"}
                    onClick={() => setStressLevel(item.value)}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 4,
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: selected ? `2px solid ${item.swatch}` : `1px solid ${item.border}`,
                      background: selected ? item.bg : "#fff",
                      textAlign: "left",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 800, color: item.color, fontSize: ".9rem" }}>
                      <i style={{ width: 10, height: 10, borderRadius: "50%", background: item.swatch }} />
                      Level {item.value}
                    </span>
                    <span style={{ fontSize: ".8rem", fontWeight: 600, color: "#1e293b" }}>{item.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setStressLevel(null)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  justifyContent: "center",
                  gap: 4,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: stressLevel === null ? "2px solid #475569" : "1px solid #cbd5e1",
                  background: stressLevel === null ? "#f1f5f9" : "#fff",
                }}
              >
                <strong style={{ fontSize: ".88rem", color: "#334155" }}>Not Assessed</strong>
                <span style={{ fontSize: ".76rem", color: "#64748b" }}>Insufficient information</span>
              </button>
            </div>
          </div>

          <label style={{ display: "grid", gap: 6 }}>
            <span>Optional Confidential Stress Notes (strictly private — never shared in Admin/Staff/Student views)</span>
            <textarea
              rows={3}
              value={confidentialNotes}
              onChange={e => setConfidentialNotes(e.target.value)}
              placeholder="Private contextual triggers or counselling reflections…"
            />
          </label>

          {/* Stress Sharing Permissions */}
          <div style={{ padding: 14, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)", display: "grid", gap: 10 }}>
            <strong style={{ fontSize: ".88rem" }}>Stress-Level Sharing Permission (default: Psychologist Only)</strong>
            <div className="form-grid">
              <label>
                <span>Visibility Scope</span>
                <select value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)}>
                  {RECIPIENT_TYPES.map(rt => (
                    <option key={rt.value} value={rt.value}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </label>
              {visibility !== "psychologist_only" && (
                <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 6 }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
                    <input type="checkbox" checked={includeTrend} onChange={e => setIncludeTrend(e.target.checked)} />
                    <span>Also share chronological stress trend chart</span>
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
                    <input type="checkbox" checked={shareStudent} onChange={e => setShareStudent(e.target.checked)} />
                    <span>Approve student-facing visibility (only if appropriate)</span>
                  </label>
                </div>
              )}
            </div>

            {visibility === "specific_staff" && (
              <div>
                <small style={{ display: "block", marginBottom: 6, color: "var(--muted)" }}>
                  Only teaching staff assigned to this student&apos;s batch are eligible:
                </small>
                {authorisedTeachers.length ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {authorisedTeachers.map(t => {
                      const checked = selectedStaffIds.includes(t.id);
                      return (
                        <label
                          key={t.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "5px 10px",
                            borderRadius: 8,
                            background: checked ? "var(--cobalt-tint)" : "#fff",
                            border: `1px solid ${checked ? "var(--cobalt)" : "var(--line)"}`,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedStaffIds(prev =>
                                prev.includes(t.id) ? prev.filter(id => id !== t.id) : [...prev, t.id]
                              )
                            }
                          />
                          {String(t.name)}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <small style={{ color: "#b45309" }}>No teaching staff currently assigned to this student&apos;s batch.</small>
                )}
              </div>
            )}
          </div>

          <div className="form-actions" style={{ marginTop: 0 }}>
            <button type="submit" className="button button-primary" disabled={busy}>
              <HeartPulse size={16} /> {busy ? "Recording…" : "Record Stress Assessment"}
            </button>
          </div>
        </form>
      </section>

      {/* Chronological Stress Chart & History */}
      <div className="dashboard-grid">
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Chronological Stress Trend</h2>
              <p>{selectedStudent ? String(selectedStudent.name) : "Selected student"} (1 = Very low … 5 = Very high)</p>
            </div>
          </div>
          {chartSeries.length ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={230} minWidth={0}>
                <AreaChart data={chartSeries} margin={{ left: -16, right: 12, top: 10 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={value => [`Level ${value} · ${stressDescriptor(Number(value))?.label ?? ""}`, "Stress"]} />
                  <Area dataKey="stress" stroke="#ea580c" fill="#ffedd5" type="monotone" strokeWidth={2.5} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty title="No numeric stress points yet" text="Recorded levels 1–5 will appear chronologically here." />
          )}
        </section>

        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Stress Assessment History ({history.length})</h2>
              <p>Immutable chronological records (newest first)</p>
            </div>
          </div>
          {history.length ? (
            <div className="simple-list" style={{ maxHeight: 280, overflowY: "auto" }}>
              {[...history].reverse().map(item => {
                const desc = stressDescriptor(item.stress_level as number | undefined);
                return (
                  <div className="simple-item" key={item.id}>
                    <div>
                      <strong>
                        {String(item.assessment_date)} —{" "}
                        {desc ? (
                          <span style={{ color: desc.color }}>
                            Level {desc.value}: {desc.label}
                          </span>
                        ) : (
                          "Not Assessed"
                        )}
                      </strong>
                      <small>
                        Source: {String(item.observation_source).replaceAll("_", " ")}
                        {item.next_review_date ? ` · Next review: ${String(item.next_review_date)}` : ""}
                      </small>
                      {Boolean(item.confidential_notes) && (
                        <small style={{ display: "block", color: "#475569", marginTop: 2 }}>
                          Private note: {String(item.confidential_notes)}
                        </small>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty title="No stress records yet" text="Use the selector above to record a baseline check-in." />
          )}
        </section>
      </div>
    </div>
  );
}

export function AssessmentHistoryPage({
  data,
  base,
  psychologistId,
  initialStudentId,
}: {
  data: Data;
  base: string;
  psychologistId?: string | null;
  initialStudentId?: string;
}) {
  const reduced = useClientReducedMotion();
  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const [studentId, setStudentId] = useState(initialStudentId || students[0]?.id || "");
  const [yearFilter, setYearFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [compareLeftId, setCompareLeftId] = useState("");
  const [compareRightId, setCompareRightId] = useState("");

  const studentAssessments = useMemo(() => {
    return list(data, "psychology_assessments")
      .filter(a => a.student_id === studentId && (!psychologistId || a.psychologist_id === psychologistId))
      .filter(a => !yearFilter || String(a.assessment_month ?? "").startsWith(yearFilter))
      .filter(a => !monthFilter || String(a.assessment_month ?? "").endsWith("-" + monthFilter))
      .sort((a, b) => String(a.assessment_date).localeCompare(String(b.assessment_date)));
  }, [data, studentId, psychologistId, yearFilter, monthFilter]);

  const sections = list(data, "psychology_assessment_sections");
  const ratings = list(data, "psychology_monthly_ratings");
  const followups = list(data, "psychology_followups").filter(f => f.student_id === studentId);
  const guidance = list(data, "psychology_guidance_reports").filter(g => g.student_id === studentId);
  const stressRecords = list(data, "student_stress_assessments")
    .filter(s => s.student_id === studentId)
    .sort((a, b) => String(a.assessment_date).localeCompare(String(b.assessment_date)));

  const monthlySeries = useMemo(() => {
    return studentAssessments
      .filter(a => a.status !== "draft")
      .map(a => {
        const aRatings = ratings.filter(r => r.assessment_id === a.id);
        const point: Record<string, string | number | null> = {
          month: String(a.assessment_month),
          overall: a.overall_monthly_rating != null ? Number(a.overall_monthly_rating) : null,
        };
        for (const area of MONTHLY_RATING_AREAS) {
          const match = aRatings.find(r => r.assessment_area === area.key);
          point[area.key] = match?.rating != null ? Number(match.rating) : null;
        }
        return point;
      });
  }, [studentAssessments, ratings]);

  const stressSeries = stressRecords
    .filter(s => s.stress_level != null)
    .map(s => ({ date: String(s.assessment_date), stress: Number(s.stress_level) }));

  const rightAssessment =
    studentAssessments.find(a => a.id === compareRightId) ?? studentAssessments[studentAssessments.length - 1];
  const leftAssessment =
    studentAssessments.find(a => a.id === compareLeftId) ??
    (studentAssessments.length > 1 ? studentAssessments[studentAssessments.length - 2] : undefined);

  const years = Array.from(
    new Set(list(data, "psychology_assessments").map(a => String(a.assessment_month ?? "").slice(0, 4)).filter(Boolean))
  ).sort();

  return (
    <div className="panel-stack">
      <PageHeading
        title="Assessment History & Monthly Progress"
        detail="Review chronological evaluations, compare previous and current observations, and inspect separated progress vs stress trends."
      >
        {studentId && (
          <Link className="button button-primary" href={`${base}/psychology/assessment?student=${studentId}`}>
            <ClipboardPlus size={16} /> New Assessment
          </Link>
        )}
      </PageHeading>

      <div className="filter-bar">
        <select aria-label="Select student" value={studentId} onChange={e => setStudentId(e.target.value)}>
          {students.map(st => (
            <option key={st.id} value={st.id}>
              {String(st.name)} ({String(st.admission_number)})
            </option>
          ))}
        </select>
        <select aria-label="Filter year" value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
          <option value="">All years</option>
          {years.map(y => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select aria-label="Filter month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)}>
          <option value="">All months</option>
          {["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(m => (
            <option key={m} value={m}>
              Month {m}
            </option>
          ))}
        </select>
      </div>

      {/* Assessment Chronological Table */}
      <section className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Recorded Assessments ({studentAssessments.length})</h2>
            <p>Update or create auditable revisions while retaining prior observations</p>
          </div>
        </div>
        {studentAssessments.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Month</th>
                  <th>Status</th>
                  <th>Revision</th>
                  <th>Overall Rating (1–5)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...studentAssessments].reverse().map(a => (
                  <tr key={a.id}>
                    <td>{String(a.assessment_date)}</td>
                    <td>{String(a.assessment_month)}</td>
                    <td style={{ textTransform: "capitalize", fontWeight: 700 }}>{String(a.status)}</td>
                    <td>#{String(a.revision_number ?? 1)}</td>
                    <td>{a.overall_monthly_rating != null ? `${a.overall_monthly_rating} / 5` : "Not Assessed"}</td>
                    <td>
                      <div className="row-field">
                        <Link className="text-link" href={`${base}/psychology/assessment?student=${studentId}&assessment=${a.id}`}>
                          {a.status === "draft" ? "Resume Draft" : "Revise / Open"}
                        </Link>
                        <Link className="text-link" href={`${base}/psychology/guidance?student=${studentId}&assessment=${a.id}`}>
                          Guidance Report
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No assessments for selected filters" text="Record an assessment to start tracking progress." />
        )}
      </section>

      {/* Side-by-Side Comparison */}
      {leftAssessment && rightAssessment && leftAssessment.id !== rightAssessment.id && (
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Compare Previous vs Current Observations</h2>
              <p>Side-by-side comparison across sections and ratings</p>
            </div>
            <div className="row-field">
              <select value={leftAssessment.id} onChange={e => setCompareLeftId(e.target.value)} aria-label="Previous assessment">
                {studentAssessments.map(a => (
                  <option key={a.id} value={a.id}>
                    Prev: {String(a.assessment_date)} ({String(a.assessment_month)})
                  </option>
                ))}
              </select>
              <select value={rightAssessment.id} onChange={e => setCompareRightId(e.target.value)} aria-label="Current assessment">
                {studentAssessments.map(a => (
                  <option key={a.id} value={a.id}>
                    Curr: {String(a.assessment_date)} ({String(a.assessment_month)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Section</th>
                  <th>Previous ({String(leftAssessment.assessment_date)})</th>
                  <th>Current ({String(rightAssessment.assessment_date)})</th>
                </tr>
              </thead>
              <tbody>
                {PSYCHOLOGY_SECTIONS.map(sec => {
                  const prevSec = sections.find(s => s.assessment_id === leftAssessment.id && s.section_key === sec.key);
                  const currSec = sections.find(s => s.assessment_id === rightAssessment.id && s.section_key === sec.key);
                  const prevObs = Array.isArray(prevSec?.selected_observations) ? prevSec.selected_observations : [];
                  const currObs = Array.isArray(currSec?.selected_observations) ? currSec.selected_observations : [];
                  return (
                    <tr key={sec.key}>
                      <td><strong>{sec.title}</strong></td>
                      <td>
                        <div>{prevObs.length ? prevObs.join(", ") : "—"}</div>
                        {Boolean(prevSec?.manual_notes) && <small style={{ color: "var(--muted)" }}>{String(prevSec?.manual_notes)}</small>}
                      </td>
                      <td>
                        <div>{currObs.length ? currObs.join(", ") : "—"}</div>
                        {Boolean(currSec?.manual_notes) && <small style={{ color: "var(--muted)" }}>{String(currSec?.manual_notes)}</small>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Charts: Separate Positive Development Areas & Stress History */}
      <section className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Monthly Progress &amp; Separate Stress-Level Charts</h2>
            <p>Each developmental area is charted on its 1–5 positive progress scale; stress history stays strictly separate.</p>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 14 }}>
          <div className="panel" style={{ padding: 14 }}>
            <h3 style={{ fontSize: ".92rem", marginBottom: 6 }}>Monthly Assessment Ratings (Overall)</h3>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={190} minWidth={0}>
                <LineChart data={monthlySeries}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                  <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="overall" stroke="var(--cobalt)" strokeWidth={2.5} connectNulls isAnimationActive={!reduced} animationDuration={360} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {MONTHLY_RATING_AREAS.slice(0, 6).map((area, idx) => {
            const colors = ["#2563eb", "#059669", "#0891b2", "var(--cobalt-dark)", "#d97706", "var(--cobalt)"];
            return (
              <div className="panel" style={{ padding: 14 }} key={area.key}>
                <h3 style={{ fontSize: ".92rem", marginBottom: 6 }}>{area.label}</h3>
                <div className="chart-wrap">
                  <ResponsiveContainer width="100%" height={190} minWidth={0}>
                    <LineChart data={monthlySeries}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                      <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey={area.key} stroke={colors[idx % colors.length]} strokeWidth={2.2} connectNulls isAnimationActive={!reduced} animationDuration={360} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}

          <div className="panel" style={{ padding: 14, borderColor: "#fdba74" }}>
            <h3 style={{ fontSize: ".92rem", marginBottom: 6, color: "#c2410c" }}>
              Stress-Level History (Separate Scale: 5 = Very High Stress)
            </h3>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={190} minWidth={0}>
                <AreaChart data={stressSeries}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="stress" stroke="#ea580c" fill="#ffedd5" strokeWidth={2.2} isAnimationActive={!reduced} animationDuration={360} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="panel padded-panel">
          <div className="panel-head">
            <h2>Follow-up Progress ({followups.length})</h2>
          </div>
          {followups.length ? (
            <div className="simple-list">
              {followups.map(f => (
                <div className="simple-item" key={f.id}>
                  <div>
                    <strong>{String(f.scheduled_date)} · {String(f.purpose)}</strong>
                    <small>{f.progress_notes ? String(f.progress_notes) : "No progress notes recorded."}</small>
                  </div>
                  <span className="tag" style={{ textTransform: "capitalize" }}>{String(f.status)}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No follow-ups recorded" text="Follow-ups linked to this student will appear here." />
          )}
        </section>

        <section className="panel padded-panel">
          <div className="panel-head">
            <h2>Previously Created Guidance Reports ({guidance.length})</h2>
          </div>
          {guidance.length ? (
            <div className="simple-list">
              {guidance.map(g => (
                <div className="simple-item" key={g.id}>
                  <div>
                    <strong>{String(g.report_title)}</strong>
                    <small>{String(g.report_date)} · Status: {String(g.status)}</small>
                  </div>
                  <Link className="text-link" href={`${base}/psychology/guidance?student=${studentId}&report=${g.id}`}>
                    Manage
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No guidance reports yet" text="Create a selective Guidance Report whenever sharing is appropriate." />
          )}
        </section>
      </div>
    </div>
  );
}

export function FollowupManagementPage({
  data,
  psychologistId,
  initialStudentId,
  runPsych,
}: {
  data: Data;
  psychologistId?: string | null;
  initialStudentId?: string;
  runPsych: PsychCommandRunner;
}) {
  const router = useRouter();
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const followups = useMemo(
    () =>
      list(data, "psychology_followups")
        .filter(f => !psychologistId || f.psychologist_id === psychologistId)
        .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date))),
    [data, psychologistId]
  );

  const assessments = list(data, "psychology_assessments");
  const guidanceReports = list(data, "psychology_guidance_reports");

  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [parentFollowupId, setParentFollowupId] = useState<string | null>(null);

  const [studentId, setStudentId] = useState(initialStudentId || students[0]?.id || "");
  const [scheduledDate, setScheduledDate] = useState(today);
  const [scheduledTime, setScheduledTime] = useState("11:00");
  const [purpose, setPurpose] = useState("");
  const [progressNotes, setProgressNotes] = useState("");
  const [confidentialNotes, setConfidentialNotes] = useState("");
  const [status, setStatus] = useState<"pending" | "completed" | "rescheduled" | "cancelled">("pending");
  const [assessmentId, setAssessmentId] = useState("");
  const [guidanceReportId, setGuidanceReportId] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  function openNew(forStudentId?: string, parentId?: string) {
    setEditing(null);
    setParentFollowupId(parentId ?? null);
    setStudentId(forStudentId || initialStudentId || students[0]?.id || "");
    setScheduledDate(today);
    setScheduledTime("11:00");
    setPurpose("");
    setProgressNotes("");
    setConfidentialNotes("");
    setStatus("pending");
    setAssessmentId("");
    setGuidanceReportId("");
    setModalOpen(true);
  }

  function openEdit(item: Item) {
    setEditing(item);
    setParentFollowupId((item.parent_followup_id as string | null) ?? null);
    setStudentId(String(item.student_id));
    setScheduledDate(String(item.scheduled_date));
    setScheduledTime(String(item.scheduled_time ?? "11:00"));
    setPurpose(String(item.purpose ?? ""));
    setProgressNotes(String(item.progress_notes ?? ""));
    setConfidentialNotes(String(item.confidential_notes ?? ""));
    setStatus((item.status as typeof status) ?? "pending");
    setAssessmentId(String(item.assessment_id ?? ""));
    setGuidanceReportId(String(item.guidance_report_id ?? ""));
    setModalOpen(true);
  }

  async function saveFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !studentId || !purpose.trim()) return;
    setBusy(true);
    setNotice({});
    try {
      await runPsych({
        operation: "save-followup",
        payload: {
          id: editing?.id ?? crypto.randomUUID(),
          student_id: studentId,
          assessment_id: assessmentId || null,
          guidance_report_id: guidanceReportId || null,
          parent_followup_id: parentFollowupId,
          scheduled_date: scheduledDate,
          scheduled_time: scheduledTime || null,
          purpose: purpose.trim(),
          progress_notes: progressNotes.trim() || null,
          confidential_notes: confidentialNotes.trim() || null,
          status,
        },
      });
      setModalOpen(false);
      setNotice({ success: "Follow-up saved privately inside the Psychologist Portal." });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const visibleFollowups = followups.filter(f => statusFilter === "all" || f.status === statusFilter);
  const calendarEvents = visibleFollowups.map(f => {
    const st = students.find(s => s.id === f.student_id);
    return {
      id: f.id,
      title: `${String(st?.name ?? "Student")} (${String(f.status)})`,
      start: f.scheduled_time ? `${String(f.scheduled_date)}T${String(f.scheduled_time).slice(0, 5)}:00` : String(f.scheduled_date),
      backgroundColor: f.status === "completed" ? "#059669" : f.status === "cancelled" ? "#64748b" : "var(--cobalt)",
      borderColor: "transparent",
    };
  });

  return (
    <div className="panel-stack">
      <PageHeading
        title="Follow-up Management"
        detail="Schedule counselling follow-ups, update session outcomes, and review your private calendar. Private follow-up reasons never appear on the general Academic Calendar."
      >
        <button type="button" className="button button-primary" onClick={() => openNew()}>
          <Plus size={16} /> Schedule Follow-up
        </button>
      </PageHeading>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      <div className="filter-bar" style={{ justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className={viewMode === "list" ? "button button-primary" : "button button-secondary"}
            onClick={() => setViewMode("list")}
          >
            <ListIcon size={15} /> List View
          </button>
          <button
            type="button"
            className={viewMode === "calendar" ? "button button-primary" : "button button-secondary"}
            onClick={() => setViewMode("calendar")}
          >
            <CalendarIcon size={15} /> Calendar View
          </button>
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter follow-up status">
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="rescheduled">Rescheduled</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {viewMode === "calendar" ? (
        <section className="panel padded-panel">
          <FullCalendar
            plugins={[dayGridPlugin, timeGridPlugin]}
            initialView="dayGridMonth"
            headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek" }}
            events={calendarEvents}
            height="auto"
            eventClick={info => {
              const found = followups.find(f => f.id === info.event.id);
              if (found) openEdit(found);
            }}
          />
        </section>
      ) : (
        <section className="panel record-list">
          {visibleFollowups.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Date &amp; Time</th>
                    <th>Purpose &amp; Progress</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFollowups.map(f => {
                    const st = students.find(s => s.id === f.student_id);
                    return (
                      <tr key={f.id}>
                        <td>
                          <strong>{String(st?.name ?? rowName(data, "students", f.student_id))}</strong>
                        </td>
                        <td>
                          {String(f.scheduled_date)} {f.scheduled_time ? `· ${String(f.scheduled_time).slice(0, 5)}` : ""}
                        </td>
                        <td>
                          <div>{String(f.purpose)}</div>
                          {Boolean(f.progress_notes) && <small style={{ color: "var(--muted)" }}>{String(f.progress_notes)}</small>}
                        </td>
                        <td>
                          <span className="tag" style={{ textTransform: "capitalize" }}>
                            {String(f.status)}
                          </span>
                        </td>
                        <td>
                          <div className="row-field">
                            <button type="button" className="text-link" onClick={() => openEdit(f)}>
                              Edit / Update
                            </button>
                            <button
                              type="button"
                              className="text-link"
                              onClick={() => openNew(String(f.student_id), f.id)}
                            >
                              Subsequent follow-up
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No follow-ups match this filter" text="Click Schedule Follow-up to book a session." />
          )}
        </section>
      )}

      {modalOpen && (
        <Modal title={editing ? "Update Follow-up Session" : "Schedule Follow-up"} close={() => setModalOpen(false)}>
          <form onSubmit={saveFollowup} className="record-form">
            <div className="form-grid">
              <label>
                <span>Student *</span>
                <select value={studentId} onChange={e => setStudentId(e.target.value)} disabled={Boolean(editing)}>
                  {students.map(st => (
                    <option key={st.id} value={st.id}>
                      {String(st.name)} ({String(st.admission_number)})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Status *</span>
                <select value={status} onChange={e => setStatus(e.target.value as typeof status)}>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="rescheduled">Rescheduled</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
              <label>
                <span>Date *</span>
                <input type="date" value={scheduledDate} onChange={e => setScheduledDate(e.target.value)} required />
              </label>
              <label>
                <span>Time</span>
                <input type="time" value={scheduledTime} onChange={e => setScheduledTime(e.target.value)} />
              </label>
              <label style={{ gridColumn: "1 / -1" }}>
                <span>Follow-up Purpose *</span>
                <input value={purpose} onChange={e => setPurpose(e.target.value)} required />
              </label>
              <label>
                <span>Link Assessment (optional)</span>
                <select value={assessmentId} onChange={e => setAssessmentId(e.target.value)}>
                  <option value="">None</option>
                  {assessments
                    .filter(a => a.student_id === studentId)
                    .map(a => (
                      <option key={a.id} value={a.id}>
                        {String(a.assessment_date)} ({String(a.assessment_month)})
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <span>Link Guidance Report (optional)</span>
                <select value={guidanceReportId} onChange={e => setGuidanceReportId(e.target.value)}>
                  <option value="">None</option>
                  {guidanceReports
                    .filter(g => g.student_id === studentId)
                    .map(g => (
                      <option key={g.id} value={g.id}>
                        {String(g.report_title)} ({String(g.report_date)})
                      </option>
                    ))}
                </select>
              </label>
              <label style={{ gridColumn: "1 / -1" }}>
                <span>Progress Notes</span>
                <textarea rows={3} value={progressNotes} onChange={e => setProgressNotes(e.target.value)} />
              </label>
              <label style={{ gridColumn: "1 / -1" }}>
                <span>Confidential Follow-up Notes (private to psychologist)</span>
                <textarea rows={2} value={confidentialNotes} onChange={e => setConfidentialNotes(e.target.value)} />
              </label>
            </div>
            <div className="form-actions" style={{ marginTop: 14 }}>
              <button type="button" className="button button-secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                <History size={15} /> {busy ? "Saving…" : "Save Follow-up"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
