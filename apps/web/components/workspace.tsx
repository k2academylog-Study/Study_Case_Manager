"use client";
import { saveScmAcademicCommand, scmFetch, scmJson } from "@/lib/scm-browser";
import { scmPath } from "@/lib/scm-path";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Server } from "lucide-react";
import { MotionConfig } from "framer-motion";
import { AnimatedToast, PageTransition, SkeletonLoader } from "./motion";
import { list, modules, type ActorRole, type Data, type Item, type Role } from "@/lib/catalog";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { hasTamilSubjectAccess } from "@/lib/tamil-i18n";
import { demoStaffMessageRecipients, guidanceDemoReports, sharedStressDemo, staffDemo } from "@/lib/demo";
import { buildGuidanceRecord, saveGuidanceSchema, saveStressSchema } from "@/lib/psychology";
import {
  countUnreadGuidanceReports,
  guidanceReportToken,
  type GuidanceReadReceiptInput,
} from "@/lib/guidance-inbox";
import { provisionDemoRosters, rosterYear } from "@/lib/class-rosters";
import { applyDemo } from "@/lib/demo-command";
import { AssistantAgent, CommunicationAgent, PerformanceAgent } from "./agents";
import { ChapterPracticeAgent } from "./chapter-practice-agent";
import { Dashboard } from "./dashboard";
import { ModulePage, Modal, RecordForm, type RunCommand } from "./records";
import { SessionsPage, WorkRoster } from "./roster";
import { PersonPage, ReportPage } from "./reports";
import { RecordFile } from "./record-file";
import { SyllabusTree } from "./syllabus-tree";
import { SubjectsSyllabus } from "./subjects-syllabus";
import { SyllabusTracker } from "./syllabus-tracker";
import { migrateDemoSyllabusPlans } from "@/lib/syllabus-tracker-plans";
import { StudentObservationsPage } from "./student-observations";
import { UploadMarksPage } from "./upload-marks";
import { SchoolMarksPage } from "./school-marks";
import { IntegrationCheck } from "./integration-check";
import { AdminAccountCard } from "./admin-account-card";
import { AdminGuidancePinGate, GuidancePinCard } from "./guidance-pin-gate";
import { AcademicYearReset } from "./academic-year-reset";
import { WorkTopics } from "./work-topics";
import { Shell, type ShellNotification } from "./shell";
import { PsychologistManagement } from "./psychologist-admin";
import {
  PsychologistDashboard,
  PsychologistProfilePage,
  PsychologistStudentsPage,
  type PsychCommandRunner,
} from "./psychologist-portal";
import { PsychologyAssessmentForm } from "./psychologist-assessment";
import { PsychologistStudentDetailsPage } from "./psychologist-student-details";
import {
  AssessmentHistoryPage,
  FollowupManagementPage,
  StressLevelTrackingPage,
} from "./psychologist-tracking";
import { PsychologistGuidancePage, SharedGuidancePortal } from "./psychologist-guidance";
import { NotificationsInbox } from "./staff-messages";
import { Empty, Notice, PageHeading } from "./ui";

const CalendarPage = dynamic(() => import("./calendar").then(mod => mod.CalendarPage), {
  ssr: false,
  loading: () => <SkeletonLoader variant="calendar" label="Loading academic calendar" />,
});

type Query = { create?: string; student?: string; staff?: string; report?: string; recipient?: string; assessment?: string };

