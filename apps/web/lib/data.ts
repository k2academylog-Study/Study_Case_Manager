import "server-only";
import { EXAM_REMINDER_DAYS } from "./exam-schedule";
import { actor, type Portal } from "./db";
import { modules, list, type Data, type Item } from "./catalog";
import { computeAttendanceStreaks, resolveAbsenceStreakRules, type AbsenceEventRecord } from "./attendance-streaks";
import { execWithContext, getPool } from "./neon-client";
import { guidanceReportVersion, readGuidanceReceiptTokens } from "./guidance-inbox";
import { scopeDataForStaff } from "./staff-subjects";
import { filterTimetableEntriesForStaff } from "./timetable-slots";
import { dateKey, relativeDate } from "./metrics";

type DataOptions = { limit?: number; from?: string; to?: string; studentId?: string; portal?: Portal };

const periodKeys: Record<string, { field: string; parent?: string; timestamp?: boolean }> = {
  class_sessions: { field: "date" },
  timetable_entries: { field: "starts_at", timestamp: true },
  assessments: { field: "assessment_on" },
  assignments: { field: "assigned_on" },
  calendar_events: { field: "starts_at", timestamp: true },
  attendance_records: { parent: "class_sessions", field: "date" },
  student_observations: { field: "observed_on" },
  session_topics: { parent: "class_sessions", field: "date" },
  session_subtopics: { parent: "class_sessions", field: "date" },
  assessment_scores: { parent: "assessments", field: "assessment_on" },
  assignment_submissions: { parent: "assignments", field: "assigned_on" },
  communication_campaigns: { field: "created_at", timestamp: true },
  communication_delivery_logs: { field: "occurrence", timestamp: true },
  ai_analysis_results: { field: "created_at", timestamp: true },
};

const studentTables = new Set([
  "student_enrollments",
  "attendance_records",
  "student_observations",
  "assessment_scores",
  "assignment_submissions",
  "academic_interventions",
]);

const base = [
  "institutions",
  "institution_settings",
  "classes",
  "batches",
  "subjects",
  "academic_years",
  "staff",
  "staff_assignments",
  "role_permissions",
  "notifications",
];

const records = [
  "students",
  "student_enrollments",
  "timetable_entries",
  "class_sessions",
  "attendance_records",
  "student_observations",
  "session_topics",
  "session_subtopics",
  "assignments",
  "assignment_submissions",
  "assessments",
  "assessment_scores",
  "syllabi",
  "chapters",
  "topics",
  "subtopics",
  "topic_progress",
  "syllabus_targets",
  "calendar_events",
  "notifications",
];

const usages: Record<string, string[]> = {
  students: ["students", "student_enrollments"],
  batches: ["students", "student_enrollments"],
  staff: ["staff"],
  psychologists: ["students", "staff", "psychologist_profiles", "psychologist_scope_assignments", "psychologist_student_assignments", "profiles"],
  "staff-permissions": ["role_permissions"],
  "guidance-reports": ["students", "student_enrollments"],
  "class-sessions": [
    "students",
    "student_enrollments",
    "timetable_entries",
    "class_sessions",
    "attendance_records",
    "student_observations",
    "session_topics",
    "session_subtopics",
    "topic_progress",
    "syllabi",
    "chapters",
    "topics",
    "subtopics",
    "assignments",
    "assignment_submissions",
    "assignment_topics",
  ],
  attendance: [
    "students",
    "student_enrollments",
    "timetable_entries",
    "class_sessions",
    "attendance_records",
    "student_observations",
    "session_topics",
    "session_subtopics",
    "topic_progress",
    "syllabi",
    "chapters",
    "topics",
    "subtopics",
    "assignments",
    "assignment_submissions",
    "assignment_topics",
  ],
  "student-observations": ["students", "student_enrollments", "class_sessions", "student_observations"],
  "upload-marks": [
    "students",
    "student_enrollments",
    "assessments",
    "assessment_scores",
    "assessment_topics",
    "assessment_questions",
    "assessment_question_scores",
    "assignments",
    "assignment_submissions",
    "assignment_topics",
    "syllabi",
    "chapters",
    "topics",
  ],
  syllabus: ["syllabi", "chapters", "topics", "subtopics", "topic_progress", "syllabus_targets"],
  "syllabus-tracker": ["class_sessions", "session_topics", "session_subtopics", "syllabi", "chapters", "topics", "subtopics", "topic_progress", "syllabus_targets", "syllabus_tracker_plans"],
  assignments: ["assignments", "assignment_submissions", "student_enrollments", "students", "assignment_topics", "syllabi", "chapters", "topics"],
  assessments: ["assessments", "assessment_scores", "assessment_topics", "assessment_questions", "assessment_question_scores", "student_enrollments", "students", "syllabi", "chapters", "topics"],
  marks: ["assessments", "assessment_scores", "assessment_questions", "assessment_question_scores", "student_enrollments", "students"],
  timetable: ["timetable_entries", "calendar_events", "assignments", "assessments", "topic_progress", "topics", "syllabus_targets"],
  calendar: ["timetable_entries", "calendar_events", "assignments", "assessments", "topic_progress", "topics", "syllabus_targets"],
  "ai/student-performance": ["students", "student_enrollments", "ai_analysis_results"],
  "ai/communication": ["students"],
  "ai/chapter-practice": ["chapters", "chapter_practice_reminders"],
  "ai/interventions": ["students", "academic_interventions"],
  ai: ["students", "ai_analysis_results"],
  "ai/assistant": ["students", "ai_analysis_results"],
  reporting: ["generated_reports", "report_templates", "students", "staff"],
  chapters: ["syllabi", "chapters"],
  topics: ["chapters", "topics"],
  subtopics: ["topics", "subtopics"],
};

