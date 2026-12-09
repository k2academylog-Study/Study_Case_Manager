"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  FilePlus2,
  Save,
  Search,
  ShieldAlert,
} from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import {
  MONTHLY_RATING_AREAS,
  MONTHLY_RATING_SCALE,
  OBSERVATION_NATURES,
  PSYCHOLOGY_SECTIONS,
  countWords,
  type MonthlyRatingAreaKey,
  type ObservationNature,
  type SectionKey,
} from "@/lib/psychology";
import { resolveAssignedStudents, type PsychCommandRunner } from "./psychologist-portal";
import { AnimatedAccordion } from "./motion";
import { Empty, Notice, PageHeading } from "./ui";

type SectionDraftState = {
  selected_observations: string[];
  observation_details: Record<string, ObservationNature>;
  manual_notes: string;
};

function makeEmptySections(): Record<SectionKey, SectionDraftState> {
  return Object.fromEntries(
    PSYCHOLOGY_SECTIONS.map(sec => [
      sec.key,
      { selected_observations: [], observation_details: {}, manual_notes: "" },
    ])
  ) as unknown as Record<SectionKey, SectionDraftState>;
}

export function PsychologyAssessmentForm(props: {
  data: Data;
  base: string;
  psychologistId?: string | null;
  initialStudentId?: string;
  initialAssessmentId?: string;
  runPsych: PsychCommandRunner;
}) {
  return (
    <PsychologyAssessmentEditor
      key={`${props.initialAssessmentId ?? ""}:${props.initialStudentId ?? ""}`}
      {...props}
    />
  );
}