function cachedNotificationReads(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function applyPsychDemo(local: Data, command: Record<string, unknown>, psychologistId: string): Data {
  const op = String(command.operation ?? "");
  const payload = (command.payload as Record<string, unknown> | undefined) ?? {};
  const next = { ...local };

  if (op === "save-assessment") {
    const id = String(payload.id);
    const prevRows = list(local, "psychology_assessments").filter(r => r.id !== id);
    const row: Item = {
      id,
      psychologist_id: psychologistId,
      student_id: payload.student_id,
      academic_year_id: payload.academic_year_id,
      assessment_date: payload.assessment_date,
      assessment_month: payload.assessment_month,
      status: payload.status,
      overall_monthly_rating: payload.overall_monthly_rating,
      revision_number: payload.revision_number ?? 1,
      request_id: payload.request_id,
      created_at: new Date().toISOString(),
    };
    const secs = Array.isArray(payload.sections)
      ? payload.sections.map((s: Record<string, unknown>) => ({
        id: crypto.randomUUID(),
        assessment_id: id,
        section_key: s.section_key,
        selected_observations: s.selected_observations,
        observation_details: s.observation_details,
        manual_notes: s.manual_notes,
        is_completed: s.is_completed,
      }))
      : [];
    const ratings = Array.isArray(payload.monthly_ratings)
      ? payload.monthly_ratings.map((r: Record<string, unknown>) => ({
        id: crypto.randomUUID(),
        assessment_id: id,
        assessment_area: r.assessment_area,
        rating: r.rating,
      }))
      : [];
    next.psychology_assessments = [row, ...prevRows];
    next.psychology_assessment_sections = [
      ...list(local, "psychology_assessment_sections").filter(s => s.assessment_id !== id),
      ...secs,
    ];
    next.psychology_monthly_ratings = [
      ...list(local, "psychology_monthly_ratings").filter(r => r.assessment_id !== id),
      ...ratings,
    ];
    return next;
  }

  if (op === "save-stress") {
    const stress = saveStressSchema.parse(payload);
    const id = stress.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    next.student_stress_assessments = [
      {
        id,
        psychologist_id: psychologistId,
        student_id: stress.student_id,
        stress_level: stress.stress_level,
        assessment_date: stress.assessment_date,
        observation_source: stress.observation_source,
        confidential_notes: stress.confidential_notes,
        next_review_date: stress.next_review_date,
        created_at: now,
      },
      ...list(local, "student_stress_assessments"),
    ];
    const recipients = stress.visibility === "psychologist_only" || stress.stress_level === null
      ? []
      : stress.visibility === "specific_staff" ? stress.recipient_staff_ids ?? [] : [null];
    next.psychology_report_shares = [
      ...recipients.map(staffId => ({
        id: crypto.randomUUID(),
        psychologist_id: psychologistId,
        student_id: stress.student_id,
        resource_type: "stress_assessment",
        resource_id: id,
        recipient_type: stress.visibility,
        recipient_staff_id: staffId,
        approved_fields: { include_stress_level: true, include_stress_trend: stress.include_stress_trend },
        shared_at: now,
        is_active: true,
      })),
      ...list(local, "psychology_report_shares").map(share =>
        share.resource_type === "stress_assessment" && share.student_id === stress.student_id &&
          share.psychologist_id === psychologistId && share.is_active
          ? { ...share, is_active: false, revoked_at: now }
          : share
      ),
    ];
    return next;
  }

  if (op === "save-guidance") {
    const parsed = saveGuidanceSchema.parse(payload);
    const { report, shares } = buildGuidanceRecord(parsed);
    const now = new Date().toISOString();
    next.psychology_guidance_reports = [
      { ...report, psychologist_id: psychologistId, created_at: now, updated_at: now },
      ...list(local, "psychology_guidance_reports").filter(g => g.id !== report.id),
    ];
    next.student_approved_guidance = list(local, "student_approved_guidance").filter(g => g.id !== report.id);
    next.psychology_report_shares = [
      ...shares.map(share => ({
        ...share,
        id: crypto.randomUUID(),
        psychologist_id: psychologistId,
        student_id: report.student_id,
        resource_type: "guidance_report",
        resource_id: report.id,
        shared_at: now,
        is_active: true,
      })),
      ...list(local, "psychology_report_shares").map(share =>
        share.resource_id === report.id && share.is_active ? { ...share, is_active: false, revoked_at: now } : share
      ),
    ];
    return next;
  }

  if (op === "revoke-share") {
    const resourceId = String(command.resource_id);
    next.psychology_report_shares = list(local, "psychology_report_shares").map(s =>
      s.resource_id === resourceId ? { ...s, is_active: false, revoked_at: new Date().toISOString() } : s
    );
    next.psychology_guidance_reports = list(local, "psychology_guidance_reports").map(g =>
      g.id === resourceId ? { ...g, status: "access_revoked", share_with_student: false, section_permissions: {} } : g
    );
    if (command.resource_type === "guidance_report") {
      next.student_approved_guidance = list(local, "student_approved_guidance").filter(g => g.id !== resourceId);
    }
    return next;
  }

  if (op === "save-followup") {
    const id = String(payload.id);
    next.psychology_followups = [
      {
        id,
        psychologist_id: psychologistId,
        student_id: payload.student_id,
        assessment_id: payload.assessment_id,
        guidance_report_id: payload.guidance_report_id,
        scheduled_date: payload.scheduled_date,
        scheduled_time: payload.scheduled_time,
        purpose: payload.purpose,
        progress_notes: payload.progress_notes,
        confidential_notes: payload.confidential_notes,
        status: payload.status,
        created_at: new Date().toISOString(),
      },
      ...list(local, "psychology_followups").filter(f => f.id !== id),
    ];
    return next;
  }

  return next;
}

export function Workspace({
  role,
  actorRole,
  route,
  demo = false,
  source,
  name,
  institution,
  online = false,
  query,
  staffId,
  psychologistId,
  accountId,
}: {
  role: Role;
  actorRole?: ActorRole;
  route: string;
  demo?: boolean;
  source: Data;
  name: string;
  institution: string;
  online?: boolean;
  query: Query;
  staffId?: string | null;
  psychologistId?: string | null;
  accountId?: string;
}) {
  const effectiveRole: ActorRole = actorRole ?? role;
  const base = (demo ? "/demo" : "") + "/" + role;
  const router = useRouter();
  const [local, setLocal] = useState<Data>(source);
  const latestDemoData = useRef(source);
  const updateDemoData = useCallback((updated: Data) => {
    latestDemoData.current = updated;
    setLocal(updated);
  }, []);
  const [roster, setRoster] = useState<{ kind: "marks" | "assignments" | "student"; row: Item } | null>(null);
  const [feedback, setFeedback] = useState("");
  const [workTopics, setWorkTopics] = useState<{ kind: "assignments" | "assessments"; entry: Item } | null>(null);
  const storageKey = "study-case-manager-demo-v1";

  useEffect(() => {
    if (!demo) return;
    function loadDemo() {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) updateDemoData(provisionDemoRosters(migrateDemoSyllabusPlans(JSON.parse(saved) as Data)));
      } catch {
        /* Use the initial demonstration records if older browser storage is invalid. */
      }
    }
    loadDemo();
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey) loadDemo();
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [demo, updateDemoData]);

  useEffect(() => {
    if (demo || (effectiveRole === "admin" && route !== "notifications")) return;
    let active = true;
    let baseline: string | null | undefined;
    let lastCheckedAt = 0;
    let lastActivityAt = Date.now();

    const checkNotifications = async (force = false) => {
      if (!active || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - lastCheckedAt < 90_000) return;
      lastCheckedAt = now;
      try {
        const res = await scmFetch(`/api/academic/notifications?portal=${role}`, { cache: "no-store" });
        if (!res.ok || !active) return;
        const payload = (await res.json().catch(() => null)) as { latest?: string | null } | null;
        if (!payload || !active) return;
        const nextLatest = payload.latest ?? null;
        if (baseline === undefined) {
          baseline = nextLatest;
          return;
        }
        if (nextLatest !== baseline) {
          baseline = nextLatest;
          router.refresh();
        }
      } catch {}
    };

    const onActivity = () => {
      lastActivityAt = Date.now();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void checkNotifications(false);
      }
    };

    const interval = window.setInterval(() => {
      // Only poll while tab is visible AND user interacted within the last 5 minutes so Neon can scale to zero when idle.
      if (document.visibilityState === "visible" && Date.now() - lastActivityAt <= 5 * 60 * 1000) {
        void checkNotifications(true);
      }
    }, 120_000);

    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [demo, effectiveRole, role, route, router]);

  const data = useMemo<Data>(() => {
    if (!demo) {
      const current = rosterYear(source);
      const years = new Map(list(source, "academic_years").map(y => [y.id, y.name]));
      // Keep previous years available for reports and distinguish them in selectors.
      const batches = list(source, "batches").map(b =>
        b.is_class_roster && b.academic_year_id !== current?.id
          ? { ...b, name: b.name + " (" + years.get(String(b.academic_year_id)) + ")" }
          : b);
      const historical = (b: Item) => Number(b.is_class_roster && b.academic_year_id !== current?.id || false);
      return { ...source, batches: batches.sort((a, b) => historical(a) - historical(b)) };
    }
    if (effectiveRole === "staff") return staffDemo(local);
    if (effectiveRole === "admin") {
      return {
        ...local,
        shared_guidance_reports: guidanceDemoReports(local, "admin"),
        shared_student_stress: sharedStressDemo(local, "admin"),
        staff_message_recipients: demoStaffMessageRecipients(local),
        sent_staff_messages: list(local, "notifications").filter(row => row.staff_message_audience).slice(0, 10),
      };
    }
    const psychStaffId = staffId ?? undefined;
    return {
      ...local,
      notifications: list(local, "notifications").filter(message =>
        !message.staff_message_audience
          ? !message.staff_id || (psychStaffId ? message.staff_id === psychStaffId : false)
          : message.staff_message_audience === "all_staff" ||
          (Array.isArray(message.notification_staff_recipients) &&
            Boolean(psychStaffId) &&
            message.notification_staff_recipients.some((r: { staff_id?: string }) => r.staff_id === psychStaffId))
      ),
    };
  }, [demo, effectiveRole, local, source, staffId]);

  const settingsRow = list(data, "institution_settings")[0];
  const logoUrl =
    !demo && settingsRow?.logo_path
      ? `/scm/api/files?type=institution&id=${encodeURIComponent(String(settingsRow.id))}&v=${encodeURIComponent(String(settingsRow.logo_path))}&portal=${encodeURIComponent(role)}`
      : undefined;
  const hasTamilAccess = useMemo(
    () =>
      hasTamilSubjectAccess({
        role: effectiveRole,
        staffId,
        userName: name,
        staffList: list(data, "staff"),
        assignments: list(data, "staff_assignments"),
        subjects: list(data, "subjects"),
      }),
    [data, effectiveRole, name, staffId]
  );
  const tamilLangKey = `scm:staff-lang:${demo ? "demo" : staffId ?? accountId}`;
  const [tamilEnabled, setTamilEnabled] = useState(true);
  useEffect(() => {
    if (!hasTamilAccess) return;
    try {
      const saved = window.localStorage.getItem(tamilLangKey);
      setTamilEnabled(saved !== "en");
    } catch {
      setTamilEnabled(true);
    }
  }, [hasTamilAccess, tamilLangKey]);
  const toggleTamil = useCallback(() => {
    setTamilEnabled(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem(tamilLangKey, next ? "ta" : "en");
      } catch {}
      return next;
    });
  }, [tamilLangKey]);
  const notificationReadKey = `scm:user:notification-reads:${effectiveRole}:${demo ? "demo" : accountId}`;
  const [cachedReads, setCachedReads] = useState<{ key: string; ids: string[] } | null>(null);
  const markingNotifications = useRef(false);
  const notifications = useMemo(
    () => list(data, "notifications").slice().sort((a, b) => String(b.published_at ?? "").localeCompare(String(a.published_at ?? ""))),
    [data]
  );

  useEffect(() => {
    const load = () => setCachedReads({ key: notificationReadKey, ids: cachedNotificationReads(notificationReadKey) });
    load();
    const sync = (event: StorageEvent) => {
      if (event.key === notificationReadKey) load();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [notificationReadKey]);

  const readNotificationIds = useMemo(() => new Set([
    ...list(data, "notification_read_receipts").map(receipt => receipt.id),
    ...(cachedReads?.key === notificationReadKey ? cachedReads.ids : []),
  ]), [cachedReads, data, notificationReadKey]);

  const markNotificationsSeen = useCallback(async () => {
    if (effectiveRole === "admin" || cachedReads?.key !== notificationReadKey || markingNotifications.current) return;
    const unreadIds = notifications.filter(item => !readNotificationIds.has(item.id)).map(item => item.id);
    if (!unreadIds.length) return;

    markingNotifications.current = true;
    try {
      let confirmedIds = unreadIds;
      if (!demo) {
        const response = await scmFetch("/api/academic/notifications?portal=staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(unreadIds),
        });
        const result = await scmJson<{ readIds?: string[]; error?: string }>(response);
        if (!response.ok || !Array.isArray(result.readIds)) {
          throw new Error(result.error ?? "Could not mark notifications as read. Try again.");
        }
        confirmedIds = result.readIds;
      }

      if (confirmedIds.length === 0) return;
      const ids = [...new Set([...cachedReads.ids, ...cachedNotificationReads(notificationReadKey), ...confirmedIds])];
      try {
        localStorage.setItem(notificationReadKey, JSON.stringify(ids));
      } catch {
        // Live receipts are already saved on the server.
      }
      setCachedReads({ key: notificationReadKey, ids });
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not mark notifications as read. Try again.");
    } finally {
      markingNotifications.current = false;
    }
  }, [cachedReads, demo, effectiveRole, notificationReadKey, notifications, readNotificationIds]);

  useEffect(() => {
    if (route === "notifications") void markNotificationsSeen();
  }, [markNotificationsSeen, route]);

  const isUnreadItem = useCallback(
    (item: Item) => effectiveRole !== "admin" && route !== "notifications"
      && cachedReads?.key === notificationReadKey && !readNotificationIds.has(item.id),
    [cachedReads?.key, effectiveRole, notificationReadKey, readNotificationIds, route]
  );

  const unreadNotifications = useMemo(
    () => notifications.filter(isUnreadItem).length,
    [isUnreadItem, notifications]
  );

  const guidanceReadKey = `scm:user:guidance-reads:${effectiveRole}:${demo ? "demo" : accountId}`;
  const [cachedGuidanceReads, setCachedGuidanceReads] = useState<{ key: string; tokens: string[] } | null>(null);
  const markingGuidance = useRef(false);

  useEffect(() => {
    const load = () => setCachedGuidanceReads({ key: guidanceReadKey, tokens: cachedNotificationReads(guidanceReadKey) });
    load();
    const sync = (event: StorageEvent) => {
      if (event.key === guidanceReadKey) load();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [guidanceReadKey]);

  const readGuidanceTokens = useMemo(() => new Set([
    ...list(data, "guidance_report_read_receipts").map(receipt =>
      guidanceReportToken(receipt.id, receipt.version),
    ),
    ...(cachedGuidanceReads?.key === guidanceReadKey ? cachedGuidanceReads.tokens : []),
  ]), [cachedGuidanceReads, data, guidanceReadKey]);

  const guidanceInbox = useMemo(
    () => (effectiveRole === "admin" || effectiveRole === "staff")
      ? list(data, demo ? "shared_guidance_reports" : "shared_guidance_inbox")
      : [],
    [data, demo, effectiveRole],
  );

  const unreadGuidanceReports = useMemo(() => {
    if (effectiveRole !== "admin" && effectiveRole !== "staff") return 0;
    if (cachedGuidanceReads?.key !== guidanceReadKey) return 0;
    return countUnreadGuidanceReports(guidanceInbox, readGuidanceTokens);
  }, [cachedGuidanceReads?.key, effectiveRole, guidanceInbox, guidanceReadKey, readGuidanceTokens]);

  const markGuidanceReportsSeen = useCallback(async (items: GuidanceReadReceiptInput[]) => {
    if ((effectiveRole !== "admin" && effectiveRole !== "staff") || cachedGuidanceReads?.key !== guidanceReadKey) return;
    const unseenItems = items.filter(item => !readGuidanceTokens.has(guidanceReportToken(item.reportId, item.version)));
    if (!unseenItems.length || markingGuidance.current) return;

    markingGuidance.current = true;
    try {
      let confirmedTokens = unseenItems.map(item => guidanceReportToken(item.reportId, item.version));
      if (!demo) {
        const portalParam = effectiveRole === "admin" ? "admin" : "staff";
        const response = await scmFetch(`/api/guidance/read?portal=${portalParam}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(unseenItems),
        });
        if (!response.ok) return;
        const result = await scmJson<{ readTokens?: string[] }>(response);
        if (Array.isArray(result.readTokens) && result.readTokens.length) {
          confirmedTokens = result.readTokens;
        }
      }
      const nextTokens = [...new Set([...cachedGuidanceReads.tokens, ...cachedNotificationReads(guidanceReadKey), ...confirmedTokens])];
      try {
        localStorage.setItem(guidanceReadKey, JSON.stringify(nextTokens));
      } catch {}
      setCachedGuidanceReads({ key: guidanceReadKey, tokens: nextTokens });
    } catch {
      // Non-fatal: unread count remains until next sync if request fails.
    } finally {
      markingGuidance.current = false;
    }
  }, [cachedGuidanceReads, demo, effectiveRole, guidanceReadKey, readGuidanceTokens]);

  const notificationsPreview = useMemo<ShellNotification[]>(
    () =>
      notifications.slice(0, 5).map(item => ({
        id: String(item.id),
        title: String(item.title ?? "Notification"),
        body: item.body ? String(item.body) : undefined,
        published_at: item.published_at ? String(item.published_at) : undefined,
        sender: item.staff_message_sender ? String(item.staff_message_sender) : undefined,
        unread: isUnreadItem(item),
      })),
    [isUnreadItem, notifications]
  );

  const run: RunCommand = async command => {
    if (demo) {
      if (command.operation === "send-staff-message" && effectiveRole !== "admin") {
        throw new Error("Administrator access is required.");
      }
      if (command.operation === "invite") {
        const staffMember = list(latestDemoData.current, "staff").find(s => s.id === command.id);
        return {
          id: command.id,
          email: String(staffMember?.email || "staff@demo.edu"),
          name: String(staffMember?.name || "Staff Member"),
          temporaryPassword: "K2@Staff" + Math.floor(1000 + Math.random() * 9000) + "!",
          mustChangePassword: true,
        };
      }
      if (command.operation === "save" && command.module === "staff" && command.values.email) {
        const result = applyDemo(latestDemoData.current, command);
        updateDemoData(result);
        try {
          localStorage.setItem(storageKey, JSON.stringify(result));
        } catch {
          setFeedback("Saved for this session. Browser storage is unavailable.");
        }
        return {
          id: command.id,
          email: String(command.values.email),
          name: String(command.values.name || "Staff Member"),
          temporaryPassword: "K2@Staff" + Math.floor(1000 + Math.random() * 9000) + "!",
          mustChangePassword: true,
        };
      }
      const result = applyDemo(latestDemoData.current, command, name);
      updateDemoData(result);
      try {
        localStorage.setItem(storageKey, JSON.stringify(result));
      } catch {
        setFeedback("Saved for this session. Browser storage is unavailable.");
      }
      if (command.operation === "send-staff-message") {
        const sent = list(result, "notifications").find(row => row.id === command.message.requestId);
        return { id: sent?.id, count: sent?.staff_message_recipient_count };
      }
      if (command.operation === "school-marks") {
        const { exam } = command;
        const saved = list(result, "school_exams").find(row => row.batch_id === exam.batch_id &&
          row.exam_on === exam.exam_on && String(row.title).toLowerCase() === exam.title.toLowerCase());
        return { id: saved?.id };
      }
      return;
    }
    const result = await saveScmAcademicCommand(command, role, accountId);
    router.refresh();
    return result;
  };

  const runPsych: PsychCommandRunner = async payload => {
    if (demo) {
      const updated = applyPsychDemo(latestDemoData.current, payload, psychologistId ?? "00000000-0000-4000-8000-000000003001");
      updateDemoData(updated);
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {
        setFeedback("Saved for this demo session.");
      }
      return { saved: true };
    }
    const response = await scmFetch("/api/psychology", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await scmJson<{ error?: string; id?: string; saved?: boolean; status?: string }>(response, "Psychology request failed.");
    if (!response.ok) throw new Error(result.error);
    router.refresh();
    return result;
  };

  const permitted = (capability: string) =>
    role === "admin" || !list(data, "role_permissions").some(row => row.permission === capability && row.enabled === false);
  const enabled = online && list(data, "institution_settings")[0]?.ai_enabled === true && permitted("academic_assistant");
  const [first, second, third] = route.split("/");
  const create = query.create === "1";
  const isPerson = first === "students" || first === "staff";
  const isAi = first === "ai";
  const isReporting = first === "reports" || first === "reporting" || first === "analytics";

  const pageTabs =
    role === "admin" && isAi ? (
      <nav className="page-tabs" aria-label="AI agents navigation">
        <Link className={"page-tab " + (route === "ai" || route === "ai/assistant" ? "active" : "")} href={base + "/ai"}>
          Academic assistant
        </Link>
        <Link className={"page-tab " + (route === "ai/student-performance" ? "active" : "")} href={base + "/ai/student-performance"}>
          Student performance
        </Link>
        <Link className={"page-tab " + (route === "ai/communication" ? "active" : "")} href={base + "/ai/communication"}>
          Communication
        </Link>
        <Link className={"page-tab " + (route === "ai/interventions" ? "active" : "")} href={base + "/ai/interventions"}>
          Interventions
        </Link>
        <Link className={"page-tab " + (route === "ai/chapter-practice" ? "active" : "")} href={base + "/ai/chapter-practice"}>
          Chapter Practice
        </Link>
      </nav>
    ) : role === "admin" && isReporting ? (
      <nav className="page-tabs" aria-label="Reports and analytics navigation">
        <Link className={"page-tab " + (first === "reports" || first === "reporting" ? "active" : "")} href={base + "/reports"}>
          Report centre
        </Link>
        <Link className={"page-tab " + (first === "analytics" && second === "students" ? "active" : "")} href={base + "/analytics/students"}>
          Student analytics
        </Link>
        <Link className={"page-tab " + (first === "analytics" && second === "staff" ? "active" : "")} href={base + "/analytics/staff"}>
          Staff analytics
        </Link>
        <Link className={"page-tab " + (first === "analytics" && second === "academic" ? "active" : "")} href={base + "/analytics/academic"}>
          Academic analytics
        </Link>
      </nav>
    ) : null;

  let page: React.ReactNode;

  if (effectiveRole === "psychologist" && first === "psychology") {
    if (second === "dashboard") {
      page = <PsychologistDashboard data={data} base={base} psychologistId={psychologistId} name={name} />;
    } else if (second === "students") {
      page = <PsychologistStudentsPage data={data} base={base} demo={demo} psychologistId={psychologistId} initialStudentId={query.student} />;
    } else if (second === "student-details") {
      page = <PsychologistStudentDetailsPage key={query.student} data={data} demo={demo} psychologistId={psychologistId} accountId={accountId} initialStudentId={query.student} />;
    } else if (second === "assessment") {
      page = (
        <PsychologyAssessmentForm
          data={data}
          base={base}
          psychologistId={psychologistId}
          initialStudentId={query.student}
          initialAssessmentId={query.assessment}
          runPsych={runPsych}
        />
      );
    } else if (second === "history") {
      page = <AssessmentHistoryPage data={data} base={base} psychologistId={psychologistId} initialStudentId={query.student} />;
    } else if (second === "stress") {
      page = (
        <StressLevelTrackingPage
          data={data}
          base={base}
          psychologistId={psychologistId}
          initialStudentId={query.student}
          runPsych={runPsych}
        />
      );
    } else if (second === "guidance" || second === "shared") {
      page = (
        <PsychologistGuidancePage
          key={`${second}:${query.student ?? ""}:${query.assessment ?? ""}:${query.report ?? ""}`}
          data={data}
          demo={demo}
          psychologistId={psychologistId}
          initialStudentId={query.student}
          initialAssessmentId={query.assessment}
          initialReportId={query.report}
          sharedOnly={second === "shared"}
          runPsych={runPsych}
        />
      );
    } else if (second === "followups") {
      page = <FollowupManagementPage data={data} psychologistId={psychologistId} initialStudentId={query.student} runPsych={runPsych} />;
    } else if (second === "profile") {
      page = <PsychologistProfilePage data={data} psychologistId={psychologistId} name={name} />;
    } else {
      page = <div className="panel"><Empty title="Page not found" /></div>;
    }
  } else if (role === "admin" && route === "psychologists") {
    page = <PsychologistManagement data={data} base={base} demo={demo} />;
  } else if (route === "guidance-reports" && (role === "admin" || effectiveRole === "staff")) {
    const portalView = (
      <SharedGuidancePortal
        data={data}
        viewerRole={role === "admin" ? "admin" : "staff"}
        demo={demo}
        onReportsLoaded={markGuidanceReportsSeen}
      />
    );
    page = role === "admin"
      ? <AdminGuidancePinGate key="admin-guidance-pin" demo={demo}>{portalView}</AdminGuidancePinGate>
      : portalView;
  } else if (first === "dashboard" || first === "analytics") {
    page = (
      <Dashboard
        data={data}
        role={role}
        base={base}
        name={name}
        demo={demo}
        staffId={staffId}
        analytics={second}
        initialStudentId={second === "students" ? query.student : undefined}
        initialStaffId={second === "staff" ? query.staff ?? query.recipient : undefined}
        renderStudentReport={
          second === "students"
            ? (studentId: string) => (
              <ReportPage
                key={studentId}
                data={data}
                base={base}
                demo={demo}
                type="student"
                personId={studentId}
                defaultPeriod="month"
                embeddedAnalytics
                viewerRole={role}
              />
            )
            : undefined
        }
        renderStaffReport={
          second === "staff"
            ? (targetStaffId: string) => (
              <ReportPage
                key={targetStaffId}
                data={data}
                base={base}
                demo={demo}
                type="staff"
                personId={targetStaffId}
                defaultPeriod="month"
                embeddedAnalytics
                viewerRole={role}
              />
            )
            : undefined
        }
      />
    );
  } else if (first === "reports" || first === "reporting") {
    const type = second === "students" ? "student" : second === "staff" ? "staff" : undefined;
    const person = third && type ? list(data, type === "student" ? "students" : "staff").find(row => row.id === third) : undefined;
    page =
      third && !person ? (
        <div className="panel"><Empty title="Report subject not found" /></div>
      ) : (
        <ReportPage data={data} base={base} demo={demo} type={type} personId={third} viewerRole={role} />
      );
  } else if (isPerson && second) {
    const entry = list(data, first).find(row => row.id === second);
    const noun = first === "students" ? "student" : "staff member";
    if (second === "add" || (third === "edit" && entry)) {
      const back = base + "/" + first + (entry ? "/" + entry.id : "");
      page = (
        <>
          <PageHeading
            title={(entry ? "Edit " : "Add ") + noun}
            detail={entry ? "Update the profile and enrollment or employment status." : "Create a new institutional record."}
          >
            <Link className="button button-secondary" href={back}>
              Back
            </Link>
          </PageHeading>
          <div className="panel padded-panel">
            <RecordForm
              module={first}
              entry={entry}
              data={data}
              run={run}
              cancel={() => router.push(back)}
              onDone={() => router.push(base + "/" + first)}
            />
          </div>
        </>
      );
    } else page = entry ? <PersonPage module={first} entry={entry} data={data} base={base} demo={demo} run={run} /> : <div className="panel"><Empty title="Profile not found" /></div>;
  } else if (first === "calendar" || first === "timetable") page = <CalendarPage data={data} role={role} base={base} timetable={first === "timetable"} run={run} staffId={staffId} />;
  else if (first === "class-sessions" || first === "attendance") page = <SessionsPage data={data} attendance={first === "attendance"} run={run} create={create} editable={role === "admin" ? false : first === "class-sessions" ? true : permitted("record_sessions")} role={role} staffId={staffId} userName={name} />;
  else if (role === "admin" && first === "syllabus-tracker") page = <SyllabusTracker data={data} run={run} />;
  else if (role === "staff" && route === "student-observations") page = <StudentObservationsPage data={data} base={base} staffId={staffId} userName={name} run={run} create={create} />;
  else if (role === "staff" && route === "upload-marks") page = <UploadMarksPage data={data} demo={demo} staffId={staffId} userName={name} run={run} />;
  else if (effectiveRole === "staff" && route === "school-marks") {
    const schoolMarksStaffId = demo ? list(data, "staff").find(staff => staff.name === name)?.id : staffId;
    page = <SchoolMarksPage data={data} demo={demo} staffId={schoolMarksStaffId} accountId={accountId} run={run} />;
  }
  else if (first === "subjects" || first === "syllabus") page = <SubjectsSyllabus data={data} role={role} base={base} run={run} staffId={staffId} />;
  else if (role === "admin" && first === "assessments") page = <Dashboard data={data} role={role} base={base} name={name} demo={demo} />;
  else if (role === "admin" && first === "assignments") page = <div className="panel"><Empty title="Page not found" /></div>;
  else if (route === "ai" || route === "ai/assistant") page = <AssistantAgent key={accountId} enabled={enabled} base={base} role={role} accountId={accountId} />;
  else if (role === "admin" && route === "ai/chapter-practice") page = <ChapterPracticeAgent data={data} demo={demo} />;
  else if (route === "ai/student-performance") page = <PerformanceAgent key={accountId} data={data} base={base} enabled={enabled} demo={demo} accountId={accountId} />;
  else if (route === "ai/communication") page = <CommunicationAgent data={data} base={base} run={run} studentId={query.student} recipientId={query.recipient} />;
  else if (route === "notifications" && effectiveRole !== "admin") page = <NotificationsInbox data={data} />;
  else {
    const spec = modules[route];
    const rosterKind = route === "assignments" ? "assignments" : route === "assessments" || route === "marks" ? "marks" : route === "student-performance" ? "student" : null;
    const editable = Boolean(spec?.fields && (role === "admin" || (spec.staffWrite && permitted(route))));
    const staffSubjectScope = role === "staff" && route === "my-classes" ? resolveStaffSubjectScope(data, staffId, name) : null;
    page = spec ? (
      <>
        {staffSubjectScope && (
          <section className="panel padded-panel" style={{ marginBottom: 14 }}>
            <div className="panel-head" style={{ marginBottom: 10 }}>
              <div>
                <h2>Assigned subjects</h2>
                <p>Subjects assigned to your staff profile and active batch allocations</p>
              </div>
              <div className="row-field">
                <Link className="button button-secondary" href={base + "/syllabus"}>View syllabus</Link>
                <Link className="button button-primary" href={base + "/class-sessions?create=1"}>Record session</Link>
              </div>
            </div>
            {staffSubjectScope.handledSubjects.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {staffSubjectScope.handledSubjects.map(sub => {
                  const hasBatchAssignment = staffSubjectScope.assignments.some(a => a.subject_id === sub.id);
                  return (
                    <span
                      key={sub.id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "5px 12px",
                        borderRadius: 999,
                        fontSize: ".85rem",
                        fontWeight: 700,
                        background: "var(--cobalt-soft)",
                        color: "var(--cobalt-dark)",
                        border: "1px solid var(--cobalt-line)",
                      }}
                    >
                      {sub.name}
                      {hasBatchAssignment && (
                        <small style={{ color: "var(--cobalt-dark)", fontWeight: 600 }}>· Batch assigned</small>
                      )}
                    </span>
                  );
                })}
              </div>
            ) : (
              <p style={{ color: "var(--muted)", margin: 0 }}>No subjects have been assigned to your profile yet.</p>
            )}
          </section>
        )}
        <ModulePage
          module={route}
          data={data}
          base={base}
          editable={editable}
          run={run}
          create={create}
          staffId={staffId}
          userName={name}
          openTopics={editable && (route === "assignments" || route === "assessments") ? entry => setWorkTopics({ kind: route, entry }) : undefined}
          openRoster={
            rosterKind && (rosterKind === "student" || permitted(rosterKind === "marks" ? "assessments" : "assignments"))
              ? row => setRoster({ kind: rosterKind, row })
              : undefined
          }
        />
        {route === "syllabus" && (
          <div style={{ marginTop: 14 }}>
            <SyllabusTree data={data} />
          </div>
        )}
        {route === "settings" &&
          !demo &&
          list(data, "institution_settings").map(settings => (
            <section className="panel padded-panel" style={{ marginTop: 14 }} key={settings.id}>
              <div className="panel-head">
                <h2>Institution logo</h2>
              </div>
              <RecordFile type="institution" id={settings.id} exists={Boolean(settings.logo_path)} version={String(settings.logo_path ?? "")} />
            </section>
          ))}
        {route === "settings" && (
          <section className="panel padded-panel" style={{ marginTop: 14 }}>
            <div className="panel-head">
              <div>
                <h2>Integrations</h2>
                <p>Credentials are configured on the web and AI services.</p>
              </div>
              <span className="feature-icon cobalt">
                <Server size={20} />
              </span>
            </div>
            <IntegrationCheck online={online} />
          </section>
        )}
        {route === "settings" && effectiveRole === "admin" && !demo && (
          <AdminAccountCard onUpdated={message => setFeedback(message)} />
        )}
        {route === "settings" && effectiveRole === "admin" && (
          <GuidancePinCard demo={demo} onUpdated={message => setFeedback(message)} />
        )}
        {route === "settings" && effectiveRole === "admin" && (
          <AcademicYearReset
            academicYears={list(data, "academic_years")}
            run={run}
            onPurged={message => setFeedback(message)}
          />
        )}
      </>
    ) : (
      <div className="panel">
        <Empty title="Page not found" />
      </div>
    );
  }

  return (
    <Shell
      role={role}
      actorRole={effectiveRole}
      route={route}
      demo={demo}
      institution={institution}
      logoUrl={logoUrl}
      unreadNotifications={unreadNotifications}
      unreadGuidanceReports={unreadGuidanceReports}
      notificationsPreview={notificationsPreview}
      onMarkNotificationsRead={markNotificationsSeen}
      name={name}
      tamilAccess={hasTamilAccess}
      tamilEnabled={hasTamilAccess && tamilEnabled}
      onToggleTamil={toggleTamil}
    >
      <MotionConfig reducedMotion="user">
        <PageTransition routeKey={route}>
          {list(data, "dataset_limits").length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <Notice>This preview shows the most recent records within the workspace limit. Use a narrower reporting period for a complete PDF export.</Notice>
            </div>
          )}
          {feedback && (
            <div style={{ marginBottom: 14 }}>
              <AnimatedToast type="normal" onDismiss={() => setFeedback("")}>
                {feedback}
              </AnimatedToast>
            </div>
          )}
          {pageTabs}
          {page}
          {workTopics && <WorkTopics data={data} kind={workTopics.kind} entry={workTopics.entry} run={run} close={() => setWorkTopics(null)} />}
          {roster &&
            (roster.kind === "student" ? (
              <Modal
                title={String(roster.row.name) + " · performance"}
                close={() => setRoster(null)}
                style={{ maxWidth: 980, width: "min(980px, calc(100% - 16px))" }}
              >
                <ReportPage base={base} data={data} demo={demo} type="student" personId={roster.row.id} embedded viewerRole={role} />
              </Modal>
            ) : (
              <WorkRoster kind={roster.kind} parent={roster.row} data={data} demo={demo} run={run} close={() => setRoster(null)} />
            ))}
        </PageTransition>
      </MotionConfig>
    </Shell>
  );
}
