"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  Download,
  Eye,
  FileCheck2,
  HeartPulse,
  History,
  Lock,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import {
  PSYCHOLOGY_SECTIONS,
  RECIPIENT_TYPES,
  stressDescriptor,
  type SectionKey,
} from "@/lib/psychology";
import { resolveAssignedStudents, type PsychCommandRunner } from "./psychologist-portal";
import { Modal } from "./records";
import { Empty, Notice, PageHeading } from "./ui";

type PreviewAudience = "admin" | "staff" | "student";

async function fetchScopedPdf(
  pdfType: "psych_assessment" | "guidance_admin" | "guidance_staff" | "guidance_student",
  studentId: string,
  targetId: string
) {
  const res = await fetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: pdfType, personId: studentId, templateId: targetId }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({ error: "PDF download failed." }));
    throw new Error(json.error || "PDF download failed.");
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/pdf")) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${pdfType}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    return;
  }
  const json = await res.json();
  if (json?.url) window.open(json.url, "_blank", "noopener");
}

export function PsychologistGuidancePage({
  data,
  demo,
  psychologistId,
  initialStudentId,
  initialAssessmentId,
  initialReportId,
  sharedOnly = false,
  runPsych,
}: {
  data: Data;
  demo: boolean;
  psychologistId?: string | null;
  initialStudentId?: string;
  initialAssessmentId?: string;
  initialReportId?: string;
  sharedOnly?: boolean;
  runPsych: PsychCommandRunner;
}) {
  const router = useRouter();
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const students = useMemo(() => resolveAssignedStudents(data, psychologistId), [data, psychologistId]);
  const allAssessments = useMemo(
    () =>
      list(data, "psychology_assessments").filter(a => !psychologistId || a.psychologist_id === psychologistId),
    [data, psychologistId]
  );
  const allSections = list(data, "psychology_assessment_sections");
  const allRatings = list(data, "psychology_monthly_ratings");
  const allStress = useMemo(
    () =>
      list(data, "student_stress_assessments")
        .filter(s => !psychologistId || s.psychologist_id === psychologistId)
        .sort((a, b) => String(b.assessment_date).localeCompare(String(a.assessment_date))),
    [data, psychologistId]
  );
  const guidanceReports = useMemo(
    () =>
      list(data, "psychology_guidance_reports")
        .filter(g => !psychologistId || g.psychologist_id === psychologistId)
        .sort((a, b) => String(b.report_date).localeCompare(String(a.report_date))),
    [data, psychologistId]
  );
  const reportShares = list(data, "psychology_report_shares");
  const auditLogs = list(data, "psychology_audit_logs");

  const existingReport = initialReportId
    ? guidanceReports.find(g => g.id === initialReportId)
    : undefined;

  const [reportId, setReportId] = useState<string>(existingReport?.id ?? crypto.randomUUID());
  const [studentId, setStudentId] = useState<string>(
    String(existingReport?.student_id ?? initialStudentId ?? students[0]?.id ?? "")
  );
  const [assessmentId, setAssessmentId] = useState<string>(
    String(existingReport?.assessment_id ?? initialAssessmentId ?? "")
  );
  const [reportTitle, setReportTitle] = useState<string>(
    String(existingReport?.report_title ?? "")
  );
  const [reportDate, setReportDate] = useState<string>(
    String(existingReport?.report_date ?? today)
  );
  const [nextReviewDate, setNextReviewDate] = useState<string>(
    String(existingReport?.next_review_date ?? "")
  );
  const [status, setStatus] = useState<"draft" | "published" | "updated" | "access_revoked" | "archived">(
    (existingReport?.status as "draft" | "published" | "updated" | "access_revoked" | "archived") ?? "draft"
  );

  const existingContent = (existingReport?.approved_report_content as Record<string, unknown> | undefined) ?? {};
  const [selectedSections, setSelectedSections] = useState<SectionKey[]>(
    Array.isArray(existingContent.selected_sections) ? (existingContent.selected_sections as SectionKey[]) : []
  );
  const [selectedObservations, setSelectedObservations] = useState<Record<string, string[]>>(
    (existingContent.selected_observations as Record<string, string[]>) ?? {}
  );
  const [manualNotesSnapshot, setManualNotesSnapshot] = useState<Record<string, string>>(
    (existingContent.manual_notes as Record<string, string>) ?? {}
  );
  const [guidanceSummary, setGuidanceSummary] = useState<string>(
    String(existingContent.guidance_summary ?? "")
  );
  const [recommendedAcademic, setRecommendedAcademic] = useState<string>(
    String(existingContent.recommended_academic_support ?? "")
  );
  const [recommendedEmotional, setRecommendedEmotional] = useState<string>(
    String(existingContent.recommended_emotional_support ?? "")
  );
  const [classroomAdjustments, setClassroomAdjustments] = useState<string>(
    String(existingContent.recommended_classroom_adjustments ?? "")
  );
  const [teacherActionPoints, setTeacherActionPoints] = useState<string>(
    String(existingContent.teacher_action_points ?? "")
  );
  const [followupInstructions, setFollowupInstructions] = useState<string>(
    String(existingContent.followup_instructions ?? "")
  );

  // Granular sharing permissions (Private by default!)
  const activeShareForReport = useMemo(
    () =>
      reportShares.find(
        s =>
          s.resource_type === "guidance_report" &&
          s.resource_id === reportId &&
          s.is_active &&
          s.recipient_type !== "student"
      ),
    [reportShares, reportId]
  );

  const [recipientType, setRecipientType] = useState<
    "psychologist_only" | "admin" | "staff" | "specific_staff" | "admin_and_staff"
  >((activeShareForReport?.recipient_type as "psychologist_only" | "admin" | "staff" | "specific_staff" | "admin_and_staff") ?? "psychologist_only");

  const [recipientStaffIds, setRecipientStaffIds] = useState<string[]>(() =>
    reportShares
      .filter(s => s.resource_id === reportId && s.recipient_type === "specific_staff" && s.is_active && s.recipient_staff_id)
      .map(s => String(s.recipient_staff_id))
  );

  const initialApproved = (activeShareForReport?.approved_fields as Record<string, unknown> | undefined) ?? {};
  const [includeObservations, setIncludeObservations] = useState<boolean>(
    initialApproved.include_observations !== false
  );
  const [includeManualNotes, setIncludeManualNotes] = useState<boolean>(
    Boolean(initialApproved.include_manual_notes)
  );
  const [includeMonthlyRatings, setIncludeMonthlyRatings] = useState<boolean>(
    Boolean(initialApproved.include_monthly_ratings)
  );
  const [shareStressLevel, setShareStressLevel] = useState<boolean>(
    Boolean(existingReport?.share_stress_level)
  );
  const [shareStressTrend, setShareStressTrend] = useState<boolean>(
    Boolean(existingReport?.share_stress_trend)
  );

  // Separate Student-Facing Permission & Content
  const existingStudentContent = (existingReport?.student_approved_content as Record<string, unknown> | undefined) ?? {};
  const [shareWithStudent, setShareWithStudent] = useState<boolean>(Boolean(existingReport?.share_with_student));
  const [studentSummary, setStudentSummary] = useState<string>(String(existingStudentContent.summary ?? ""));
  const [studentEncouragement, setStudentEncouragement] = useState<string>(
    String(existingStudentContent.encouragement_note ?? "")
  );
  const [studentStudyTips, setStudentStudyTips] = useState<string>(String(existingStudentContent.study_tips ?? ""));
  const [studentNextSteps, setStudentNextSteps] = useState<string>(String(existingStudentContent.next_steps ?? ""));
  const [studentIncludeStress, setStudentIncludeStress] = useState<boolean>(
    Boolean(existingStudentContent.include_stress_level)
  );

  const [previewOpen, setPreviewOpen] = useState<PreviewAudience | null>(null);
  const [historyReportId, setHistoryReportId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  const selectedStudent = students.find(s => s.id === studentId);
  const studentAssessments = allAssessments.filter(a => a.student_id === studentId);
  const latestStress = allStress.find(s => s.student_id === studentId && s.stress_level != null);

  // Only teaching staff assigned to this student's batch can be targeted
  const eligibleStaffForStudent = useMemo(() => {
    if (!selectedStudent) return [];
    const batchId = selectedStudent.batch_id;
    const assignedStaffIds = new Set(
      list(data, "staff_assignments")
        .filter(a => a.active !== false && a.batch_id === batchId)
        .map(a => a.staff_id)
    );
    return list(data, "staff").filter(st => st.active !== false && assignedStaffIds.has(st.id));
  }, [data, selectedStudent]);

  function loadFromAssessment(targetAssessId: string) {
    setAssessmentId(targetAssessId);
    if (!targetAssessId) return;
    const secs = allSections.filter(s => s.assessment_id === targetAssessId);
    const obsMap: Record<string, string[]> = {};
    const notesMap: Record<string, string> = {};
    const activeKeys: SectionKey[] = [];
    for (const s of secs) {
      const key = String(s.section_key) as SectionKey;
      const obs = Array.isArray(s.selected_observations) ? s.selected_observations.map(String) : [];
      if (obs.length > 0 || s.manual_notes) {
        activeKeys.push(key);
      }
      if (obs.length > 0) obsMap[key] = obs;
      if (s.manual_notes) notesMap[key] = String(s.manual_notes);
    }
    setSelectedSections(activeKeys);
    setSelectedObservations(obsMap);
    setManualNotesSnapshot(notesMap);
    if (!reportTitle.trim() && selectedStudent) {
      setReportTitle(`${String(selectedStudent.name)} — Guidance & Support Report`);
    }
    setNotice({ success: "Draft fields populated from selected assessment. Review and explicitly choose only the observations safe to include." });
  }

  function loadExistingReport(gr: Item) {
    setReportId(gr.id);
    setStudentId(String(gr.student_id));
    setAssessmentId(String(gr.assessment_id ?? ""));
    setReportTitle(String(gr.report_title ?? ""));
    setReportDate(String(gr.report_date ?? today));
    setNextReviewDate(String(gr.next_review_date ?? ""));
    setStatus((gr.status as typeof status) ?? "draft");
    const c = (gr.approved_report_content as Record<string, unknown> | undefined) ?? {};
    setSelectedSections(Array.isArray(c.selected_sections) ? (c.selected_sections as SectionKey[]) : []);
    setSelectedObservations((c.selected_observations as Record<string, string[]>) ?? {});
    setManualNotesSnapshot((c.manual_notes as Record<string, string>) ?? {});
    setGuidanceSummary(String(c.guidance_summary ?? ""));
    setRecommendedAcademic(String(c.recommended_academic_support ?? ""));
    setRecommendedEmotional(String(c.recommended_emotional_support ?? ""));
    setClassroomAdjustments(String(c.recommended_classroom_adjustments ?? ""));
    setTeacherActionPoints(String(c.teacher_action_points ?? ""));
    setFollowupInstructions(String(c.followup_instructions ?? ""));
    setShareStressLevel(Boolean(gr.share_stress_level));
    setShareStressTrend(Boolean(gr.share_stress_trend));
    setShareWithStudent(Boolean(gr.share_with_student));
    const sc = (gr.student_approved_content as Record<string, unknown> | undefined) ?? {};
    setStudentSummary(String(sc.summary ?? ""));
    setStudentEncouragement(String(sc.encouragement_note ?? ""));
    setStudentStudyTips(String(sc.study_tips ?? ""));
    setStudentNextSteps(String(sc.next_steps ?? ""));
    setStudentIncludeStress(Boolean(sc.include_stress_level));
  }

  async function submitGuidance(targetStatus: "draft" | "published" | "updated" | "archived") {
    if (busy || !studentId || !reportTitle.trim()) {
      setNotice({ error: "Select a student and enter a report title." });
      return;
    }
    if (targetStatus !== "draft" && recipientType === "specific_staff" && recipientStaffIds.length === 0) {
      setNotice({ error: "Select at least one assigned teaching staff member when sharing with specific staff." });
      return;
    }
    if (shareWithStudent && !studentSummary.trim()) {
      setNotice({ error: "Write an age-appropriate Student-Facing Summary before enabling Share with Student." });
      return;
    }

    setBusy(true);
    setNotice({});
    try {
      const ratingMap: Record<string, number | null> = {};
      if (assessmentId && includeMonthlyRatings) {
        for (const r of allRatings.filter(row => row.assessment_id === assessmentId)) {
          ratingMap[String(r.assessment_area)] = r.rating != null ? Number(r.rating) : null;
        }
      }

      const nextStatus =
        targetStatus === "published" && existingReport && existingReport.status === "published"
          ? "updated"
          : targetStatus;

      const payload = {
        id: reportId,
        student_id: studentId,
        assessment_id: assessmentId || null,
        stress_assessment_id: latestStress?.id ?? null,
        report_title: reportTitle.trim(),
        report_date: reportDate,
        next_review_date: nextReviewDate || null,
        status: nextStatus,
        selected_sections: selectedSections,
        selected_observations: selectedObservations,
        manual_notes: includeManualNotes ? manualNotesSnapshot : {},
        monthly_ratings: ratingMap,
        guidance_summary: guidanceSummary.trim(),
        recommended_academic_support: recommendedAcademic.trim(),
        recommended_emotional_support: recommendedEmotional.trim(),
        recommended_classroom_adjustments: classroomAdjustments.trim(),
        teacher_action_points: teacherActionPoints.trim(),
        followup_instructions: followupInstructions.trim(),
        shared_stress_level: shareStressLevel && latestStress?.stress_level != null ? Number(latestStress.stress_level) : null,
        share_stress_level: shareStressLevel,
        share_stress_trend: shareStressLevel && shareStressTrend,
        share_with_student: shareWithStudent,
        student_approved_content: shareWithStudent
          ? {
              summary: studentSummary.trim(),
              encouragement_note: studentEncouragement.trim(),
              study_tips: studentStudyTips.trim(),
              next_steps: studentNextSteps.trim(),
              include_stress_level: studentIncludeStress,
            }
          : null,
        recipient_type: recipientType,
        recipient_staff_ids: recipientType === "specific_staff" ? recipientStaffIds : [],
        approved_fields: {
          include_observations: includeObservations,
          include_manual_notes: includeManualNotes,
          section_keys: selectedSections,
          include_monthly_ratings: includeMonthlyRatings,
          include_stress_level: shareStressLevel,
          include_stress_trend: shareStressLevel && shareStressTrend,
          include_guidance_summary: Boolean(guidanceSummary.trim()),
          include_academic_support: Boolean(recommendedAcademic.trim()),
          include_emotional_support: Boolean(recommendedEmotional.trim()),
          include_classroom_adjustments: Boolean(classroomAdjustments.trim()),
          include_teacher_actions: Boolean(teacherActionPoints.trim()),
          include_followup_instructions: Boolean(followupInstructions.trim()),
          share_with_student: shareWithStudent,
        },
      };

      await runPsych({ operation: "save-guidance", payload });
      setStatus(nextStatus);
      setNotice({
        success:
          nextStatus === "draft"
            ? "Guidance report saved as Draft (not visible to Admin, Staff, or Student)."
            : recipientType === "psychologist_only" && !shareWithStudent
            ? "Guidance report saved privately (Psychologist Only)."
            : "Guidance report published with selective recipient permissions enforced.",
      });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function revokeReportAccess(targetReportId: string) {
    if (
      !window.confirm(
        "Revoke access for all external recipients on this report? Note: Previously downloaded PDFs or copied notes cannot be remotely recalled, but all future portal, API, and PDF access will be immediately blocked."
      )
    ) {
      return;
    }
    setBusy(true);
    setNotice({});
    try {
      await runPsych({
        operation: "revoke-share",
        resource_type: "guidance_report",
        resource_id: targetReportId,
      });
      setNotice({
        success:
          "Access revoked across portals, APIs, and PDF downloads. Reminder: previously downloaded copies cannot be remotely recalled.",
      });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function downloadScopedPdf(pdfType: "psych_assessment" | "guidance_admin" | "guidance_staff" | "guidance_student", targetId: string) {
    if (demo) {
      setNotice({ success: "In live Supabase mode, this downloads a server-authorized confidential PDF filtered specifically to the chosen recipient." });
      return;
    }
    try {
      await fetchScopedPdf(pdfType, studentId, targetId);
    } catch (err) {
      setNotice({ error: (err as Error).message });
    }
  }

  const assessmentSections = assessmentId
    ? allSections.filter(s => s.assessment_id === assessmentId)
    : [];

  return (
    <div className="panel-stack">
      <PageHeading
        title={sharedOnly ? "Shared Reports & Access Control" : "Guidance Reports & Selective Sharing"}
        detail={
          sharedOnly
            ? "Inspect active recipients, modify sharing permissions, revoke access immediately, and review access history."
            : "Prepare separately curated Guidance Reports and selectively share approved fields with Administrator, Teaching Staff, or Student views."
        }
      >
        {!sharedOnly && (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setPreviewOpen("admin")}
          >
            <Eye size={15} /> Preview Recipient View
          </button>
        )}
      </PageHeading>

      <div
        style={{
          padding: "10px 14px",
          borderRadius: 10,
          background: "#f5f3ff",
          border: "1px solid #ddd6fe",
          color: "#5b21b6",
          fontSize: ".84rem",
        }}
      >
        <ShieldCheck size={16} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
        <strong>No AI diagnoses &amp; strict sharing control:</strong> Guidance reports are authored manually by the psychologist and expose only selected fields. Revoking access blocks future portal, API, and PDF access; previously downloaded copies cannot be remotely recalled.
      </div>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      {/* Existing Guidance Reports & Active Shares Table */}
      <section className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Guidance Reports Directory ({guidanceReports.length})</h2>
            <p>View status, active recipients, sharing history, or revoke access</p>
          </div>
          {!sharedOnly && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setReportId(crypto.randomUUID());
                setReportTitle("");
                setGuidanceSummary("");
                setStatus("draft");
                setRecipientType("psychologist_only");
                setShareWithStudent(false);
              }}
            >
              New blank report
            </button>
          )}
        </div>

        {guidanceReports.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Report Title &amp; Date</th>
                  <th>Status</th>
                  <th>Active Recipients</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {guidanceReports.map(gr => {
                  const st = students.find(s => s.id === gr.student_id);
                  const shares = reportShares.filter(
                    s => s.resource_type === "guidance_report" && s.resource_id === gr.id && s.is_active && !s.revoked_at
                  );
                  return (
                    <tr key={gr.id}>
                      <td><strong>{String(st?.name ?? rowName(data, "students", gr.student_id))}</strong></td>
                      <td>
                        <div><strong>{String(gr.report_title)}</strong></div>
                        <small style={{ color: "var(--muted)" }}>{String(gr.report_date)}</small>
                      </td>
                      <td>
                        <span className="tag" style={{ textTransform: "capitalize" }}>
                          {String(gr.status).replaceAll("_", " ")}
                        </span>
                      </td>
                      <td>
                        {shares.length ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                            {shares.map(sh => (
                              <span key={sh.id} className="tag" style={{ background: "#ede9fe", color: "#5b21b6" }}>
                                {sh.recipient_type === "specific_staff"
                                  ? `Staff: ${rowName(data, "staff", sh.recipient_staff_id)}`
                                  : String(sh.recipient_type).replaceAll("_", " ")}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: "var(--muted)", fontSize: ".82rem" }}>Private (Psychologist only)</span>
                        )}
                      </td>
                      <td>
                        <div className="row-field" style={{ gap: 10 }}>
                          {!sharedOnly && (
                            <button type="button" className="text-link" onClick={() => loadExistingReport(gr)}>
                              Edit / Permissions
                            </button>
                          )}
                          <button type="button" className="text-link" onClick={() => setHistoryReportId(gr.id)}>
                            <History size={13} /> Access History
                          </button>
                          <button
                            type="button"
                            className="text-link"
                            onClick={() => downloadScopedPdf("guidance_admin", gr.id)}
                          >
                            <Download size={13} /> PDF
                          </button>
                          {shares.length > 0 && (
                            <button
                              type="button"
                              className="text-link"
                              style={{ color: "#dc2626" }}
                              disabled={busy}
                              onClick={() => revokeReportAccess(gr.id)}
                            >
                              <Ban size={13} /> Revoke Access
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No guidance reports yet" text="Create a report below or directly from an assessment." />
        )}
      </section>

      {!sharedOnly && (
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>Guidance Report Authoring &amp; Granular Permissions</h2>
              <p>Select content manually from assessments or compose standalone guidance</p>
            </div>
            {assessmentId && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => downloadScopedPdf("psych_assessment", assessmentId)}
              >
                <Download size={15} /> Confidential Assessment PDF (Psychologist)
              </button>
            )}
          </div>

          <div className="form-grid">
            <label>
              <span>Student *</span>
              <select
                value={studentId}
                onChange={e => {
                  setStudentId(e.target.value);
                  setAssessmentId("");
                  setRecipientStaffIds([]);
                }}
              >
                {students.map(st => (
                  <option key={st.id} value={st.id}>
                    {String(st.name)} ({String(st.admission_number)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Import Approved Observations from Assessment (optional)</span>
              <select value={assessmentId} onChange={e => loadFromAssessment(e.target.value)}>
                <option value="">Standalone report (manual entry)</option>
                {studentAssessments.map(a => (
                  <option key={a.id} value={a.id}>
                    {String(a.assessment_date)} · Month {String(a.assessment_month)} ({String(a.status)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Report Title *</span>
              <input value={reportTitle} onChange={e => setReportTitle(e.target.value)} placeholder="e.g. Exam Stress & Classroom Support Plan" />
            </label>
            <label>
              <span>Report Date *</span>
              <input type="date" value={reportDate} onChange={e => setReportDate(e.target.value)} />
            </label>
            <label>
              <span>Next Review Date</span>
              <input type="date" value={nextReviewDate} onChange={e => setNextReviewDate(e.target.value)} />
            </label>
            <label>
              <span>Report Status</span>
              <select value={status} onChange={e => setStatus(e.target.value as typeof status)}>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="updated">Updated</option>
                <option value="access_revoked">Access Revoked</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>

          {/* Section-level and Observation-level Selection */}
          {assessmentSections.length > 0 && (
            <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)" }}>
              <strong style={{ display: "block", marginBottom: 8, fontSize: ".9rem" }}>
                Select Assessment Sections &amp; Specific Observations to Include
              </strong>
              <div style={{ display: "grid", gap: 10 }}>
                {PSYCHOLOGY_SECTIONS.map(secSpec => {
                  const secRow = assessmentSections.find(s => s.section_key === secSpec.key);
                  const obsList = Array.isArray(secRow?.selected_observations) ? secRow.selected_observations.map(String) : [];
                  if (!obsList.length && !secRow?.manual_notes) return null;
                  const checkedSec = selectedSections.includes(secSpec.key);
                  return (
                    <div key={secSpec.key} style={{ padding: 10, background: "#fff", borderRadius: 8, border: "1px solid var(--line)" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                        <input
                          type="checkbox"
                          checked={checkedSec}
                          onChange={() =>
                            setSelectedSections(prev =>
                              prev.includes(secSpec.key) ? prev.filter(k => k !== secSpec.key) : [...prev, secSpec.key]
                            )
                          }
                        />
                        {secSpec.title}
                      </label>
                      {checkedSec && obsList.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6, paddingLeft: 24 }}>
                          {obsList.map(obs => {
                            const pickedObs = selectedObservations[secSpec.key]?.includes(obs) ?? false;
                            return (
                              <label key={obs} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: ".8rem", fontWeight: 500 }}>
                                <input
                                  type="checkbox"
                                  checked={pickedObs}
                                  onChange={() =>
                                    setSelectedObservations(prev => {
                                      const cur = prev[secSpec.key] ?? [];
                                      return {
                                        ...prev,
                                        [secSpec.key]: cur.includes(obs) ? cur.filter(x => x !== obs) : [...cur, obs],
                                      };
                                    })
                                  }
                                />
                                {obs}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Structured Guidance Narrative Fields */}
          <div className="form-grid" style={{ marginTop: 14 }}>
            <label style={{ gridColumn: "1 / -1" }}>
              <span>Guidance Summary *</span>
              <textarea rows={3} value={guidanceSummary} onChange={e => setGuidanceSummary(e.target.value)} placeholder="Clear non-clinical guidance summary for authorised recipients…" />
            </label>
            <label>
              <span>Recommended Academic Support</span>
              <textarea rows={3} value={recommendedAcademic} onChange={e => setRecommendedAcademic(e.target.value)} />
            </label>
            <label>
              <span>Recommended Emotional Support</span>
              <textarea rows={3} value={recommendedEmotional} onChange={e => setRecommendedEmotional(e.target.value)} />
            </label>
            <label>
              <span>Recommended Classroom Adjustments</span>
              <textarea rows={3} value={classroomAdjustments} onChange={e => setClassroomAdjustments(e.target.value)} />
            </label>
            <label>
              <span>Teacher Action Points</span>
              <textarea rows={3} value={teacherActionPoints} onChange={e => setTeacherActionPoints(e.target.value)} />
            </label>
            <label style={{ gridColumn: "1 / -1" }}>
              <span>Follow-up Instructions</span>
              <textarea rows={2} value={followupInstructions} onChange={e => setFollowupInstructions(e.target.value)} />
            </label>
          </div>

          {/* Sharing Configuration & Separate Student Approval */}
          <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "#f8fafc", border: "1px solid #cbd5e1", display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <strong style={{ fontSize: ".94rem" }}>Recipient &amp; Field-Level Sharing Permissions</strong>
              <span className="tag" style={{ background: recipientType === "psychologist_only" ? "#f1f5f9" : "#ede9fe" }}>
                <Lock size={12} /> Default: Private – Psychologist Only
              </span>
            </div>

            <div className="form-grid">
              <label>
                <span>Institutional Recipient Scope</span>
                <select value={recipientType} onChange={e => setRecipientType(e.target.value as typeof recipientType)}>
                  {RECIPIENT_TYPES.map(rt => (
                    <option key={rt.value} value={rt.value}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div style={{ display: "grid", gap: 6, fontSize: ".83rem" }}>
                <strong>Approved Fields to Expose:</strong>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                  <input type="checkbox" checked={includeObservations} onChange={e => setIncludeObservations(e.target.checked)} />
                  Include selected observations only
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                  <input type="checkbox" checked={includeManualNotes} onChange={e => setIncludeManualNotes(e.target.checked)} />
                  Include section manual notes (explicit opt-in)
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                  <input type="checkbox" checked={includeMonthlyRatings} onChange={e => setIncludeMonthlyRatings(e.target.checked)} />
                  Include monthly assessment ratings
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                  <input type="checkbox" checked={shareStressLevel} onChange={e => setShareStressLevel(e.target.checked)} />
                  Include latest stress level ({latestStress?.stress_level != null ? `Level ${latestStress.stress_level}` : "None recorded"})
                </label>
                {shareStressLevel && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500, paddingLeft: 20 }}>
                    <input type="checkbox" checked={shareStressTrend} onChange={e => setShareStressTrend(e.target.checked)} />
                    Also share historical stress trend
                  </label>
                )}
              </div>
            </div>

            {recipientType === "specific_staff" && (
              <div>
                <strong style={{ fontSize: ".84rem", display: "block", marginBottom: 6 }}>
                  Select Specific Authorised Staff (assigned to student&apos;s batch):
                </strong>
                {eligibleStaffForStudent.length ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {eligibleStaffForStudent.map(stf => {
                      const checked = recipientStaffIds.includes(stf.id);
                      return (
                        <label
                          key={stf.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "5px 10px",
                            borderRadius: 8,
                            background: checked ? "#ede9fe" : "#fff",
                            border: `1px solid ${checked ? "#7c3aed" : "var(--line)"}`,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setRecipientStaffIds(prev =>
                                prev.includes(stf.id) ? prev.filter(id => id !== stf.id) : [...prev, stf.id]
                              )
                            }
                          />
                          {String(stf.name)}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <small style={{ color: "#b45309" }}>No active staff currently assigned to this student&apos;s batch.</small>
                )}
              </div>
            )}

            {/* Separate Share with Student section */}
            <div style={{ padding: 12, borderRadius: 10, background: "#fff", border: "1px solid #ddd6fe", display: "grid", gap: 8 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700, color: "#5b21b6" }}>
                <input type="checkbox" checked={shareWithStudent} onChange={e => setShareWithStudent(e.target.checked)} />
                Share with Student (separate student-facing approval — never inferred from Admin/Staff sharing)
              </label>
              {shareWithStudent && (
                <div className="form-grid">
                  <label style={{ gridColumn: "1 / -1" }}>
                    <span>Age-Appropriate Student Guidance Summary *</span>
                    <textarea rows={2} value={studentSummary} onChange={e => setStudentSummary(e.target.value)} placeholder="Supportive summary written directly for the student…" />
                  </label>
                  <label>
                    <span>Encouragement Note</span>
                    <textarea rows={2} value={studentEncouragement} onChange={e => setStudentEncouragement(e.target.value)} />
                  </label>
                  <label>
                    <span>Study Tips</span>
                    <textarea rows={2} value={studentStudyTips} onChange={e => setStudentStudyTips(e.target.value)} />
                  </label>
                  <label style={{ gridColumn: "1 / -1" }}>
                    <span>Student Next Steps</span>
                    <textarea rows={2} value={studentNextSteps} onChange={e => setStudentNextSteps(e.target.value)} />
                  </label>
                  {shareStressLevel && (
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                      <input type="checkbox" checked={studentIncludeStress} onChange={e => setStudentIncludeStress(e.target.checked)} />
                      Also show shared stress level to student
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="button button-secondary" onClick={() => setPreviewOpen("admin")}>
              <Eye size={15} /> Preview Before Publishing
            </button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => submitGuidance("draft")}>
              Save Draft
            </button>
            <button type="button" className="button button-primary" disabled={busy} onClick={() => submitGuidance("published")}>
              <Send size={15} /> {busy ? "Publishing…" : "Publish / Share Report"}
            </button>
          </div>
        </section>
      )}

      {/* Preview Modal */}
      {previewOpen && (
        <Modal title="Recipient Visibility Preview" close={() => setPreviewOpen(null)} style={{ width: "min(680px, 95vw)" }}>
          <div className="panel-stack">
            <div className="section-tabs">
              <button type="button" className={previewOpen === "admin" ? "selected" : ""} onClick={() => setPreviewOpen("admin")}>
                Administrator View
              </button>
              <button type="button" className={previewOpen === "staff" ? "selected" : ""} onClick={() => setPreviewOpen("staff")}>
                Staff View
              </button>
              <button type="button" className={previewOpen === "student" ? "selected" : ""} onClick={() => setPreviewOpen("student")}>
                Student View
              </button>
            </div>

            {previewOpen === "student" ? (
              shareWithStudent ? (
                <div style={{ padding: 14, borderRadius: 10, background: "#f5f3ff", border: "1px solid #ddd6fe", display: "grid", gap: 8 }}>
                  <strong>{reportTitle || "Student Guidance"}</strong>
                  <p>{studentSummary || "No student summary entered yet."}</p>
                  {studentEncouragement && <p><strong>Encouragement:</strong> {studentEncouragement}</p>}
                  {studentStudyTips && <p><strong>Study Tips:</strong> {studentStudyTips}</p>}
                  {studentNextSteps && <p><strong>Next Steps:</strong> {studentNextSteps}</p>}
                </div>
              ) : (
                <Notice>Student sharing is disabled. Nothing from this report is visible in student-facing guidance.</Notice>
              )
            ) : (previewOpen === "admin" && !["admin", "admin_and_staff"].includes(recipientType)) ||
              (previewOpen === "staff" && !["staff", "specific_staff", "admin_and_staff"].includes(recipientType)) ? (
              <Notice>
                With current recipient scope ({recipientType.replaceAll("_", " ")}), this report is NOT visible to{" "}
                {previewOpen === "admin" ? "Administrators" : "Teaching Staff"}.
              </Notice>
            ) : (
              <div style={{ padding: 14, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)", display: "grid", gap: 8 }}>
                <strong>{reportTitle || "Guidance Report"}</strong>
                {guidanceSummary && <p><strong>Summary:</strong> {guidanceSummary}</p>}
                {includeObservations && Object.keys(selectedObservations).length > 0 && (
                  <p>
                    <strong>Observations:</strong>{" "}
                    {Object.values(selectedObservations).flat().join(", ")}
                  </p>
                )}
                {!includeManualNotes && <small style={{ color: "#059669" }}>Private assessment manual notes remain hidden.</small>}
                {includeManualNotes && <small style={{ color: "#b45309" }}>Selected section manual notes WILL be shared.</small>}
                {recommendedAcademic && <p><strong>Academic Support:</strong> {recommendedAcademic}</p>}
                {recommendedEmotional && <p><strong>Emotional Support:</strong> {recommendedEmotional}</p>}
                {classroomAdjustments && <p><strong>Classroom Adjustments:</strong> {classroomAdjustments}</p>}
                {teacherActionPoints && <p><strong>Teacher Action Points:</strong> {teacherActionPoints}</p>}
                {followupInstructions && <p><strong>Follow-up Instructions:</strong> {followupInstructions}</p>}
                {shareStressLevel && latestStress?.stress_level != null && (
                  <p><strong>Stress Level:</strong> Level {String(latestStress.stress_level)} ({stressDescriptor(Number(latestStress.stress_level))?.label})</p>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Access History Modal */}
      {historyReportId && (
        <Modal title="Access & Sharing History" close={() => setHistoryReportId(null)}>
          <div className="panel-stack">
            <div className="simple-list">
              {reportShares
                .filter(s => s.resource_id === historyReportId)
                .map(s => (
                  <div className="simple-item" key={s.id}>
                    <div>
                      <strong>Recipient: {String(s.recipient_type).replaceAll("_", " ")}</strong>
                      <small>
                        Shared: {String(s.shared_at ?? "").slice(0, 16)} ·{" "}
                        {s.revoked_at ? `Revoked: ${String(s.revoked_at).slice(0, 16)}` : s.is_active ? "Active" : "Inactive"}
                      </small>
                    </div>
                  </div>
                ))}
              {auditLogs
                .filter(l => l.resource_id === historyReportId)
                .map(l => (
                  <div className="simple-item" key={l.id}>
                    <div>
                      <strong>Audit event: {String(l.action)}</strong>
                      <small>{String(l.event_timestamp ?? "").slice(0, 19)}</small>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* Read-only Admin & Authorised Teaching Staff Portal View */
export function SharedGuidancePortal({
  data,
  viewerRole,
  demo,
}: {
  data: Data;
  viewerRole: "admin" | "staff";
  demo: boolean;
}) {
  const reports = useMemo(() => list(data, "shared_guidance_reports"), [data]);
  const students = useMemo(() => list(data, "students"), [data]);
  const batches = useMemo(() => list(data, "batches"), [data]);
  const classes = useMemo(() => list(data, "classes"), [data]);
  const batchById = useMemo(() => new Map(batches.map(b => [b.id, b])), [batches]);
  const studentById = useMemo(() => new Map(students.map(s => [s.id, s])), [students]);

  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeReport, setActiveReport] = useState<Item | null>(reports[0] ?? null);
  const [notice, setNotice] = useState("");

  const filtered = reports.filter(r => {
    const st = studentById.get(String(r.student_id));
    const batch = st ? batchById.get(String(st.batch_id)) : undefined;
    if (classFilter && String(batch?.class_id ?? "") !== classFilter) return false;
    if (batchFilter && String(batch?.id ?? "") !== batchFilter) return false;
    if (dateFilter && String(r.report_date ?? "") !== dateFilter) return false;
    if (statusFilter !== "all" && String(r.status ?? "") !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        String(st?.name ?? "").toLowerCase().includes(q) ||
        String(st?.admission_number ?? "").toLowerCase().includes(q) ||
        String(r.report_title ?? "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function downloadPdf(report: Item) {
    setNotice("");
    if (demo) {
      setNotice("In live Supabase mode, this downloads the recipient-scoped Guidance PDF containing only authorised sections.");
      return;
    }
    try {
      await fetchScopedPdf(
        viewerRole === "admin" ? "guidance_admin" : "guidance_staff",
        String(report.student_id),
        report.id
      );
    } catch (err) {
      setNotice((err as Error).message);
    }
  }

  return (
    <div className="panel-stack">
      <PageHeading
        title="Guidance Reports"
        detail={
          viewerRole === "admin"
            ? "Read-only view of psychologist guidance reports explicitly shared with Administrator."
            : "Read-only view of psychologist guidance reports explicitly shared with you for your assigned students."
        }
      />

      {notice && <Notice>{notice}</Notice>}

      <div className="filter-bar">
        <label className="search-field" style={{ flex: "1 1 240px" }}>
          <Search size={16} />
          <input
            aria-label="Search shared guidance reports"
            placeholder="Search student or report title…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select value={classFilter} onChange={e => { setClassFilter(e.target.value); setBatchFilter(""); }}>
          <option value="">All classes</option>
          {classes.map(c => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
        </select>
        <select value={batchFilter} onChange={e => setBatchFilter(e.target.value)}>
          <option value="">All batches</option>
          {batches.filter(b => !classFilter || b.class_id === classFilter).map(b => (
            <option key={b.id} value={b.id}>{rowName(data, "classes", b.class_id)} · {String(b.name)}</option>
          ))}
        </select>
        <input type="date" aria-label="Filter report date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="published">Published</option>
          <option value="updated">Updated</option>
        </select>
      </div>

      {filtered.length ? (
        <div className="dashboard-grid" style={{ alignItems: "start" }}>
          <section className="panel padded-panel">
            <div className="panel-head">
              <h2>Shared Reports ({filtered.length})</h2>
            </div>
            <div className="simple-list">
              {filtered.map(rep => {
                const st = studentById.get(String(rep.student_id));
                const batch = st ? batchById.get(String(st.batch_id)) : undefined;
                const selected = activeReport?.id === rep.id;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setActiveReport(rep)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: selected ? "2px solid #7c3aed" : "1px solid var(--line)",
                      background: selected ? "#f5f3ff" : "#fff",
                    }}
                  >
                    <div>
                      <strong style={{ display: "block" }}>{String(rep.report_title)}</strong>
                      <small style={{ color: "var(--muted)" }}>
                        {String(st?.name ?? "Student")} ·{" "}
                        {batch ? `${rowName(data, "classes", batch.class_id)} · ${String(batch.name)}` : "—"} ·{" "}
                        {String(rep.report_date)}
                      </small>
                    </div>
                    <span className="tag" style={{ textTransform: "capitalize" }}>{String(rep.status)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="panel padded-panel">
            {activeReport ? (
              <GuidanceDetailCard report={activeReport} data={data} onDownload={() => downloadPdf(activeReport)} />
            ) : (
              <Empty title="Select a report" text="Choose a shared report from the list to inspect authorised guidance." />
            )}
          </section>
        </div>
      ) : (
        <Empty
          title="No shared guidance reports"
          text="Only reports explicitly published and shared by the institution's psychologist appear here."
        />
      )}
    </div>
  );
}

export function GuidanceDetailCard({
  report,
  data,
  onDownload,
}: {
  report: Item;
  data: Data;
  onDownload?: () => void;
}) {
  const student = list(data, "students").find(s => s.id === report.student_id);
  const batch = student ? list(data, "batches").find(b => b.id === student.batch_id) : undefined;
  const content = (report.approved_content as Record<string, unknown> | undefined) ?? (report.approved_report_content as Record<string, unknown> | undefined) ?? {};
  const stressDesc = stressDescriptor(report.shared_stress_level as number | undefined);
  const obsRecord = (content.selected_observations as Record<string, string[]> | undefined) ?? {};

  return (
    <div className="panel-stack" style={{ gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div>
          <span className="tag" style={{ background: "#ede9fe", color: "#5b21b6", marginBottom: 6 }}>
            <FileCheck2 size={12} /> Psychologist Guidance Report ({String(report.status)})
          </span>
          <h2 style={{ margin: 0 }}>{String(report.report_title)}</h2>
          <p style={{ margin: "4px 0 0", fontSize: ".85rem" }}>
            {String(student?.name ?? "Student")} ({String(student?.admission_number ?? "—")}) ·{" "}
            {batch ? `${rowName(data, "classes", batch.class_id)} · ${String(batch.name)}` : ""} · Date:{" "}
            <strong>{String(report.report_date)}</strong>
          </p>
          <small style={{ color: "var(--muted)" }}>
            Shared by: {String(report.psychologist_name ?? "School Psychologist")}
            {report.psychologist_designation ? ` (${String(report.psychologist_designation)})` : ""}
          </small>
        </div>
        {onDownload && (
          <button type="button" className="button button-secondary" onClick={onDownload}>
            <Download size={15} /> Download Guidance PDF
          </button>
        )}
      </div>

      {stressDesc && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            background: stressDesc.bg,
            border: `1px solid ${stressDesc.border}`,
            color: stressDesc.color,
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: ".86rem",
          }}
        >
          <HeartPulse size={16} />
          <span>
            <strong>Authorised Stress Level:</strong> Level {stressDesc.value} — {stressDesc.label}
          </span>
        </div>
      )}

      {Boolean(content.guidance_summary) && (
        <div style={{ padding: 12, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)" }}>
          <strong style={{ display: "block", marginBottom: 4 }}>Guidance Summary</strong>
          <p style={{ margin: 0 }}>{String(content.guidance_summary)}</p>
        </div>
      )}

      {Object.keys(obsRecord).length > 0 && (
        <div style={{ padding: 12, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)" }}>
          <strong style={{ display: "block", marginBottom: 4 }}>Shared Assessment Observations</strong>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: ".86rem" }}>
            {Object.entries(obsRecord).map(([secKey, items]) => {
              const title = PSYCHOLOGY_SECTIONS.find(s => s.key === secKey)?.title ?? secKey;
              return (
                <li key={secKey}>
                  <strong>{title}:</strong> {(Array.isArray(items) ? items : []).join(", ")}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="form-grid">
        {Boolean(content.recommended_academic_support) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Academic Support</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4 }}>{String(content.recommended_academic_support)}</p>
          </div>
        )}
        {Boolean(content.recommended_emotional_support) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Emotional Support</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4 }}>{String(content.recommended_emotional_support)}</p>
          </div>
        )}
        {Boolean(content.recommended_classroom_adjustments) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Classroom Adjustments</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4 }}>{String(content.recommended_classroom_adjustments)}</p>
          </div>
        )}
        {Boolean(content.teacher_action_points) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Teacher Action Points</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4 }}>{String(content.teacher_action_points)}</p>
          </div>
        )}
      </div>

      {Boolean(content.followup_instructions) && (
        <div style={{ padding: 10, borderRadius: 8, background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1e40af", fontSize: ".84rem" }}>
          <strong>Follow-up Instructions:</strong> {String(content.followup_instructions)}
          {report.next_review_date ? ` (Next review: ${String(report.next_review_date)})` : ""}
        </div>
      )}
    </div>
  );
}

/* Individual Student Report Section 11: Student Stress Level (Permissions-enforced!) */
export function StudentStressLevelSection({ data, studentId }: { data: Data; studentId: string }) {
  const row = useMemo(() => {
    const all = list(data, "shared_student_stress");
    return all.find(r => (r.student_id === studentId || all.length === 1) && r.has_shared_stress === true);
  }, [data, studentId]);

  if (!row || !row.has_shared_stress || row.stress_level == null) {
    return (
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 12,
          padding: 16,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: ".98rem", color: "#0f172a" }}>Student Stress Level</h3>
          <p style={{ margin: "4px 0 0", fontSize: ".86rem", color: "#64748b" }}>No stress level has been shared.</p>
        </div>
      </div>
    );
  }

  const desc = stressDescriptor(Number(row.stress_level));
  const trend = Array.isArray(row.trend) ? (row.trend as { assessment_date: string; stress_level: number }[]) : [];

  return (
    <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: ".98rem", color: "#0f172a" }}>Student Stress Level</h3>
          <small style={{ color: "#64748b" }}>
            Assessment date: {String(row.assessment_date ?? "—")} · Last updated: {String(row.updated_at ?? "").slice(0, 10) || "—"}
          </small>
        </div>
        {desc && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 12px",
              borderRadius: 999,
              fontWeight: 700,
              fontSize: ".84rem",
              background: desc.bg,
              color: desc.color,
              border: `1px solid ${desc.border}`,
            }}
          >
            <i style={{ width: 9, height: 9, borderRadius: "50%", background: desc.swatch }} />
            Level {desc.value}: {desc.label}
          </span>
        )}
      </div>

      {Boolean(row.guidance_summary) && (
        <p style={{ margin: 0, fontSize: ".86rem", color: "#334155" }}>
          <strong>Psychologist Guidance:</strong> {String(row.guidance_summary)}
        </p>
      )}

      {trend.length > 0 && (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={160} minWidth={0}>
            <AreaChart data={trend} margin={{ left: -16, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} stroke="#edeaf5" />
              <XAxis dataKey="assessment_date" tick={{ fontSize: 10 }} />
              <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Area dataKey="stress_level" stroke="#ea580c" fill="#ffedd5" type="monotone" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* Individual Student Report Guidance Tab + Student-Facing Guidance View */
export function StudentGuidanceReportTab({
  data,
  studentId,
  demo,
  viewerRole = "admin",
}: {
  data: Data;
  studentId: string;
  demo: boolean;
  viewerRole?: "admin" | "staff";
}) {
  const sharedReports = useMemo(
    () => list(data, "shared_guidance_reports").filter(r => r.student_id === studentId),
    [data, studentId]
  );
  const studentFacing = useMemo(
    () => list(data, "student_approved_guidance").filter(r => r.student_id === studentId),
    [data, studentId]
  );
  const [notice, setNotice] = useState("");

  async function downloadScoped(type: "guidance_admin" | "guidance_staff" | "guidance_student", repId: string) {
    setNotice("");
    if (demo) {
      setNotice("In live Supabase mode, this exports the recipient-authorised Guidance PDF.");
      return;
    }
    try {
      await fetchScopedPdf(type, studentId, repId);
    } catch (err) {
      setNotice((err as Error).message);
    }
  }

  return (
    <div className="panel-stack" style={{ gap: 14 }}>
      {notice && <Notice>{notice}</Notice>}
      <StudentStressLevelSection data={data} studentId={studentId} />

      <div className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Authorised Guidance Reports ({sharedReports.length})</h2>
            <p>Only reports explicitly shared with your role by the school psychologist appear here.</p>
          </div>
        </div>
        {sharedReports.length ? (
          <div className="panel-stack" style={{ gap: 14 }}>
            {sharedReports.map(rep => (
              <div key={rep.id} style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <GuidanceDetailCard
                  report={rep}
                  data={data}
                  onDownload={() => downloadScoped(viewerRole === "admin" ? "guidance_admin" : "guidance_staff", rep.id)}
                />
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No guidance reports shared" text="No psychologist guidance reports have been shared for this student." />
        )}
      </div>

      {studentFacing.length > 0 && (
        <div className="panel padded-panel" style={{ borderColor: "#ddd6fe" }}>
          <div className="panel-head">
            <div>
              <h2>Student-Facing Guidance (Share with Student Approved)</h2>
              <p>Separately approved, age-appropriate guidance safe to review with the student.</p>
            </div>
          </div>
          <div className="panel-stack" style={{ gap: 12 }}>
            {studentFacing.map(sg => {
              const sc = (sg.student_approved_content as Record<string, unknown> | undefined) ?? {};
              return (
                <div key={sg.id} style={{ padding: 14, borderRadius: 10, background: "#f5f3ff", border: "1px solid #ddd6fe", display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <strong>{String(sg.report_title)} ({String(sg.report_date)})</strong>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => downloadScoped("guidance_student", sg.id)}
                    >
                      <Download size={14} /> Student Guidance PDF
                    </button>
                  </div>
                  {Boolean(sc.summary) && <p style={{ margin: 0 }}>{String(sc.summary)}</p>}
                  {Boolean(sc.encouragement_note) && <p style={{ margin: 0 }}><strong>Encouragement:</strong> {String(sc.encouragement_note)}</p>}
                  {Boolean(sc.study_tips) && <p style={{ margin: 0 }}><strong>Study Tips:</strong> {String(sc.study_tips)}</p>}
                  {Boolean(sc.next_steps) && <p style={{ margin: 0 }}><strong>Next Steps:</strong> {String(sc.next_steps)}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