const psychologyTables = [
  "institutions",
  "institution_settings",
  "academic_years",
  "classes",
  "batches",
  "students",
  "student_enrollments",
  "staff",
  "staff_assignments",
  "notifications",
  "psychologist_profiles",
  "psychologist_scope_assignments",
  "psychologist_student_assignments",
  "psychology_assessments",
  "psychology_assessment_sections",
  "psychology_monthly_ratings",
  "student_stress_assessments",
  "psychology_guidance_reports",
  "psychology_report_shares",
  "psychology_followups",
  "psychology_audit_logs",
];

async function loadNotificationReadReceipts(data: Data, user: NonNullable<Awaited<ReturnType<typeof actor>>>) {
  const ids = list(data, "notifications").map(notification => notification.id);
  if (user.role === "admin" || !ids.length) return;
  const { data: receipts, error } = await user.client
    .from("notification_read_receipts")
    .select("notification_id")
    .eq("institution_id", user.institution_id)
    .eq("user_id", user.userId)
    .in("notification_id", ids);
  if (error) {
    // Keep the workspace available while the receipt migration is being deployed.
    console.warn("Notification read receipts could not be loaded:", error.code);
    return;
  }
  data.notification_read_receipts = (receipts ?? []).map((row: { notification_id: string }) => ({ id: row.notification_id }));
}

async function loadGuidanceInboxAndReceipts(data: Data, user: NonNullable<Awaited<ReturnType<typeof actor>>>) {
  if (user.role !== "admin" && user.role !== "staff") return;
  try {
    const [{ data: sharedRows, error: sharedError }, receiptRows] = await Promise.all([
      user.client.rpc("read_shared_guidance_reports", { p_student_id: null }),
      readGuidanceReceiptTokens(getPool(), {
        institutionId: user.institution_id,
        userId: user.userId,
      }).catch(() => []),
    ]);
    if (!sharedError && Array.isArray(sharedRows)) {
      data.shared_guidance_inbox = sharedRows.map((row: Record<string, unknown>) => ({
        id: String(row.id ?? ""),
        version: guidanceReportVersion(row),
      }));
    }
    if (receiptRows.length) {
      data.guidance_report_read_receipts = receiptRows.map(row => ({
        id: row.id,
        version: row.version,
      }));
    }
  } catch (error) {
    console.warn("Guidance inbox summary could not be loaded:", (error as Error)?.message);
  }
}

