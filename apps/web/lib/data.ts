import "server-only";
import { actor, type Portal } from "./db";
import { modules, list, type Data, type Item } from "./catalog";
import { filterTimetableEntriesForStaff } from "./timetable-slots";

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
  "syllabus-tracker": ["class_sessions", "session_topics", "session_subtopics", "syllabi", "chapters", "topics", "subtopics", "topic_progress", "syllabus_targets"],
  assignments: ["assignments", "assignment_submissions", "student_enrollments", "students", "assignment_topics", "syllabi", "chapters", "topics"],
  assessments: ["assessments", "assessment_scores", "assessment_topics", "assessment_questions", "assessment_question_scores", "student_enrollments", "students", "syllabi", "chapters", "topics"],
  marks: ["assessments", "assessment_scores", "assessment_questions", "assessment_question_scores", "student_enrollments", "students"],
  timetable: ["timetable_entries", "calendar_events", "assignments", "assessments", "topic_progress", "topics", "syllabus_targets"],
  calendar: ["timetable_entries", "calendar_events", "assignments", "assessments", "topic_progress", "topics", "syllabus_targets"],
  "ai/student-performance": ["students", "student_enrollments", "ai_analysis_results"],
  "ai/communication": ["students"],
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

  // Strict isolated data loading for Psychologist portal (zero academic session/teaching clutter)
  if (user.role === "psychologist") {
    const result = await Promise.all(
      psychologyTables.map(async table => {
        const columns =
          table === "students"
            ? "id,name,batch_id,admission_number,stream,academic_status,active,created_at"
            : "*";
        let q = user.client.from(table).select(columns);
        if (["psychology_assessments", "psychology_assessment_sections", "psychology_monthly_ratings", "student_stress_assessments", "psychology_guidance_reports", "psychology_report_shares", "psychology_followups", "psychologist_profiles"].includes(table)) {
          q = q.order("created_at", { ascending: false });
        } else if (table === "psychology_audit_logs") {
          q = q.order("event_timestamp", { ascending: false });
        } else if (!["psychologist_scope_assignments", "psychologist_student_assignments"].includes(table)) {
          q = q.order("created_at", { ascending: false });
        }
        const { data, error } = await q.limit(limit);
        if (error) {
          console.error("psychologist loadData error on table:", table, error);
          throw new Error("Psychologist records could not be loaded.");
        }
        return [table, (data ?? []) as unknown as Item[]] as const;
      })
    );
    const data = Object.fromEntries(result);
    data.dataset_limits = [];
    return data;
  }

  const everything =
    ["dashboard", "reporting", "reports", "analytics", "student-performance"].includes(root) ||
    /^students\/[^/]+$/.test(route) ||
    /^staff\/[^/]+$/.test(route);

  const tables = new Set([
    ...base,
    ...(everything ? records : usages[route] ?? usages[root] ?? []),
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

  const optionalTables = new Set([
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
  const result = await Promise.all(
    [...tables].map(async table => {
      const rows: Item[] = [];
      const privateProfile = user.role === "admin" && table === "students" && root === "students";
      const columns =
        table === "students"
          ? "id,name,batch_id,admission_number,stream,academic_status,active,created_at"
          : table === "profiles"
          ? "id,institution_id,staff_id,display_name,active,created_at"
          : "*";
      const recent = table === "ai_analysis_results" && root === "dashboard" ? 1 : null;
      const cap = recent ?? limit;
      const batchSize = Math.min(cap, 500);
      for (let start = 0; start <= cap; start += batchSize) {
        if (recent && start >= cap) break;
        const requested = Math.min(batchSize, cap + 1 - start);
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
        if (range) {
          const key = (range.parent ? range.parent + "." : "") + range.field;
          if (options.from) query = query.gte(key, options.from + (range.timestamp ? "T00:00:00+00:00" : ""));
          if (options.to) query = query.lte(key, options.to + (range.timestamp ? "T23:59:59.999+00:00" : ""));
        }
        const { data, error } = privateProfile
          ? await user.client.rpc("read_student_profiles", { p_offset: start, p_limit: requested, p_id: studentId ?? null })
          : await query.range(start, start + requested - 1);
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
  );

  const data = Object.fromEntries(result);
  data.dataset_limits = limited.sort().map(id => ({ id }));
  if (user.role === "staff") {
    data.staff = list(data, "staff").filter(row => row.id === user.staff_id);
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
        .order("published_at", { ascending: false })
        .order("id")
        .limit(isCommunication ? 10 : 4),
    ]);
    if (recipients) data.staff_message_recipients = recipients;
    data.sent_staff_messages = (messages ?? []) as unknown as Item[];
  }

  // Load ONLY explicitly shared psychology guidance & stress summaries via strict scoped RPCs
  const needsSharedGuidance =
    ["guidance-reports", "reports"].includes(root) ||
    /^students\/[^/]+$/.test(route);

  if (needsSharedGuidance) {
    try {
      const { data: sharedReports } = await user.client.rpc("read_shared_guidance_reports", {
        p_student_id: studentId ?? null,
      });
      data.shared_guidance_reports = (sharedReports ?? []) as unknown as Item[];

      if (studentId) {
        const [{ data: stressRows }, { data: studentApproved }] = await Promise.all([
          user.client.rpc("read_shared_student_stress", { p_student_id: studentId }),
          user.client.rpc("read_student_approved_guidance", { p_student_id: studentId }),
        ]);
        data.shared_student_stress = ((stressRows ?? []) as unknown as Item[])
          .map(row => ({ ...row, id: studentId, student_id: studentId }));
        data.student_approved_guidance = (studentApproved ?? []) as unknown as Item[];
      } else {
        // Check shared stress summaries only for students referenced in shared reports (avoid probing)
        const sharedStudentIds = Array.from(
          new Set((data.shared_guidance_reports ?? []).map(r => String(r.student_id ?? "")).filter(Boolean))
        ).slice(0, 100);
        if (sharedStudentIds.length > 0) {
          const stressEntries = await Promise.all(
            sharedStudentIds.map(async sid => {
              const { data: sr } = await user.client.rpc("read_shared_student_stress", { p_student_id: sid });
              const first = (sr as Item[] | null)?.[0];
              return first?.has_shared_stress ? ({ ...first, id: sid, student_id: sid } as Item) : null;
            })
          );
          data.shared_student_stress = stressEntries.filter((x): x is Item => Boolean(x));
        } else {
          data.shared_student_stress = [];
        }
        data.student_approved_guidance = [];
      }
    } catch {
      data.shared_guidance_reports = [];
      data.shared_student_stress = [];
      data.student_approved_guidance = [];
    }
  }

  return data;
}
