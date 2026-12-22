"use client";
import { scmFetch, scmJson } from "@/lib/scm-browser";


import { useEffect, useMemo, useState } from "react";
import { guidanceReportVersion } from "@/lib/guidance-inbox";
import { useRouter } from "next/navigation";
import {
  Ban,
  Download,
  Eye,
  FileCheck2,
  HeartPulse,
  History,
  Lock,
  Printer,
  RefreshCw,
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
  editableSectionPermissionsSchema,
  guidanceSectionBlocks,
  matchesGuidanceAudience,
  privateSectionPermission,
  recipientTypeEnum,
  sectionPermissionsSchema,
  stressDescriptor,
  type RecipientType,
  type SectionPermission,
  type SectionPermissions,
  type SectionKey,
} from "@/lib/psychology";
import { resolveAssignedStudents, type PsychCommandRunner } from "./psychologist-portal";
import { Modal } from "./records";
import { Empty, Notice, PageHeading } from "./ui";
import { useSharedGuidance, type SharedGuidanceErrors } from "./use-shared-guidance";

type PreviewAudience = "admin" | "staff";
type GuidanceObservations = Record<string, string[]>;
type GuidanceNotes = Record<string, string>;
type GuidanceRatings = Record<string, number | null>;

function assessmentSnapshot(sections: Item[], ratings: Item[], assessment?: Item) {
  const observations: GuidanceObservations = {};
  const notes: GuidanceNotes = {};
  const monthlyRatings: GuidanceRatings = {};
  if (!assessment) return { observations, notes, monthlyRatings };
  for (const row of sections.filter(section => section.assessment_id === assessment.id)) {
    const key = String(row.section_key);
    if (Array.isArray(row.selected_observations)) observations[key] = row.selected_observations.map(String);
    if (row.manual_notes) notes[key] = String(row.manual_notes);
  }
  for (const row of ratings.filter(rating => rating.assessment_id === assessment.id)) {
    monthlyRatings[String(row.assessment_area)] = row.rating == null ? null : Number(row.rating);
  }
  if (assessment.overall_monthly_rating != null) {
    monthlyRatings.overall_monthly_rating = Number(assessment.overall_monthly_rating);
  }
  return { observations, notes, monthlyRatings };
}

function savedSectionPermissions(report?: Item): SectionPermissions {
  const parsed = sectionPermissionsSchema.safeParse(report?.section_permissions);
  if (!parsed.success) return {};
  const permissions: SectionPermissions = {};
  for (const { key } of PSYCHOLOGY_SECTIONS) {
    const permission = parsed.data[key];
    if (!permission) continue;
    const audience = recipientTypeEnum.safeParse(permission.audience);
    permissions[key] = audience.success
      ? { ...permission, audience: audience.data }
      : { ...permission, audience: "psychologist_only", staff_ids: [] };
  }
  return permissions;
}

function writtenGuidanceRecipients(shares: Item[], report?: Item) {
  if (report?.status === "draft") {
    const content = report.approved_report_content as Record<string, unknown> | undefined;
    const draft = content?.draft_written_guidance_recipients as Record<string, unknown> | undefined;
    const audience = recipientTypeEnum.safeParse(draft?.audience).data ?? "psychologist_only";
    const staffIds = audience === "specific_staff" && Array.isArray(draft?.staff_ids) ? draft.staff_ids.map(String) : [];
    return { audience, staffIds };
  }
  const writtenShares = shares.filter(s =>
    s.resource_type === "guidance_report" && s.resource_id === report?.id && s.is_active && !s.revoked_at &&
    s.recipient_type !== "student" && (s.approved_fields as Record<string, unknown> | undefined)?.guidance_content !== false
  );
  return {
    audience: recipientTypeEnum.safeParse(writtenShares[0]?.recipient_type).data ?? "psychologist_only",
    staffIds: writtenShares.filter(s => s.recipient_staff_id).map(s => String(s.recipient_staff_id)),
  };
}