export async function loadData(route: string, options: DataOptions = {}): Promise<Data> {
  const user = await actor(options.portal);
  if (!user) return {};

  const [root, segment, personId] = route.split("/");
  const limit = options.limit ?? 5000;
  const studentId =
    options.studentId ??
    (root === "students" && /^[a-f0-9-]{36}$/i.test(segment ?? "")
      ? segment
      : root === "reports" && segment === "students"
      ? personId
      : undefined);

  // Student Details fetches academic history for the selected student on demand.
  if (user.role === "psychologist") {
    const builders = psychologyTables.map(table => {
      const columns =
        table === "students"
          ? "id,name,batch_id,admission_number,stream,academic_status,active,created_at"
            + (route === "psychology/student-details" ? ",school_name" : "")
          : "*";
      let q = user.client.from(table).select(columns);
      if (table === "psychology_audit_logs") {
        q = q.order("event_timestamp", { ascending: false });
      } else if (!["psychologist_scope_assignments", "psychologist_student_assignments"].includes(table)) {
        q = q.order("created_at", { ascending: false });
      }
      return q.limit(limit);
    });
    const results = await user.client.batchSelect(builders);
    const entries = psychologyTables.map((table, idx) => {
      const { data, error } = results[idx];
      if (error) {
        console.error("psychologist loadData error on table:", table, error);
        throw new Error("Psychologist records could not be loaded.");
      }
      return [table, (data ?? []) as unknown as Item[]] as const;
    });
    const data = Object.fromEntries(entries);
    data.dataset_limits = [];
    await loadNotificationReadReceipts(data, user);
    return data;
  }

  const dashboardRecords = records.filter(
    t => !["student_observations", "session_topics", "session_subtopics"].includes(t)
  );
  const everything =
    ["reporting", "reports", "analytics", "student-performance"].includes(root) ||
    /^students\/[^/]+$/.test(route) ||
    /^staff\/[^/]+$/.test(route);

  const tables = new Set([
    ...base,
    ...(root === "dashboard" ? dashboardRecords : everything ? records : usages[route] ?? usages[root] ?? []),
    ...(root === "reports" || root === "analytics"
      ? [
          "generated_reports",
          "ai_analysis_results",
          "academic_interventions",
          "communication_campaigns",
          "communication_delivery_logs",
          "report_templates",
          "assessment_questions",
          "assessment_question_scores",
          "assignment_topics",
          "assessment_topics",
        ]
      : []),
    ...(root === "dashboard" && user.role === "admin" ? ["ai_analysis_results"] : []),
  ]);

  if (user.role === "admin" && root === "psychologists") {
    tables.add("psychologist_profiles");
    tables.add("psychologist_scope_assignments");
    tables.add("psychologist_student_assignments");
    tables.add("profiles");
  }
  if (["dashboard", "calendar", "timetable"].includes(root) && (user.role === "staff" || user.role === "admin")) {
    tables.add("school_exam_schedule");
  }
  if (user.role === "staff" && (root === "dashboard" || root === "syllabus")) {
    tables.add("syllabus_tracker_plans");
  }

  const optionalTables = new Set([
    "chapter_practice_reminders",
    "school_exam_schedule",
    "syllabus_tracker_plans",
    "psychologist_profiles",
    "psychologist_scope_assignments",
    "psychologist_student_assignments",
    "profiles",
  ]);
  const noCreatedAtTables = new Set([
    "psychologist_scope_assignments",
    "psychologist_student_assignments",
  ]);

  const exact = modules[route] ?? modules[root];
  if (exact) tables.add(exact.table);

  const limited: string[] = [];
  const tableList = [...tables];

  const capFor = (table: string) => {
    if (table === "ai_analysis_results" && root === "dashboard") return 1;
    // A complete academic year across all seven grades can exceed 5,000 lessons.
    if (table === "timetable_entries" && !options.limit && ["timetable", "calendar", "dashboard"].includes(root)) return 20000;
    return limit;
  };
  const buildTableQuery = (table: string, start: number, requested: number) => {
    const columns =
      table === "students"
        ? "id,name,batch_id,admission_number,stream,academic_status,active,created_at"
        : table === "profiles"
        ? "id,institution_id,staff_id,display_name,active,created_at"
        : "*";
    const range = periodKeys[table];
    const join =
      studentId && table === "assessment_question_scores"
        ? ",assessment_scores!inner(student_id)"
        : range?.parent && (options.from || options.to)
        ? "," + range.parent + "!inner(" + range.field + ")"
        : "";
    let query = user.client.from(table).select(columns + join);
    query = noCreatedAtTables.has(table)
      ? query.order("id")
      : query.order("created_at", { ascending: false }).order("id");
    if (studentId && studentTables.has(table)) query = query.eq("student_id", studentId);
    if (studentId && table === "students") query = query.eq("id", studentId);
    if (studentId && table === "assessment_question_scores") query = query.eq("assessment_scores.student_id", studentId);
    if (table === "school_exam_schedule" && root === "dashboard") {
      // Include upcoming scheduled school exams across the dashboard horizon for any institution time zone.
      const utcToday = dateKey(new Date(), "UTC");
      query = query.gte("exam_on", relativeDate(utcToday, -1)).lte("exam_on", relativeDate(utcToday, EXAM_REMINDER_DAYS + 1));
    }
    if (range) {
      const key = (range.parent ? range.parent + "." : "") + range.field;
      if (options.from) query = query.gte(key, options.from + (range.timestamp ? "T00:00:00+00:00" : ""));
      if (options.to) query = query.lte(key, options.to + (range.timestamp ? "T23:59:59.999+00:00" : ""));
    }
    return query.range(start, start + requested - 1);
  };

  const batchTargets: Array<{ table: string; cap: number; batchSize: number; requested: number }> = [];
  const nonBatchTargets: string[] = [];
  for (const table of tableList) {
    const privateProfile = user.role === "admin" && table === "students" && root === "students";
    if (optionalTables.has(table) || privateProfile) {
      nonBatchTargets.push(table);
    } else {
      const cap = capFor(table);
      const batchSize = Math.min(cap, 500);
      batchTargets.push({ table, cap, batchSize, requested: Math.min(batchSize, cap + 1) });
    }
  }

  // Admin already loads full attendance_records on dashboard/attendance/class-sessions/student-performance;
  // only query cross-subject streak events via SQL when records are omitted (admin students list) or staff-scoped.
  const staffStreakRoutes = new Set(["dashboard", "attendance", "class-sessions", "student-performance"]);
  const needsStreaks =
    (user.role === "staff" && staffStreakRoutes.has(root)) ||
    (user.role === "admin" && root === "students");
  const streakEventsPromise = needsStreaks
    ? execWithContext<AbsenceEventRecord>(
        { asService: true },
        `SELECT
           ar.student_id::text AS "studentId",
           ar.session_id::text AS "sessionId",
           cs.date::text AS date,
           COALESCE(cs.actual_start::text, cs.created_at::text, '') AS "sortTs",
           COALESCE(sa.subject_id::text, '') AS "subjectId",
           COALESCE(sub.name, 'Class') AS "subjectName",
           ar.status
         FROM public.attendance_records ar
         JOIN public.class_sessions cs ON cs.id = ar.session_id
         LEFT JOIN public.staff_assignments sa ON sa.id = cs.staff_assignment_id
         LEFT JOIN public.subjects sub ON sub.id = sa.subject_id
         WHERE cs.institution_id = $1
           AND cs.status = 'completed'
         ORDER BY cs.date ASC, COALESCE(cs.actual_start, cs.created_at) ASC, cs.id ASC`,
        [user.institution_id]
      )
        .then(res => res.rows)
        .catch(() => null)
    : Promise.resolve(null);

  const examSchoolsPromise = user.role === "admin" && root === "exam-schedule"
    ? user.client.rpc<string[]>("list_exam_schedule_schools").then(({ data }) =>
        Array.isArray(data) ? data.map(name => ({ id: name, name })) : [])
    : Promise.resolve([]);
  const [batchResults, nonBatchEntries, streakEvents, examSchools] = await Promise.all([
    user.client.batchSelect(batchTargets.map(t => buildTableQuery(t.table, 0, t.requested))),
    Promise.all(
      nonBatchTargets.map(async table => {
        const rows: Item[] = [];
        const privateProfile = user.role === "admin" && table === "students" && root === "students";
        const cap = capFor(table);
        const batchSize = Math.min(cap, 500);
        for (let start = 0; start <= cap; start += batchSize) {
          const requested = Math.min(batchSize, cap + 1 - start);
          const { data, error } = privateProfile
            ? await user.client.rpc("read_student_profiles", { p_offset: start, p_limit: requested, p_id: studentId ?? null })
            : await buildTableQuery(table, start, requested);
          if (error) {
            if (optionalTables.has(table)) {
              console.warn("Optional table query skipped:", table, error.message);
              break;
            }
            console.error("loadData error on table:", table, "error:", error);
            throw new Error("Academic records could not be loaded: " + error.message);
          }
          rows.push(...((data ?? []) as unknown as Item[]));
          if (!Array.isArray(data) || data.length < requested) break;
        }
        if (rows.length > cap) limited.push(table);
        if (rows.length > cap) rows.length = cap;
        return [table, rows] as const;
      })
    ),
    streakEventsPromise,
    examSchoolsPromise,
  ]);

  const batchEntries = await Promise.all(
    batchTargets.map(async ({ table, cap, batchSize, requested }, idx) => {
      const first = batchResults[idx];
      if (first.error) {
        console.error("loadData error on table:", table, "error:", first.error);
        throw new Error("Academic records could not be loaded: " + first.error.message);
      }
      const rows: Item[] = [...((first.data ?? []) as unknown as Item[])];
      if (rows.length >= requested && cap + 1 > batchSize) {
        for (let start = batchSize; start <= cap; start += batchSize) {
          const nextRequested = Math.min(batchSize, cap + 1 - start);
          const { data, error } = await buildTableQuery(table, start, nextRequested);
          if (error) {
            console.error("loadData error on table:", table, "error:", error);
            throw new Error("Academic records could not be loaded: " + error.message);
          }
          rows.push(...((data ?? []) as unknown as Item[]));
          if (!Array.isArray(data) || data.length < nextRequested) break;
        }
      }
      if (rows.length > cap) limited.push(table);
      if (rows.length > cap) rows.length = cap;
      return [table, rows] as const;
    })
  );

  const data = Object.fromEntries([...batchEntries, ...nonBatchEntries]);
  const visibleStudents = list(data, "students");
  const needsSchool = ["upload-marks", "marks", "assessments", "assignments", "class-sessions", "attendance", "student-performance", "reports", "reporting", "dashboard"].includes(root);
  const needsClass =
    ["analytics", "reports", "reporting", "dashboard", "students", "student-performance", "ai"].includes(root) &&
    visibleStudents.some(s => !s.batch_id);
  if (visibleStudents.length > 0 && (needsSchool || needsClass)) {
    const studentIds = visibleStudents.map(s => String(s.id));
    const [schoolRows, classRows] = await Promise.all([
      needsSchool
        ? execWithContext<{ id: string; school_name: string | null }>(
            { asService: true },
            "SELECT id::text AS id, school_name FROM public.students WHERE institution_id = $1 AND id = ANY($2::uuid[])",
            [user.institution_id, studentIds]
          )
            .then(r => r.rows)
            .catch(() => null)
        : Promise.resolve(null),
      needsClass
        ? execWithContext<{ id: string; class_id: string | null }>(
            { asService: true },
            "SELECT id::text AS id, class_id::text AS class_id FROM public.students WHERE institution_id = $1 AND id = ANY($2::uuid[])",
            [user.institution_id, studentIds]
          )
            .then(r => r.rows)
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    const schoolById = Array.isArray(schoolRows) ? new Map(schoolRows.map(r => [r.id, r.school_name])) : null;
    const classById = Array.isArray(classRows) ? new Map(classRows.map(r => [r.id, r.class_id])) : null;
    if ((schoolById && schoolById.size > 0) || (classById && classById.size > 0)) {
      data.students = visibleStudents.map(s => {
        const sid = String(s.id);
        return {
          ...s,
          ...(schoolById && schoolById.has(sid) ? { school_name: schoolById.get(sid) ?? null } : {}),
          ...(classById && classById.has(sid) ? { class_id: classById.get(sid) ?? null } : {}),
        };
      });
    }
  }
  if (root === "exam-schedule" && user.role === "admin") data.exam_schedule_schools = examSchools;
  data.dataset_limits = limited.sort().map(id => ({ id }));
  if (Array.isArray(streakEvents)) {
    const visibleStudentIds = new Set(list(data, "students").map(s => String(s.id)));
    const rules = resolveAbsenceStreakRules(
      list(data, "institution_settings")[0],
      root === "attendance" || root === "class-sessions" ? "attendance" : "general"
    );
    const alerts = computeAttendanceStreaks(streakEvents, rules);
    data.attendance_streaks = visibleStudentIds.size > 0
      ? alerts.filter(alert => visibleStudentIds.has(alert.studentId))
      : alerts;
  }
  if (user.role === "staff") {
    Object.assign(data, scopeDataForStaff(data, user.staff_id));
    if ("timetable_entries" in data) {
      data.timetable_entries = filterTimetableEntriesForStaff(data, user.staff_id);
    }
  }

  const isCommunication = route === "ai/communication";
  if (user.role === "admin" && (isCommunication || ["dashboard", "analytics", "assessments"].includes(root))) {
    const staff = async () => {
      const recipients: Item[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data: rows, error } = await user.client.rpc("list_staff_message_recipients").range(offset, offset + 499);
        if (error) return undefined;
        const page = (rows ?? []) as unknown as Item[];
        recipients.push(...page);
        if (page.length < 500) return recipients;
      }
    };
    const [recipients, { data: messages }] = await Promise.all([
      isCommunication ? staff() : Promise.resolve(undefined),
      user.client.from("notifications")
        .select(isCommunication
          ? "id,title,body,published_at,staff_message_audience,staff_message_recipient_count,notification_staff_recipients(staff_id)"
          : "id,title,staff_message_recipient_count,published_at")
        .not("staff_message_audience", "is", null)
        .neq("staff_message_sender", "Chapter Practice Agent")
        .order("published_at", { ascending: false })
        .order("id")
        .limit(isCommunication ? 10 : 4),
    ]);
    if (recipients) data.staff_message_recipients = recipients;
    data.sent_staff_messages = (messages ?? []) as unknown as Item[];
  }

  await Promise.all([
    loadNotificationReadReceipts(data, user),
    loadGuidanceInboxAndReceipts(data, user),
  ]);
  return data;
}