function PsychologyAssessmentEditor({
  data,
  base,
  psychologistId,
  initialStudentId,
  initialAssessmentId,
  runPsych,
}: {
  data: Data;
  base: string;
  psychologistId?: string | null;
  initialStudentId?: string;
  initialAssessmentId?: string;
  runPsych: PsychCommandRunner;
}) {
  const router = useRouter();
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const years = useMemo(() => list(data, "academic_years"), [data]);
  const existingAssessment = useMemo(
    () =>
      initialAssessmentId
        ? list(data, "psychology_assessments").find(a => a.id === initialAssessmentId)
        : undefined,
    [data, initialAssessmentId]
  );

  const [studentId, setStudentId] = useState<string>(
    String(existingAssessment?.student_id ?? initialStudentId ?? students[0]?.id ?? "")
  );
  const [academicYearId, setAcademicYearId] = useState<string>(
    String(existingAssessment?.academic_year_id ?? years[0]?.id ?? "")
  );
  const [assessmentDate, setAssessmentDate] = useState<string>(
    String(existingAssessment?.assessment_date ?? today)
  );
  const [assessmentMonth, setAssessmentMonth] = useState<string>(
    String(existingAssessment?.assessment_month ?? today.slice(0, 7))
  );

  const [sectionsState, setSectionsState] = useState<Record<SectionKey, SectionDraftState>>(() => {
    const baseSections = makeEmptySections();
    if (!existingAssessment) return baseSections;
    const savedRows = list(data, "psychology_assessment_sections").filter(
      s => s.assessment_id === existingAssessment.id
    );
    for (const row of savedRows) {
      const k = String(row.section_key) as SectionKey;
      if (baseSections[k]) {
        baseSections[k] = {
          selected_observations: Array.isArray(row.selected_observations)
            ? row.selected_observations.map(String)
            : [],
          observation_details:
            row.observation_details && typeof row.observation_details === "object"
              ? (row.observation_details as Record<string, ObservationNature>)
              : {},
          manual_notes: String(row.manual_notes ?? ""),
        };
      }
    }
    return baseSections;
  });

  const [monthlyRatings, setMonthlyRatings] = useState<Record<MonthlyRatingAreaKey, number | null>>(() => {
    const map = Object.fromEntries(MONTHLY_RATING_AREAS.map(a => [a.key, null])) as Record<
      MonthlyRatingAreaKey,
      number | null
    >;
    if (existingAssessment) {
      const savedRatings = list(data, "psychology_monthly_ratings").filter(
        r => r.assessment_id === existingAssessment.id
      );
      for (const r of savedRatings) {
        const area = String(r.assessment_area) as MonthlyRatingAreaKey;
        if (area in map) map[area] = r.rating != null ? Number(r.rating) : null;
      }
    }
    return map;
  });

  const [overallMonthlyRating, setOverallMonthlyRating] = useState<number | null>(
    existingAssessment?.overall_monthly_rating != null ? Number(existingAssessment.overall_monthly_rating) : null
  );

  const existingFollowup = useMemo(
    () =>
      existingAssessment
        ? list(data, "psychology_followups")
            .filter(f => f.assessment_id === existingAssessment.id)
            .sort((a, b) => String(b.scheduled_date ?? "").localeCompare(String(a.scheduled_date ?? "")))[0]
        : undefined,
    [data, existingAssessment]
  );

  const initialFollowupStatus =
    existingFollowup?.status === "completed" ||
    existingFollowup?.status === "rescheduled" ||
    existingFollowup?.status === "cancelled"
      ? existingFollowup.status
      : "pending";
  const [followupDate, setFollowupDate] = useState(String(existingFollowup?.scheduled_date ?? today));
  const [followupTime, setFollowupTime] = useState(String(existingFollowup?.scheduled_time ?? "11:00"));
  const [followupPurpose, setFollowupPurpose] = useState(String(existingFollowup?.purpose ?? ""));
  const [followupStatus, setFollowupStatus] = useState<"pending" | "completed" | "rescheduled" | "cancelled">(initialFollowupStatus);

  const [searchBySection, setSearchBySection] = useState<Record<string, string>>({});
  const [collapsedBySection, setCollapsedBySection] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  const assessmentIdRef = useRef<string>(existingAssessment?.id ? String(existingAssessment.id) : "");
  const requestIdRef = useRef<string>(existingAssessment?.request_id ? String(existingAssessment.request_id) : "");

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const totalCombinedWords = useMemo(
    () => PSYCHOLOGY_SECTIONS.reduce((sum, s) => sum + countWords(sectionsState[s.key].manual_notes), 0),
    [sectionsState]
  );

  const selectedStudent = students.find(s => s.id === studentId);
  const selectedBatch = selectedStudent ? list(data, "batches").find(b => b.id === selectedStudent.batch_id) : undefined;
  const followupChecked = sectionsState.support_intervention.selected_observations.includes("Follow-up session required");
  const parentRecommended = sectionsState.support_intervention.selected_observations.includes("Parent interaction recommended");

  function toggleObservation(sectionKey: SectionKey, option: string) {
    setDirty(true);
    setSectionsState(prev => {
      const current = prev[sectionKey];
      const exists = current.selected_observations.includes(option);
      const nextSelected = exists
        ? current.selected_observations.filter(item => item !== option)
        : [...current.selected_observations, option];
      const nextDetails = { ...current.observation_details };
      if (!exists && !nextDetails[option]) {
        nextDetails[option] = "not_assessed";
      } else if (exists) {
        delete nextDetails[option];
      }
      return {
        ...prev,
        [sectionKey]: { ...current, selected_observations: nextSelected, observation_details: nextDetails },
      };
    });
  }

  function setObservationNature(sectionKey: SectionKey, option: string, nature: ObservationNature) {
    setDirty(true);
    setSectionsState(prev => ({
      ...prev,
      [sectionKey]: {
        ...prev[sectionKey],
        observation_details: { ...prev[sectionKey].observation_details, [option]: nature },
      },
    }));
  }

  function selectAllSection(sectionKey: SectionKey, options: readonly string[]) {
    setDirty(true);
    setSectionsState(prev => {
      const nextDetails: Record<string, ObservationNature> = { ...prev[sectionKey].observation_details };
      for (const opt of options) {
        if (!nextDetails[opt]) nextDetails[opt] = "not_assessed";
      }
      return {
        ...prev,
        [sectionKey]: {
          ...prev[sectionKey],
          selected_observations: [...options],
          observation_details: nextDetails,
        },
      };
    });
  }

  function clearAllSection(sectionKey: SectionKey) {
    setDirty(true);
    setSectionsState(prev => ({
      ...prev,
      [sectionKey]: {
        ...prev[sectionKey],
        selected_observations: [],
        observation_details: {},
      },
    }));
  }

  function updateNotes(sectionKey: SectionKey, text: string) {
    setDirty(true);
    setSectionsState(prev => ({
      ...prev,
      [sectionKey]: { ...prev[sectionKey], manual_notes: text },
    }));
  }

  function sectionComplete(sectionKey: SectionKey) {
    const s = sectionsState[sectionKey];
    const hasRating =
      sectionKey === "monthly_assessment" &&
      (overallMonthlyRating != null || Object.values(monthlyRatings).some(r => r != null));
    return s.selected_observations.length > 0 || countWords(s.manual_notes) > 0 || hasRating;
  }

  async function submitAssessment(targetMode: "draft" | "completed" | "guidance") {
    if (busy) return;
    setNotice({});
    if (!studentId) {
      setNotice({ error: "Select a student before saving." });
      return;
    }
    if (!assessmentDate) {
      setNotice({ error: "Select an assessment date before saving." });
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(assessmentMonth)) {
      setNotice({ error: "Select a valid assessment month before saving." });
      return;
    }

    for (const sec of PSYCHOLOGY_SECTIONS) {
      const wc = countWords(sectionsState[sec.key].manual_notes);
      if (wc > 250) {
        setNotice({ error: `Section ${sec.number} (${sec.title}) exceeds the 250-word limit (${wc} / 250 words).` });
        return;
      }
    }
    if (totalCombinedWords > 2000) {
      setNotice({ error: `Combined notes across all eight sections exceed 2,000 words (${totalCombinedWords} words).` });
      return;
    }
    if (targetMode !== "draft") {
      const incomplete = PSYCHOLOGY_SECTIONS.filter(sec => !sectionComplete(sec.key));
      if (incomplete.length > 0) {
        setNotice({
          error: `Complete at least an observation or note in all eight sections before finalising (or choose Save Draft). Missing: ${incomplete
            .map(s => `Section ${s.number}`)
            .join(", ")}.`,
        });
        return;
      }
    }
    if (followupChecked && targetMode !== "draft" && !followupPurpose.trim()) {
      setNotice({ error: "Enter a follow-up purpose when Follow-up session required is selected." });
      return;
    }
    if (followupChecked && (targetMode !== "draft" || followupPurpose.trim()) && !followupDate) {
      setNotice({ error: "Enter a follow-up date when Follow-up session required is selected." });
      return;
    }

    if (!assessmentIdRef.current) assessmentIdRef.current = crypto.randomUUID();
    if (!requestIdRef.current) requestIdRef.current = crypto.randomUUID();

    setBusy(true);
    try {
      const finalStatus =
        targetMode === "draft"
          ? "draft"
          : existingAssessment && existingAssessment.status !== "draft"
            ? "revised"
            : "completed";

      const payload = {
        id: assessmentIdRef.current,
        request_id: requestIdRef.current,
        student_id: studentId,
        academic_year_id: academicYearId || null,
        assessment_date: assessmentDate,
        assessment_month: assessmentMonth,
        status: finalStatus,
        overall_monthly_rating: overallMonthlyRating,
        sections: PSYCHOLOGY_SECTIONS.map(sec => ({
          section_key: sec.key,
          selected_observations: sectionsState[sec.key].selected_observations,
          observation_details: sectionsState[sec.key].observation_details,
          manual_notes: sectionsState[sec.key].manual_notes,
          is_completed: sectionComplete(sec.key),
        })),
        monthly_ratings: MONTHLY_RATING_AREAS.map(area => ({
          assessment_area: area.key,
          rating: monthlyRatings[area.key] ?? null,
        })),
        followup:
          followupChecked && followupPurpose.trim()
            ? {
              scheduled_date: followupDate,
              scheduled_time: followupTime || null,
              purpose: followupPurpose.trim(),
              status: followupStatus,
            }
            : null,
      };

      await runPsych({ operation: "save-assessment", payload });
      setDirty(false);
      setNotice({
        success:
          finalStatus === "draft"
            ? "Assessment draft saved privately. Nothing has been shared."
            : "Psychological assessment saved privately. Use Guidance Reports whenever you want to selectively share findings.",
      });

      if (targetMode === "guidance") {
        router.push(`${base}/psychology/guidance?student=${studentId}&assessment=${assessmentIdRef.current}`);
      } else {
        router.refresh();
      }
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!students.length) {
    return (
      <div className="panel-stack">
        <PageHeading title="Psychological Assessment" detail="Create an eight-section student observation assessment." />
        <Empty
          title="No assigned students available"
          text="Ask an administrator to assign classes, batches, or students to your psychologist account."
        />
      </div>
    );
  }

  return (
    <div className="panel-stack">
      <PageHeading
        title={existingAssessment ? "Edit / Revise Psychological Assessment" : "New Psychological Assessment"}
        detail="Eight structured professional observation sections. Assessments remain strictly private to you until you publish a selective Guidance Report."
      >
        <Link className="button button-secondary" href={base + "/psychology/students"}>
          Student selector
        </Link>
      </PageHeading>

      {dirty && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "9px 14px",
            borderRadius: 10,
            background: "#fffbeb",
            border: "1px solid #fde68a",
            color: "#92400e",
            fontSize: ".84rem",
          }}
        >
          <AlertCircle size={16} />
          <span>You have unsaved changes in this assessment. Use Save Draft or Save Assessment before leaving.</span>
        </div>
      )}

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      {/* Student & Assessment Metadata Header */}
      <section className="panel padded-panel">
        <div className="form-grid">
          <label>
            <span>Student *</span>
            <select
              value={studentId}
              disabled={Boolean(existingAssessment)}
              onChange={e => {
                setStudentId(e.target.value);
                setDirty(true);
              }}
            >
              {students.map(st => {
                const b = list(data, "batches").find(row => row.id === st.batch_id);
                return (
                  <option key={st.id} value={st.id}>
                    {String(st.name)} ({String(st.admission_number)} · {b ? rowName(data, "classes", b.class_id) : "—"})
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            <span>Academic Year</span>
            <select
              value={academicYearId}
              onChange={e => {
                setAcademicYearId(e.target.value);
                setDirty(true);
              }}
            >
              <option value="">Not specified</option>
              {years.map(y => (
                <option key={y.id} value={y.id}>
                  {String(y.name)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Assessment Date *</span>
            <input
              type="date"
              value={assessmentDate}
              onChange={e => {
                setAssessmentDate(e.target.value);
                setAssessmentMonth(e.target.value.slice(0, 7));
                setDirty(true);
              }}
            />
          </label>
          <label>
            <span>Assessment Month *</span>
            <input
              type="month"
              value={assessmentMonth}
              onChange={e => {
                setAssessmentMonth(e.target.value);
                setDirty(true);
              }}
            />
          </label>
        </div>
        {selectedStudent && (
          <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, fontSize: ".84rem", color: "var(--muted)" }}>
            <span>
              Selected: <strong style={{ color: "var(--ink)" }}>{String(selectedStudent.name)}</strong> · ID{" "}
              <strong>{String(selectedStudent.admission_number)}</strong> ·{" "}
              {selectedBatch ? `${rowName(data, "classes", selectedBatch.class_id)} · ${String(selectedBatch.name)}` : "—"}
            </span>
            <span>
              Combined notes capacity: <strong style={{ color: totalCombinedWords > 2000 ? "#dc2626" : "#5b21b6" }}>{totalCombinedWords} / 2,000 words</strong> · Sections completed:{" "}
              <strong>{PSYCHOLOGY_SECTIONS.filter(sec => sectionComplete(sec.key)).length} / 8</strong>
            </span>
          </div>
        )}
      </section>

      {/* Eight Mandatory Assessment Cards — Two columns on desktop, single on mobile */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 440px), 1fr))",
          gap: 16,
          alignItems: "start",
        }}
      >
        {PSYCHOLOGY_SECTIONS.map(sec => {
          const state = sectionsState[sec.key];
          const wc = countWords(state.manual_notes);
          const overLimit = wc > 250;
          const isComplete = sectionComplete(sec.key);
          const collapsed = Boolean(collapsedBySection[sec.key]);
          const q = (searchBySection[sec.key] ?? "").trim().toLowerCase();
          const filteredOptions = q
            ? sec.options.filter(o => o.toLowerCase().includes(q))
            : sec.options;

          return (
            <section
              key={sec.key}
              className="panel padded-panel"
              style={{
                border: overLimit ? "2px solid #dc2626" : isComplete ? "1px solid #ddd6fe" : "1px solid var(--line)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div>
                  <span
                    style={{
                      display: "inline-block",
                      fontSize: ".72rem",
                      fontWeight: 800,
                      letterSpacing: ".06em",
                      textTransform: "uppercase",
                      color: "#6d28d9",
                      marginBottom: 4,
                    }}
                  >
                    Section {sec.number} of 8
                  </span>
                  <h2 style={{ fontSize: "1.06rem", margin: 0 }}>{sec.title}</h2>
                  <p style={{ fontSize: ".8rem", margin: "3px 0 0" }}>{sec.purpose}</p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "3px 9px",
                      borderRadius: 999,
                      fontSize: ".73rem",
                      fontWeight: 700,
                      background: isComplete ? "#ecfdf5" : "#f1f5f9",
                      color: isComplete ? "#047857" : "#475569",
                      border: `1px solid ${isComplete ? "#a7f3d0" : "#cbd5e1"}`,
                    }}
                  >
                    {isComplete && <CheckCircle2 size={12} />}
                    {isComplete ? "Completed" : "Pending"}
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? `Expand Section ${sec.number}` : `Collapse Section ${sec.number}`}
                    onClick={() => setCollapsedBySection(prev => ({ ...prev, [sec.key]: !collapsed }))}
                  >
                    <ChevronDown
                      size={16}
                      className="psych-accordion-chevron"
                      style={{ transform: collapsed ? "rotate(0deg)" : "rotate(180deg)" }}
                    />
                  </button>
                </div>
              </div>

              <AnimatedAccordion open={!collapsed}>
                <div style={{ display: "grid", gap: 12 }}>
                  {/* Multi-select Observation Box */}
                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 10,
                      padding: 12,
                      background: "var(--surface)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                      <strong style={{ fontSize: ".84rem" }}>
                        Observed Indicators ({state.selected_observations.length} / {sec.options.length} selected)
                      </strong>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className="text-link"
                          style={{ fontSize: ".76rem" }}
                          onClick={() => selectAllSection(sec.key, sec.options)}
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          className="text-link"
                          style={{ fontSize: ".76rem", color: "#64748b" }}
                          onClick={() => clearAllSection(sec.key)}
                        >
                          Clear All
                        </button>
                      </div>
                    </div>

                    <div style={{ position: "relative" }}>
                      <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
                      <input
                        type="text"
                        placeholder="Filter observation options…"
                        value={searchBySection[sec.key] ?? ""}
                        onChange={e => setSearchBySection(prev => ({ ...prev, [sec.key]: e.target.value }))}
                        style={{ width: "100%", padding: "6px 10px 6px 30px", fontSize: ".82rem" }}
                      />
                    </div>

                    <div style={{ display: "grid", gap: 6, maxHeight: 240, overflowY: "auto" }}>
                      {filteredOptions.map(option => {
                        const checked = state.selected_observations.includes(option);
                        const nature = state.observation_details[option] ?? "not_assessed";
                        return (
                          <div
                            key={option}
                            className="psych-option-card"
                            data-selected={checked ? "true" : "false"}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 6,
                              padding: "7px 10px",
                              borderRadius: 8,
                              background: checked ? "#f5f3ff" : "#fff",
                              border: `1px solid ${checked ? "#c4b5fd" : "var(--line)"}`,
                            }}
                          >
                            <label
                              style={{
                                display: "flex",
                                alignItems: "flex-start",
                                gap: 8,
                                cursor: "pointer",
                                fontWeight: checked ? 600 : 400,
                                fontSize: ".84rem",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleObservation(sec.key, option)}
                                style={{ marginTop: 2 }}
                              />
                              <span>{option}</span>
                            </label>
                            {checked && !sec.isMonthlyRating && (
                              <div style={{ display: "flex", alignItems: "center", gap: 6, paddingLeft: 24, flexWrap: "wrap" }}>
                                <span style={{ fontSize: ".73rem", color: "var(--muted)" }}>Observation nature:</span>
                                <select
                                  aria-label={`Observation nature for ${option}`}
                                  value={nature}
                                  onChange={e => setObservationNature(sec.key, option, e.target.value as ObservationNature)}
                                  style={{ padding: "3px 26px 3px 8px", fontSize: ".75rem" }}
                                >
                                  {OBSERVATION_NATURES.map(n => (
                                    <option key={n.key} value={n.key}>
                                      {n.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 7 Follow-up conditional fields & parent note */}
                  {sec.hasFollowupTrigger && parentRecommended && (
                    <div
                      style={{
                        padding: "9px 12px",
                        borderRadius: 8,
                        background: "#eff6ff",
                        border: "1px solid #bfdbfe",
                        color: "#1e40af",
                        fontSize: ".8rem",
                      }}
                    >
                      Parent interaction recommendation is logged internally for psychologist/admin review only and will <strong>not</strong> send any message automatically to parents.
                    </div>
                  )}

                  {sec.hasFollowupTrigger && (
                    <AnimatedAccordion open={followupChecked}>
                      <div
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          background: "#faf5ff",
                          border: "1px solid #e9d5ff",
                          display: "grid",
                          gap: 10,
                        }}
                      >
                        <strong style={{ fontSize: ".85rem", color: "#5b21b6" }}>Follow-up Session Details</strong>
                        <div className="form-grid">
                          <label>
                            <span>Follow-up Date *</span>
                            <input
                              type="date"
                              value={followupDate}
                              onChange={e => {
                                setFollowupDate(e.target.value);
                                setDirty(true);
                              }}
                            />
                          </label>
                          <label>
                            <span>Follow-up Time</span>
                            <input
                              type="time"
                              value={followupTime}
                              onChange={e => {
                                setFollowupTime(e.target.value);
                                setDirty(true);
                              }}
                            />
                          </label>
                          <label style={{ gridColumn: "1 / -1" }}>
                            <span>Follow-up Purpose *</span>
                            <input
                              value={followupPurpose}
                              onChange={e => {
                                setFollowupPurpose(e.target.value);
                                setDirty(true);
                              }}
                              placeholder="e.g. Review anxiety-management technique progress before exams"
                            />
                          </label>
                          <label>
                            <span>Follow-up Status</span>
                            <select
                              value={followupStatus}
                              onChange={e => {
                                setFollowupStatus(e.target.value as typeof followupStatus);
                                setDirty(true);
                              }}
                            >
                              <option value="pending">Pending</option>
                              <option value="completed">Completed</option>
                              <option value="rescheduled">Rescheduled</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </label>
                        </div>
                      </div>
                    </AnimatedAccordion>
                  )}

                  {/* Section 8 Structured Monthly Rating System */}
                  {sec.isMonthlyRating && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: "#f8fafc",
                        border: "1px solid #cbd5e1",
                        display: "grid",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                        <strong style={{ fontSize: ".86rem" }}>Monthly Rating Scale (1 = Needs significant support … 5 = Very good)</strong>
                      </div>
                      <div style={{ display: "grid", gap: 8 }}>
                        {MONTHLY_RATING_AREAS.map(area => {
                          const areaSelected = state.selected_observations.includes(area.label);
                          if (!areaSelected && state.selected_observations.length > 0) return null;
                          const val = monthlyRatings[area.key];
                          return (
                            <div
                              key={area.key}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 10,
                                flexWrap: "wrap",
                                padding: "6px 10px",
                                borderRadius: 8,
                                background: "#fff",
                                border: "1px solid var(--line)",
                              }}
                            >
                              <span style={{ fontSize: ".82rem", fontWeight: 600 }}>{area.label}</span>
                              <select
                                aria-label={`Monthly rating for ${area.label}`}
                                value={val == null ? "" : String(val)}
                                onChange={e => {
                                  setDirty(true);
                                  setMonthlyRatings(prev => ({
                                    ...prev,
                                    [area.key]: e.target.value ? Number(e.target.value) : null,
                                  }));
                                }}
                                style={{ fontSize: ".8rem", padding: "4px 28px 4px 10px" }}
                              >
                                <option value="">Not Assessed</option>
                                {MONTHLY_RATING_SCALE.map(scale => (
                                  <option key={scale.value} value={scale.value}>
                                    {scale.value} — {scale.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>

                      <label style={{ display: "grid", gap: 4 }}>
                        <span style={{ fontSize: ".83rem" }}>Optional Overall Monthly Assessment Rating (explicit psychologist entry only)</span>
                        <select
                          aria-label="Overall Monthly Assessment Rating"
                          value={overallMonthlyRating == null ? "" : String(overallMonthlyRating)}
                          onChange={e => {
                            setDirty(true);
                            setOverallMonthlyRating(e.target.value ? Number(e.target.value) : null);
                          }}
                        >
                          <option value="">Not Assessed</option>
                          {MONTHLY_RATING_SCALE.map(scale => (
                            <option key={scale.value} value={scale.value}>
                              {scale.value} — {scale.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      {sec.disclaimer && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: ".78rem", color: "#475569" }}>
                          <ShieldAlert size={15} style={{ flexShrink: 0, color: "#6d28d9" }} />
                          <span>{sec.disclaimer}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Manual Notes Area + Word Counter */}
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                      <label htmlFor={`notes-${sec.key}`} style={{ fontSize: ".85rem" }}>
                        {sec.notesLabel}
                      </label>
                      <span
                        style={{
                          fontSize: ".76rem",
                          fontWeight: 700,
                          color: overLimit ? "#dc2626" : wc >= 210 ? "#d97706" : "#64748b",
                        }}
                      >
                        {wc} / 250 words
                      </span>
                    </div>
                    <textarea
                      id={`notes-${sec.key}`}
                      rows={5}
                      value={state.manual_notes}
                      onChange={e => updateNotes(sec.key, e.target.value)}
                      placeholder={`Record private professional notes for ${sec.title} (maximum 250 words)…`}
                      style={{
                        minHeight: 118,
                        borderColor: overLimit ? "#dc2626" : undefined,
                      }}
                    />
                    {overLimit && (
                      <span className="field-error">
                        Exceeds the 250-word maximum by {wc - 250} {wc - 250 === 1 ? "word" : "words"}.
                      </span>
                    )}
                  </div>
                </div>
              </AnimatedAccordion>
            </section>
          );
        })}
      </div>

      {/* Bottom Sticky Action Bar */}
      <section
        className="panel padded-panel"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ fontSize: ".84rem", color: "var(--muted)" }}>
          Combined word count: <strong>{totalCombinedWords} / 2,000 words</strong> · Saving keeps this assessment private.
        </div>
        <div className="form-actions" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => {
              if (!dirty || window.confirm("Discard unsaved changes to this assessment?")) {
                router.push(base + "/psychology/students");
              }
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => submitAssessment("draft")}
          >
            <Save size={15} /> {busy ? "Saving…" : "Save Draft"}
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => submitAssessment("completed")}
          >
            <ClipboardCheck size={15} /> {busy ? "Saving…" : "Save Assessment"}
          </button>
          <button
            type="button"
            className="button button-primary"
            style={{ background: "#4338ca" }}
            disabled={busy}
            onClick={() => submitAssessment("guidance")}
          >
            <FilePlus2 size={15} /> Save and Create Guidance Report
          </button>
        </div>
      </section>
    </div>
  );
}