async function fetchScopedPdf(
  pdfType: "psych_assessment" | "guidance_private" | "guidance_admin" | "guidance_staff" | "guidance_student",
  studentId: string,
  targetId: string
) {
  const res = await scmFetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: pdfType, personId: studentId, templateId: targetId }),
  });
  if (!res.ok) {
    const json = await scmJson<{ error?: string }>(res, "PDF download failed.").catch(() => ({ error: "PDF download failed." }));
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
  const json = await scmJson<{ url?: string }>(res, "PDF download failed.");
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
  const [sectionPermissions, setSectionPermissions] = useState<SectionPermissions>(() => savedSectionPermissions(existingReport));
  const initialSnapshot = useMemo(
    () => assessmentSnapshot(allSections, allRatings, allAssessments.find(a => a.id === assessmentId && a.student_id === studentId)),
    [allSections, allRatings, allAssessments, assessmentId, studentId]
  );
  const [selectedObservations, setSelectedObservations] = useState<GuidanceObservations>(
    () => (existingContent.selected_observations as GuidanceObservations) ?? initialSnapshot.observations
  );
  const [manualNotesSnapshot, setManualNotesSnapshot] = useState<GuidanceNotes>(
    () => ({
      ...(Object.keys(sectionPermissions).length === 0 ? initialSnapshot.notes : {}),
      ...(existingContent.manual_notes as GuidanceNotes | undefined),
    })
  );
  const [monthlyRatings, setMonthlyRatings] = useState<GuidanceRatings>(
    () => ({
      ...(Object.keys(sectionPermissions).length === 0 ? initialSnapshot.monthlyRatings : {}),
      ...(existingContent.monthly_ratings as GuidanceRatings | undefined),
    })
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

  const [recipientType, setRecipientType] = useState<RecipientType>(
    () => writtenGuidanceRecipients(reportShares, existingReport).audience
  );
  const [recipientStaffIds, setRecipientStaffIds] = useState<string[]>(
    () => writtenGuidanceRecipients(reportShares, existingReport).staffIds
  );
  const [shareStressLevel, setShareStressLevel] = useState<boolean>(
    Boolean(existingReport?.share_stress_level)
  );
  const [shareStressTrend, setShareStressTrend] = useState<boolean>(
    Boolean(existingReport?.share_stress_trend)
  );

  const [previewOpen, setPreviewOpen] = useState<PreviewAudience | null>(null);
  const [previewStaffId, setPreviewStaffId] = useState("");
  const [historyReportId, setHistoryReportId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  const selectedStudent = students.find(s => s.id === studentId);
  const studentAssessments = allAssessments.filter(a => a.student_id === studentId);
  const latestStress = allStress.find(s => s.student_id === studentId && s.stress_level != null);
  const hasOlderSharing = reportShares.some(share =>
    share.resource_type === "guidance_report" && share.resource_id === reportId &&
    share.is_active && !share.revoked_at && !recipientTypeEnum.safeParse(share.recipient_type).success
  );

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

  function setSectionPermission(key: SectionKey, changes: Partial<SectionPermission>) {
    setSectionPermissions(prev => ({
      ...prev,
      [key]: { ...privateSectionPermission, ...prev[key], ...changes },
    }));
  }

  function loadFromAssessment(targetAssessId: string) {
    const assessment = studentAssessments.find(a => a.id === targetAssessId);
    const snapshot = assessmentSnapshot(allSections, allRatings, assessment);
    setAssessmentId(targetAssessId);
    setSelectedObservations(snapshot.observations);
    setManualNotesSnapshot(snapshot.notes);
    setMonthlyRatings(snapshot.monthlyRatings);
    setSectionPermissions({});
    if (assessment && !reportTitle.trim() && selectedStudent) {
      setReportTitle(`${String(selectedStudent.name)} — Guidance & Support Report`);
    }
  }

  function startNewReport(targetStudentId: string) {
    setReportId(crypto.randomUUID());
    setStudentId(targetStudentId);
    setAssessmentId("");
    setReportTitle("");
    setReportDate(today);
    setNextReviewDate("");
    setStatus("draft");
    setSelectedObservations({});
    setManualNotesSnapshot({});
    setMonthlyRatings({});
    setSectionPermissions({});
    setGuidanceSummary("");
    setRecommendedAcademic("");
    setRecommendedEmotional("");
    setClassroomAdjustments("");
    setTeacherActionPoints("");
    setFollowupInstructions("");
    setRecipientType("psychologist_only");
    setRecipientStaffIds([]);
    setShareStressLevel(false);
    setShareStressTrend(false);
    setPreviewStaffId("");
    setNotice({});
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
    const source = allAssessments.find(a => a.id === gr.assessment_id && a.student_id === gr.student_id);
    const snapshot = assessmentSnapshot(allSections, allRatings, source);
    const permissions = savedSectionPermissions(gr);
    setSelectedObservations((c.selected_observations as GuidanceObservations) ?? snapshot.observations);
    setManualNotesSnapshot({
      ...(Object.keys(permissions).length === 0 ? snapshot.notes : {}),
      ...(c.manual_notes as GuidanceNotes | undefined),
    });
    setMonthlyRatings({
      ...(Object.keys(permissions).length === 0 ? snapshot.monthlyRatings : {}),
      ...(c.monthly_ratings as GuidanceRatings | undefined),
    });
    setSectionPermissions(permissions);
    const { audience, staffIds } = writtenGuidanceRecipients(reportShares, gr);
    setRecipientType(audience);
    setRecipientStaffIds(staffIds);
    setPreviewStaffId("");
    setGuidanceSummary(String(c.guidance_summary ?? ""));
    setRecommendedAcademic(String(c.recommended_academic_support ?? ""));
    setRecommendedEmotional(String(c.recommended_emotional_support ?? ""));
    setClassroomAdjustments(String(c.recommended_classroom_adjustments ?? ""));
    setTeacherActionPoints(String(c.teacher_action_points ?? ""));
    setFollowupInstructions(String(c.followup_instructions ?? ""));
    setShareStressLevel(Boolean(gr.share_stress_level));
    setShareStressTrend(Boolean(gr.share_stress_trend));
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
    const sectionAccess = editableSectionPermissionsSchema.safeParse(sectionPermissions);
    if (!sectionAccess.success) {
      setNotice({ error: sectionAccess.error.issues[0].message });
      return;
    }

    setBusy(true);
    setNotice({});
    try {
      const nextStatus = targetStatus === "published" && (status === "published" || status === "updated")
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
        manual_notes: manualNotesSnapshot,
        monthly_ratings: monthlyRatings,
        section_permissions: sectionAccess.data,
        guidance_summary: guidanceSummary.trim(),
        recommended_academic_support: recommendedAcademic.trim(),
        recommended_emotional_support: recommendedEmotional.trim(),
        recommended_classroom_adjustments: classroomAdjustments.trim(),
        teacher_action_points: teacherActionPoints.trim(),
        followup_instructions: followupInstructions.trim(),
        shared_stress_level: shareStressLevel && latestStress?.stress_level != null ? Number(latestStress.stress_level) : null,
        share_stress_level: shareStressLevel,
        share_stress_trend: shareStressLevel && shareStressTrend,
        recipient_type: recipientType,
        recipient_staff_ids: recipientType === "specific_staff" ? recipientStaffIds : [],
        approved_fields: {
          include_stress_level: shareStressLevel,
          include_stress_trend: shareStressLevel && shareStressTrend,
          include_guidance_summary: Boolean(guidanceSummary.trim()),
          include_academic_support: Boolean(recommendedAcademic.trim()),
          include_emotional_support: Boolean(recommendedEmotional.trim()),
          include_classroom_adjustments: Boolean(classroomAdjustments.trim()),
          include_teacher_actions: Boolean(teacherActionPoints.trim()),
          include_followup_instructions: Boolean(followupInstructions.trim()),
        },
      };

      await runPsych({ operation: "save-guidance", payload });
      setStatus(nextStatus);
      setNotice({
        success:
          nextStatus === "draft"
            ? "Guidance report saved as Draft. Only the psychologist can view it."
            : recipientType === "psychologist_only" &&
              Object.values(sectionAccess.data).every(permission => permission.audience === "psychologist_only")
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
      if (targetReportId === reportId) {
        setStatus("access_revoked");
        setRecipientType("psychologist_only");
        setRecipientStaffIds([]);
        setSectionPermissions({});
      }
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

  async function downloadScopedPdf(pdfType: "psych_assessment" | "guidance_private", targetId: string, targetStudentId = studentId) {
    if (demo) {
      setNotice({ success: "In live database mode, this downloads a server-authorized confidential PDF filtered specifically to the chosen recipient." });
      return;
    }
    try {
      await fetchScopedPdf(pdfType, targetStudentId, targetId);
    } catch (err) {
      setNotice({ error: (err as Error).message });
    }
  }

  const assessmentSections = allSections.filter(s => s.assessment_id === assessmentId);
  const selectedSections = PSYCHOLOGY_SECTIONS.filter(({ key }) =>
    Boolean(selectedObservations[key]?.length || manualNotesSnapshot[key]?.trim() ||
      (key === "monthly_assessment" && Object.values(monthlyRatings).some(value => value != null)))
  ).map(({ key }) => key);
  const canPreviewWrittenGuidance = previewOpen !== null &&
    matchesGuidanceAudience(recipientType, previewOpen, recipientStaffIds, previewStaffId);
  const previewSections = PSYCHOLOGY_SECTIONS.filter(({ key }) => {
    const permission = sectionPermissions[key];
    return permission && previewOpen !== null &&
      matchesGuidanceAudience(permission.audience, previewOpen, permission.staff_ids, previewStaffId);
  }).map(({ key }) => key);
  const previewContent = {
    selected_sections: previewSections,
    selected_observations: Object.fromEntries(previewSections
      .filter(key => sectionPermissions[key]?.include_observations).map(key => [key, selectedObservations[key] ?? []])),
    manual_notes: Object.fromEntries(previewSections
      .filter(key => sectionPermissions[key]?.include_notes).map(key => [key, manualNotesSnapshot[key] ?? ""])),
    monthly_ratings: previewSections.includes("monthly_assessment") && sectionPermissions.monthly_assessment?.include_observations
      ? monthlyRatings : {},
  };

  return (
    <div className="panel-stack">
      <PageHeading
        title={sharedOnly ? "Shared Reports & Access Control" : "Guidance Reports & Selective Sharing"}
        detail={
          sharedOnly
            ? "Inspect active recipients, modify sharing permissions, revoke access immediately, and review access history."
            : "Prepare separately curated Guidance Reports and selectively share approved fields with Administrator or Teaching Staff views."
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
          background: "var(--cobalt-soft)",
          border: "1px solid var(--cobalt-line)",
          color: "var(--cobalt-dark)",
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
              onClick={() => startNewReport(studentId)}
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
                              <span key={sh.id} className="tag" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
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
                            onClick={() => downloadScopedPdf("guidance_private", gr.id, String(gr.student_id))}
                          >
                            <Download size={13} /> Private PDF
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
                disabled={guidanceReports.some(report => report.id === reportId)}
                onChange={e => startNewReport(e.target.value)}
              >
                {students.map(st => (
                  <option key={st.id} value={st.id}>
                    {String(st.name)} ({String(st.admission_number)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Import from Assessment (optional)</span>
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

          <fieldset className="stack-field" style={{ gap: 12, marginTop: 14 }}>
            <legend>Assessment Sections 1–8</legend>
            <p>Choose who can see each section when you publish. You can always see your notes and checked observations.</p>
            {PSYCHOLOGY_SECTIONS.map(section => {
              const { key, number, title } = section;
              const source = assessmentSections.find(row => row.section_key === key);
              const imported = Array.isArray(source?.selected_observations) ? source.selected_observations.map(String) : [];
              const checked = selectedObservations[key] ?? [];
              const choices = [...new Set([...imported, ...checked])];
              const permission = sectionPermissions[key] ?? privateSectionPermission;
              return (
                <div key={key} style={{ padding: 12, display: "grid", gap: 8, border: "1px solid var(--line)", borderRadius: 8 }}>
                  <div className="form-grid">
                    <strong>Section {number} · {title}</strong>
                    <label>
                      <span>Section {number} access</span>
                      <select
                        value={permission.audience}
                        onChange={e => setSectionPermission(key, { audience: e.target.value as RecipientType, staff_ids: [] })}
                      >
                        {RECIPIENT_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                  </div>
                  {permission.audience !== "psychologist_only" && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                      <label className="row-field">
                        <input type="checkbox" checked={permission.include_observations} onChange={e => setSectionPermission(key, { include_observations: e.target.checked })} />
                        {section.isMonthlyRating ? "Share checked observations and ratings" : "Share checked observations"}
                      </label>
                      <label className="row-field">
                        <input type="checkbox" checked={permission.include_notes} onChange={e => setSectionPermission(key, { include_notes: e.target.checked })} />
                        Share notes from this section
                      </label>
                    </div>
                  )}
                  {permission.audience === "specific_staff" && (
                    <fieldset>
                      <legend>Staff for section {number}</legend>
                      {eligibleStaffForStudent.length ? eligibleStaffForStudent.map(staff => (
                        <label key={staff.id} className="row-field">
                          <input
                            type="checkbox"
                            checked={permission.staff_ids.includes(staff.id)}
                            onChange={e => setSectionPermission(key, {
                              staff_ids: e.target.checked
                                ? [...permission.staff_ids, staff.id]
                                : permission.staff_ids.filter(id => id !== staff.id),
                            })}
                          />
                          {String(staff.name)}
                        </label>
                      )) : <small>No active staff assigned to this student’s batch.</small>}
                    </fieldset>
                  )}
                  {choices.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                      {choices.map(observation => (
                        <label key={observation} className="row-field">
                          <input type="checkbox" checked={checked.includes(observation)} onChange={e =>
                            setSelectedObservations(prev => ({
                              ...prev,
                              [key]: e.target.checked
                                ? [...checked, observation]
                                : checked.filter(value => value !== observation),
                            }))
                          } />
                          {observation}
                        </label>
                      ))}
                    </div>
                  )}
                  {section.isMonthlyRating && (
                    <GuidanceSectionList content={{ selected_sections: [key], monthly_ratings: monthlyRatings }} showTitles={false} />
                  )}
                  <label className="stack-field">
                    <span>Section {number} notes</span>
                    <textarea rows={2} style={{ minHeight: 64 }} value={manualNotesSnapshot[key] ?? ""} onChange={e =>
                      setManualNotesSnapshot(prev => ({ ...prev, [key]: e.target.value }))
                    } />
                  </label>
                </div>
              );
            })}
          </fieldset>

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

          {/* Sharing Configuration */}
          <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "#f8fafc", border: "1px solid #cbd5e1", display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <strong style={{ fontSize: ".94rem" }}>Written Guidance &amp; Stress Sharing</strong>
              <span className="tag" style={{ background: recipientType === "psychologist_only" ? "#f1f5f9" : "var(--cobalt-tint)" }}>
                <Lock size={12} /> Default: Private – Psychologist Only
              </span>
            </div>

            {hasOlderSharing && (
              <p>Saving this report replaces its previous sharing permissions with the selections below and in the assessment sections.</p>
            )}

            <div className="form-grid">
              <label>
                <span>Share written guidance with</span>
                <select value={recipientType} onChange={e => setRecipientType(e.target.value as typeof recipientType)}>
                  {RECIPIENT_TYPES.map(rt => (
                    <option key={rt.value} value={rt.value}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div style={{ display: "grid", gap: 6, fontSize: ".83rem" }}>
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
              <fieldset className="stack-field">
                <legend>Staff for written guidance</legend>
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
                            background: checked ? "var(--cobalt-tint)" : "#fff",
                            border: `1px solid ${checked ? "var(--cobalt)" : "var(--line)"}`,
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
              </fieldset>
            )}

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
            </div>

            {previewOpen === "staff" && (
              <label>
                <span>Preview as assigned staff member</span>
                <select value={previewStaffId} onChange={e => setPreviewStaffId(e.target.value)}>
                  <option value="">Choose staff</option>
                  {eligibleStaffForStudent.map(staff => <option key={staff.id} value={staff.id}>{String(staff.name)}</option>)}
                </select>
              </label>
            )}

            {!canPreviewWrittenGuidance && !previewSections.length ? (
              <Notice>This recipient has no access to this report.</Notice>
            ) : (
              <div className="panel-stack" style={{ padding: 14, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)", gap: 8 }}>
                <strong>{reportTitle || "Guidance Report"}</strong>
                <GuidanceSectionList content={previewContent} />
                {canPreviewWrittenGuidance && (
                  <>
                    {guidanceSummary && <p><strong>Summary</strong> {guidanceSummary}</p>}
                    {recommendedAcademic && <p><strong>Academic Support</strong> {recommendedAcademic}</p>}
                    {recommendedEmotional && <p><strong>Emotional Support</strong> {recommendedEmotional}</p>}
                    {classroomAdjustments && <p><strong>Classroom Adjustments</strong> {classroomAdjustments}</p>}
                    {teacherActionPoints && <p><strong>Teacher Action Points</strong> {teacherActionPoints}</p>}
                    {followupInstructions && <p><strong>Follow-up Instructions</strong> {followupInstructions}</p>}
                    {shareStressLevel && latestStress?.stress_level != null && (
                      <p><strong>Stress Level</strong> Level {String(latestStress.stress_level)} ({stressDescriptor(Number(latestStress.stress_level))?.label})</p>
                    )}
                  </>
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
  onReportsLoaded,
}: {
  data: Data;
  viewerRole: "admin" | "staff";
  demo: boolean;
  onReportsLoaded?: (items: Array<{ reportId: string; version: string }>) => void;
}) {
  const shared = useSharedGuidance(viewerRole, !demo);
  const reportsLoaded = demo || Boolean(shared.data && !shared.errors?.reports);
  const reports = list(demo ? data : shared.data ?? {}, "shared_guidance_reports");

  useEffect(() => {
    if (!reportsLoaded || !onReportsLoaded || !reports.length) return;
    onReportsLoaded(
      reports
        .filter(r => Boolean(r.id))
        .map(r => ({ reportId: String(r.id), version: guidanceReportVersion(r) })),
    );
  }, [onReportsLoaded, reports, reportsLoaded]);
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
  const [activeReportId, setActiveReportId] = useState(reports[0]?.id);
  const [viewerReport, setViewerReport] = useState<Item | null>(null);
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

  const activeReport = filtered.find(report => report.id === activeReportId) ?? filtered[0];

  async function downloadPdf(report: Item) {
    setNotice("");
    if (demo) {
      setNotice("In live database mode, this downloads the recipient-scoped Guidance PDF containing only authorised sections.");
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
      >
        {!demo && (
          <button type="button" className="button button-secondary" disabled={shared.refreshing} onClick={shared.refresh}>
            <RefreshCw size={15} /> Refresh reports
          </button>
        )}
      </PageHeading>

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

      {!demo && !shared.data ? (
        <p role="status">Loading shared guidance reports…</p>
      ) : shared.errors?.reports ? (
        <Notice type="error">Shared guidance reports could not be loaded.</Notice>
      ) : filtered.length ? (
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
                  <div
                    key={rep.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveReportId(rep.id)}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveReportId(rep.id);
                      }
                    }}
                    style={{
                      display: "grid",
                      gap: 10,
                      width: "100%",
                      textAlign: "left",
                      padding: "12px 14px",
                      borderRadius: 11,
                      cursor: "pointer",
                      border: selected ? "2px solid var(--cobalt)" : "1px solid var(--line)",
                      background: selected ? "var(--cobalt-soft)" : "#fff",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: "block" }}>{String(rep.report_title)}</strong>
                        <small style={{ color: "var(--muted)" }}>
                          {String(st?.name ?? "Student")} ·{" "}
                          {batch ? `${rowName(data, "classes", batch.class_id)} · ${String(batch.name)}` : "—"} ·{" "}
                          {String(rep.report_date)}
                        </small>
                      </div>
                      <span className="tag" style={{ textTransform: "capitalize" }}>{String(rep.status)}</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ padding: "6px 12px", fontSize: ".8rem" }}
                        onClick={e => {
                          e.stopPropagation();
                          setActiveReportId(rep.id);
                          setViewerReport(rep);
                        }}
                      >
                        <Eye size={14} /> View
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: "6px 12px", fontSize: ".8rem" }}
                        onClick={e => {
                          e.stopPropagation();
                          setActiveReportId(rep.id);
                          void downloadPdf(rep);
                        }}
                      >
                        <Download size={14} /> Download PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel padded-panel">
            {activeReport ? (
              <GuidanceDetailCard
                report={activeReport}
                data={data}
                onView={() => setViewerReport(activeReport)}
                onDownload={() => void downloadPdf(activeReport)}
              />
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

      {viewerReport && (
        <GuidanceReportViewerModal
          report={viewerReport}
          data={data}
          onClose={() => setViewerReport(null)}
          onDownload={() => void downloadPdf(viewerReport)}
        />
      )}
    </div>
  );
}

function GuidanceSectionList({ content, showTitles = true }: { content: Record<string, unknown>; showTitles?: boolean }) {
  return guidanceSectionBlocks(content).map(section => (
    <div key={section.key} style={showTitles ? { padding: 12, borderRadius: 8, border: "1px solid var(--line)" } : undefined}>
      {showTitles && <strong>Section {section.number} · {section.title}</strong>}
      {section.observations.length > 0 && (
        <ul style={{ margin: "4px 0", paddingLeft: 18 }}>
          {section.observations.map(observation => <li key={observation}>{observation}</li>)}
        </ul>
      )}
      {section.notes && <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{section.notes}</p>}
      {section.ratings.length > 0 && <p style={{ margin: "4px 0" }}>{section.ratings.join(" · ")}</p>}
    </div>
  ));
}

function GuidanceReportBody({ report }: { report: Item }) {
  const content = (report.approved_content as Record<string, unknown> | undefined) ?? {};
  const stressDesc = stressDescriptor(report.shared_stress_level as number | undefined);

  return (
    <>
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
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{String(content.guidance_summary)}</p>
        </div>
      )}

      <GuidanceSectionList content={content} />

      <div className="form-grid">
        {Boolean(content.recommended_academic_support) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Academic Support</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4, whiteSpace: "pre-wrap" }}>{String(content.recommended_academic_support)}</p>
          </div>
        )}
        {Boolean(content.recommended_emotional_support) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Emotional Support</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4, whiteSpace: "pre-wrap" }}>{String(content.recommended_emotional_support)}</p>
          </div>
        )}
        {Boolean(content.recommended_classroom_adjustments) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Recommended Classroom Adjustments</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4, whiteSpace: "pre-wrap" }}>{String(content.recommended_classroom_adjustments)}</p>
          </div>
        )}
        {Boolean(content.teacher_action_points) && (
          <div style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line)" }}>
            <strong style={{ fontSize: ".84rem" }}>Teacher Action Points</strong>
            <p style={{ fontSize: ".84rem", marginTop: 4, whiteSpace: "pre-wrap" }}>{String(content.teacher_action_points)}</p>
          </div>
        )}
      </div>

      {Boolean(content.followup_instructions) && (
        <div style={{ padding: 10, borderRadius: 8, background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1e40af", fontSize: ".84rem" }}>
          <strong>Follow-up Instructions:</strong> {String(content.followup_instructions)}
          {report.next_review_date ? ` (Next review: ${String(report.next_review_date)})` : ""}
        </div>
      )}
    </>
  );
}

/** In-page formatted report viewer modal for Admin & Authorised Staff. */
export function GuidanceReportViewerModal({
  report,
  data,
  onClose,
  onDownload,
}: {
  report: Item;
  data: Data;
  onClose: () => void;
  onDownload?: () => void;
}) {
  const student = list(data, "students").find(s => s.id === report.student_id);
  const batch = student ? list(data, "batches").find(b => b.id === student.batch_id) : undefined;
  const institution = String(list(data, "institution_settings")[0]?.institution_name ?? "Study Case Manager");

  return (
    <Modal
      title={String(report.report_title ?? "Guidance Report")}
      close={onClose}
      style={{ maxWidth: 840, width: "min(840px, calc(100% - 20px))" }}
    >
      <div className="panel-stack" style={{ gap: 14 }}>
        <div
          style={{
            padding: "16px 18px",
            borderRadius: 12,
            background: "linear-gradient(125deg, #0b1f4c 0%, #1d4ed8 72%, #dc2626 120%)",
            color: "#ffffff",
            display: "grid",
            gap: 6,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <span style={{ fontSize: ".74rem", fontWeight: 750, letterSpacing: ".06em", textTransform: "uppercase", color: "#dbeafe" }}>
              {institution} · Confidential Guidance Report
            </span>
            <span
              style={{
                padding: "3px 10px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.18)",
                border: "1px solid rgba(255,255,255,0.3)",
                fontSize: ".74rem",
                fontWeight: 700,
                textTransform: "capitalize",
              }}
            >
              {String(report.status ?? "published")}
            </span>
          </div>
          <h2 style={{ margin: 0, color: "#ffffff", fontSize: "1.25rem" }}>
            {String(report.report_title)}
          </h2>
          <div style={{ fontSize: ".85rem", color: "#eff6ff" }}>
            <strong>{String(student?.name ?? "Student")}</strong>
            {student?.admission_number ? ` (${String(student.admission_number)})` : ""}
            {batch ? ` · ${rowName(data, "classes", batch.class_id)} · ${String(batch.name)}` : ""}
            {" · "}Date: <strong>{String(report.report_date ?? "—")}</strong>
          </div>
          <div style={{ fontSize: ".8rem", color: "#dbeafe" }}>
            Prepared by: {String(report.psychologist_name ?? "School Psychologist")}
            {report.psychologist_designation ? ` (${String(report.psychologist_designation)})` : ""}
            {report.next_review_date ? ` · Next review: ${String(report.next_review_date)}` : ""}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "9px 12px",
            borderRadius: 9,
            background: "var(--cobalt-soft)",
            border: "1px solid var(--cobalt-line)",
            color: "var(--cobalt-dark)",
            fontSize: ".82rem",
          }}
        >
          <ShieldCheck size={16} style={{ flexShrink: 0 }} />
          <span>Only psychologist-authorised sections and guidance approved for your role are shown here.</span>
        </div>

        <GuidanceReportBody report={report} />

        <div className="form-actions no-print" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
          <button type="button" className="button button-secondary" onClick={() => window.print()}>
            <Printer size={15} /> Print
          </button>
          {onDownload && (
            <button type="button" className="button button-secondary" onClick={onDownload}>
              <Download size={15} /> Download PDF
            </button>
          )}
          <button type="button" className="button button-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function GuidanceDetailCard({
  report,
  data,
  onDownload,
  onView,
}: {
  report: Item;
  data: Data;
  onDownload?: () => void;
  onView?: () => void;
}) {
  const student = list(data, "students").find(s => s.id === report.student_id);
  const batch = student ? list(data, "batches").find(b => b.id === student.batch_id) : undefined;
  const [internalOpen, setInternalOpen] = useState(false);

  const handleView = () => {
    if (onView) {
      onView();
    } else {
      setInternalOpen(true);
    }
  };

  return (
    <div className="panel-stack" style={{ gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div>
          <span className="tag" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)", marginBottom: 6 }}>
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
        <div className="row-field" style={{ gap: 8 }}>
          <button type="button" className="button button-primary" onClick={handleView}>
            <Eye size={15} /> View
          </button>
          {onDownload && (
            <button type="button" className="button button-secondary" onClick={onDownload}>
              <Download size={15} /> Download Guidance PDF
            </button>
          )}
        </div>
      </div>

      <GuidanceReportBody report={report} />

      {!onView && internalOpen && (
        <GuidanceReportViewerModal
          report={report}
          data={data}
          onClose={() => setInternalOpen(false)}
          onDownload={onDownload}
        />
      )}
    </div>
  );
}

/* Individual Student Report Section 11: Student Stress Level (Permissions-enforced!) */
export function StudentStressLevelSection({ data, studentId, unavailable }: {
  data: Data;
  studentId: string;
  unavailable?: boolean;
}) {
  const row = list(data, "shared_student_stress").find(r => r.student_id === studentId && r.has_shared_stress === true);

  if (unavailable) return <Notice type="error">The shared stress level could not be loaded.</Notice>;

  if (!row || row.stress_level == null) {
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
              <CartesianGrid vertical={false} stroke="var(--line)" />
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
  errors,
}: {
  data: Data;
  studentId: string;
  demo: boolean;
  viewerRole?: "admin" | "staff";
  errors?: SharedGuidanceErrors;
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
  const [viewingStudentGuidance, setViewingStudentGuidance] = useState<Item | null>(null);

  async function downloadScoped(type: "guidance_admin" | "guidance_staff" | "guidance_student", repId: string) {
    setNotice("");
    if (demo) {
      setNotice("In live database mode, this exports the recipient-authorised Guidance PDF.");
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
      <StudentStressLevelSection data={data} studentId={studentId} unavailable={errors?.stress} />

      <div className="panel padded-panel">
        <div className="panel-head">
          <div>
            <h2>Authorised Guidance Reports ({sharedReports.length})</h2>
            <p>Only reports explicitly shared with your role by the school psychologist appear here.</p>
          </div>
        </div>
        {errors?.reports ? (
          <Notice type="error">Shared guidance reports could not be loaded.</Notice>
        ) : sharedReports.length ? (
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

      {errors?.studentGuidance && <Notice type="error">Previously approved student guidance could not be loaded.</Notice>}
      {studentFacing.length > 0 && (
        <div className="panel padded-panel" style={{ borderColor: "var(--cobalt-line)" }}>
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
                <div key={sg.id} style={{ padding: 14, borderRadius: 10, background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)", display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <strong>{String(sg.report_title)} ({String(sg.report_date)})</strong>
                    <div className="row-field" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => setViewingStudentGuidance(sg)}
                      >
                        <Eye size={14} /> View
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => downloadScoped("guidance_student", sg.id)}
                      >
                        <Download size={14} /> Student Guidance PDF
                      </button>
                    </div>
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

      {viewingStudentGuidance && (() => {
        const sc = (viewingStudentGuidance.student_approved_content as Record<string, unknown> | undefined) ?? {};
        return (
          <Modal
            title={String(viewingStudentGuidance.report_title ?? "Student-Facing Guidance")}
            close={() => setViewingStudentGuidance(null)}
            style={{ maxWidth: 700, width: "min(700px, calc(100% - 20px))" }}
          >
            <div className="panel-stack" style={{ gap: 12 }}>
              <div
                style={{
                  padding: "14px 16px",
                  borderRadius: 12,
                  background: "linear-gradient(125deg, #0b1f4c 0%, #1d4ed8 100%)",
                  color: "#ffffff",
                }}
              >
                <small style={{ color: "#dbeafe", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em" }}>
                  Student-Facing Guidance · {String(viewingStudentGuidance.report_date ?? "—")}
                </small>
                <h2 style={{ margin: "4px 0 0", color: "#ffffff", fontSize: "1.18rem" }}>
                  {String(viewingStudentGuidance.report_title)}
                </h2>
              </div>
              {Boolean(sc.summary) && (
                <div style={{ padding: 12, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--line)" }}>
                  <strong style={{ display: "block", marginBottom: 4 }}>Summary</strong>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{String(sc.summary)}</p>
                </div>
              )}
              {Boolean(sc.encouragement_note) && (
                <div style={{ padding: 12, borderRadius: 10, background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)" }}>
                  <strong style={{ display: "block", marginBottom: 4, color: "var(--cobalt-dark)" }}>Encouragement</strong>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{String(sc.encouragement_note)}</p>
                </div>
              )}
              {Boolean(sc.study_tips) && (
                <div style={{ padding: 12, borderRadius: 10, border: "1px solid var(--line)" }}>
                  <strong style={{ display: "block", marginBottom: 4 }}>Study Tips</strong>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{String(sc.study_tips)}</p>
                </div>
              )}
              {Boolean(sc.next_steps) && (
                <div style={{ padding: 12, borderRadius: 10, border: "1px solid var(--line)" }}>
                  <strong style={{ display: "block", marginBottom: 4 }}>Next Steps</strong>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{String(sc.next_steps)}</p>
                </div>
              )}
              <div className="form-actions no-print" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <button type="button" className="button button-secondary" onClick={() => window.print()}>
                  <Printer size={15} /> Print
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void downloadScoped("guidance_student", viewingStudentGuidance.id)}
                >
                  <Download size={14} /> Download PDF
                </button>
                <button type="button" className="button button-primary" onClick={() => setViewingStudentGuidance(null)}>
                  Close
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
