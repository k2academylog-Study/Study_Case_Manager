import "server-only";
import { getPool } from "../neon-client";
import { average, dateKey, percent, relativeDate } from "../metrics";
import type { FiltersInput, QueryToolInput } from "./schemas";

export type AiActor = {
  userId: string;
  institutionId: string;
  role: "admin" | "staff";
  staffId: string | null;
};

export class AiToolError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type DbRow = Record<string, any>;

const COLUMNS: Record<string, string> = {
  staff: "id,name,active",
  classes: "id,name",
  batches: "id,name,class_id,academic_year_id",
  subjects: "id,name",
  students: "id,name,batch_id,active",
  staff_assignments: "id,staff_id,batch_id,subject_id,active",
  student_enrollments: "student_id,batch_id,starts_on,ends_on",
  class_sessions: "id,date,staff_assignment_id,duration_minutes,timetable_id,status",
  attendance_records: "student_id,session_id,status",
  student_observations: "student_id,session_id,attentiveness,participation,understanding,needs_support",
  session_topics: "session_id,topic_id,revision",
  session_subtopics: "session_id,subtopic_id,revision",
  topics: "id,name,weight,estimated_minutes",
  subtopics: "id,name,weight,estimated_minutes",
  assessments: "id,title,staff_assignment_id,assessment_on,max_marks,pass_marks",
  assessment_scores: "assessment_id,student_id,status,marks,draft",
  assignments: "id,title,staff_assignment_id,assigned_on,due_on",
  assignment_submissions: "assignment_id,student_id,status,marks",
  topic_progress: "id,staff_assignment_id,topic_id,subtopic_id,completion,status,target_on",
  syllabus_targets: "staff_assignment_id,target_on,target_completion",
  timetable_entries: "id,title,staff_assignment_id,starts_at,ends_at,status",
  calendar_events: "id,title,batch_id,event_type,starts_at,ends_at",
  academic_interventions: "student_id,status,target_on,followup_on",
  generated_reports: "report_type,subject_id,created_at",
};

const PARENT_TABLES: Record<string, [string, string]> = {
  attendance_records: ["class_sessions", "session_id"],
  student_observations: ["class_sessions", "session_id"],
  session_topics: ["class_sessions", "session_id"],
  session_subtopics: ["class_sessions", "session_id"],
  assessment_scores: ["assessments", "assessment_id"],
  assignment_submissions: ["assignments", "assignment_id"],
};

const TEACHING_TABLES = new Set([
  "class_sessions",
  "assessments",
  "assignments",
  "topic_progress",
  "syllabus_targets",
  "timetable_entries",
]);

export const BUNDLE_METRICS = new Set([
  "class_sessions",
  "attendance_records",
  "session_topics",
  "session_subtopics",
  "assessments",
  "assessment_scores",
  "assignments",
  "assignment_submissions",
  "student_observations",
  "topic_progress",
  "topics",
  "subtopics",
]);

async function pick(
  actor: AiActor,
  table: string,
  extraCondition = "true",
  params: unknown[] = [],
  limit = 6000
): Promise<DbRow[]> {
  const cols = COLUMNS[table];
  if (!cols) throw new Error(`Unsupported table lookup: ${table}`);
  const pool = getPool();
  const sqlText = `select ${cols} from public."${table}" where institution_id=$1 and (${extraCondition}) limit $${params.length + 2}`;
  const { rows } = await pool.query<DbRow>(sqlText, [actor.institutionId, ...params, limit + 1]);
  if (rows.length > limit) {
    throw new AiToolError(422, "Narrow the scope to a shorter reporting period or a smaller cohort.");
  }
  return rows;
}

export type AcademicBundle = {
  settings: DbRow;
  timezone: string;
  today: string;
  from: string;
  to: string;
  staff: DbRow[];
  classes: DbRow[];
  batches: DbRow[];
  subjects: DbRow[];
  staff_assignments: DbRow[];
  students: DbRow[];
  student_enrollments: DbRow[];
  [key: string]: any;
};

export async function loadBundle(actor: AiActor, filters: FiltersInput, tables: Set<string>): Promise<AcademicBundle> {
  const pool = getPool();
  const settingsRes = await pool.query<DbRow>(
    "select * from public.institution_settings where institution_id=$1 limit 1",
    [actor.institutionId]
  );
  const settings = settingsRes.rows[0] ?? {};
  const timezone = String(settings.timezone || "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);
  const start = filters.from_date ?? relativeDate(today, -60);
  const stop = filters.to_date ?? today;
  if (start > stop) {
    throw new AiToolError(422, "The reporting period is invalid.");
  }

  let teachers =
    actor.role === "staff"
      ? await pick(actor, "staff", "id=$2", [actor.staffId])
      : await pick(actor, "staff");
  let classes = await pick(actor, "classes");
  let batches = await pick(actor, "batches");
  let subjects = await pick(actor, "subjects");
  let teaching =
    actor.role === "staff"
      ? await pick(actor, "staff_assignments", "staff_id=$2 and active", [actor.staffId])
      : await pick(actor, "staff_assignments");

  if (actor.role === "staff") {
    const allowedBatchIds = new Set(teaching.map(r => r.batch_id));
    batches = batches.filter(b => allowedBatchIds.has(b.id));
    const allowedClassIds = new Set(batches.map(b => b.class_id));
    classes = classes.filter(c => allowedClassIds.has(c.id));
    const allowedSubjectIds = new Set(teaching.map(t => t.subject_id));
    subjects = subjects.filter(s => allowedSubjectIds.has(s.id));
  }

  let chosenBatches = batches
    .filter(b => (!filters.class_id || b.class_id === filters.class_id) && (!filters.batch_id || b.id === filters.batch_id))
    .map(b => b.id);

  const chosenBatchSet = new Set(chosenBatches);
  teaching = teaching.filter(
    r =>
      chosenBatchSet.has(r.batch_id) &&
      (!filters.subject_id || (r.active !== false && r.subject_id === filters.subject_id)) &&
      (!filters.staff_id || (r.active !== false && r.staff_id === filters.staff_id))
  );

  if (filters.subject_id || filters.staff_id) {
    chosenBatches = [...new Set(teaching.map(r => r.batch_id))];
  }
  const teachingIds = teaching.map(r => r.id);

  let enrolled =
    chosenBatches.length === 0
      ? []
      : await pick(
          actor,
          "student_enrollments",
          "batch_id = any($2::uuid[]) and starts_on <= $3 and (ends_on is null or ends_on >= $4) and ($5::uuid is null or student_id = $5)",
          [chosenBatches, stop, start, filters.student_id ?? null]
        );

  const enrolledStudentIds = [...new Set(enrolled.map(r => r.student_id))];
  let students: DbRow[] = [];
  if (enrolledStudentIds.length > 0) {
    if (filters.class_id || filters.batch_id || filters.subject_id) {
      students = await pick(
        actor,
        "students",
        "id = any($2::uuid[]) and active and (batch_id is null or batch_id = any($3::uuid[]))",
        [enrolledStudentIds, chosenBatches]
      );
    } else {
      students = await pick(actor, "students", "id = any($2::uuid[]) and active", [enrolledStudentIds]);
    }
  }
  const activeIdSet = new Set(students.map(r => r.id));
  enrolled = enrolled.filter(r => activeIdSet.has(r.student_id));
  const studentIds = [...activeIdSet];

  const result: AcademicBundle = {
    settings,
    timezone,
    today,
    from: start,
    to: stop,
    staff: teachers,
    classes,
    batches,
    subjects,
    staff_assignments: teaching,
    students,
    student_enrollments: enrolled,
  };

  for (const table of [...tables].filter(t => TEACHING_TABLES.has(t)).sort()) {
    if (teachingIds.length === 0) {
      result[table] = [];
      continue;
    }
    if (table === "class_sessions") {
      result[table] = await pick(
        actor,
        table,
        "staff_assignment_id = any($2::uuid[]) and date between $3 and $4 and status='completed'",
        [teachingIds, start, stop]
      );
    } else if (table === "assessments") {
      result[table] = await pick(
        actor,
        table,
        "staff_assignment_id = any($2::uuid[]) and assessment_on between $3 and $4",
        [teachingIds, start, stop]
      );
    } else if (table === "assignments") {
      result[table] = await pick(
        actor,
        table,
        "staff_assignment_id = any($2::uuid[]) and assigned_on between $3 and $4",
        [teachingIds, start, stop]
      );
    } else if (table === "timetable_entries") {
      result[table] = await pick(
        actor,
        table,
        "staff_assignment_id = any($2::uuid[]) and starts_at >= ($3::date::timestamp AT TIME ZONE $5) and starts_at < (($4::date + 1)::timestamp AT TIME ZONE $5) and status <> 'cancelled'",
        [teachingIds, start, stop, timezone]
      );
    } else {
      result[table] = await pick(actor, table, "staff_assignment_id = any($2::uuid[])", [teachingIds]);
    }
  }

  for (const table of Object.keys(PARENT_TABLES).filter(t => tables.has(t)).sort()) {
    const [parentTable, fk] = PARENT_TABLES[table];
    const parents = (result[parentTable] ?? []).map((r: DbRow) => r.id);
    if (parents.length === 0) {
      result[table] = [];
      continue;
    }
    const isSessionMeta = table === "session_topics" || table === "session_subtopics";
    if (!isSessionMeta && studentIds.length === 0) {
      result[table] = [];
      continue;
    }
    let cond = `${fk} = any($2::uuid[])`;
    const params: unknown[] = [parents];
    if (!isSessionMeta) {
      params.push(studentIds);
      cond += ` and student_id = any($${params.length + 1}::uuid[])`;
    }
    if (table === "assessment_scores") {
      cond += " and not draft";
    }
    result[table] = await pick(actor, table, cond, params);
  }

  if (tables.has("calendar_events")) {
    result.calendar_events = await pick(
      actor,
      "calendar_events",
      "(batch_id is null or batch_id = any($2::uuid[])) and starts_at < (($3::date + 1)::timestamp AT TIME ZONE $5) and ends_at >= ($4::date::timestamp AT TIME ZONE $5)",
      [chosenBatches, stop, start, timezone]
    );
  }

  for (const table of ["topics", "subtopics"] as const) {
    if (!tables.has(table)) continue;
    const key = table === "topics" ? "topic_id" : "subtopic_id";
    const idSet = new Set<string>();
    for (const source of ["topic_progress", "session_topics", "session_subtopics"]) {
      for (const row of result[source] ?? []) {
        if (row[key]) idSet.add(String(row[key]));
      }
    }
    const ids = [...idSet];
    result[table] = ids.length === 0 ? [] : await pick(actor, table, "id = any($2::uuid[])", [ids]);
  }

  if (actor.role === "admin") {
    if (tables.has("academic_interventions")) {
      result.academic_interventions =
        studentIds.length === 0 ? [] : await pick(actor, "academic_interventions", "student_id = any($2::uuid[])", [studentIds]);
    }
    if (tables.has("generated_reports")) {
      result.generated_reports =
        studentIds.length === 0
          ? []
          : await pick(actor, "generated_reports", "report_type='student' and subject_id = any($2::uuid[])", [studentIds]);
    }
  }

  return result;
}

function indexBy(rows: DbRow[], key = "id"): Map<string, DbRow> {
  return new Map(rows.map(r => [String(r[key]), r]));
}

function groupBy(rows: DbRow[], key: string): Map<string, DbRow[]> {
  const map = new Map<string, DbRow[]>();
  for (const row of rows) {
    const k = String(row[key]);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

export type StudentIndicators = {
  attendance: number | null;
  eligible_sessions: number;
  average_assessment: number | null;
  evaluated_assessments: number;
  latest_score: number | null;
  previous_score: number | null;
  decline_percentage_points: number | null;
  pending_assignments: number;
  late_submissions: number;
  consecutive_missed_sessions: number;
  missed_topics: string[];
  revised_topics: string[];
  missed_subject_counts: Record<string, number>;
  teacher_support_observations: number;
  previous_interventions: number;
  previous_reports: number;
  flags: string[];
};

export function calculatePerformance(bundle: AcademicBundle): Record<string, StudentIndicators> {
  const settings = bundle.settings ?? {};
  const sessions = indexBy(bundle.class_sessions ?? []);
  const assessments = indexBy(bundle.assessments ?? []);
  const assignments = indexBy(bundle.assignments ?? []);
  const teaching = indexBy(bundle.staff_assignments ?? []);
  const topics = indexBy(bundle.topics ?? []);
  const subtopics = indexBy(bundle.subtopics ?? []);
  const subjects = indexBy(bundle.subjects ?? []);

  const attendanceByStudent = groupBy(bundle.attendance_records ?? [], "student_id");
  const scoresByStudent = groupBy(bundle.assessment_scores ?? [], "student_id");
  const submissionsByStudent = groupBy(bundle.assignment_submissions ?? [], "student_id");
  const enrolledByStudent = groupBy(bundle.student_enrollments ?? [], "student_id");

  const workByBatch = new Map<string, DbRow[]>();
  for (const work of assignments.values()) {
    const asgn = teaching.get(String(work.staff_assignment_id));
    if (!asgn) continue;
    const bid = String(asgn.batch_id);
    const list = workByBatch.get(bid);
    if (list) list.push(work);
    else workByBatch.set(bid, [work]);
  }

  const coverage = groupBy(bundle.session_topics ?? [], "session_id");
  const subcoverage = groupBy(bundle.session_subtopics ?? [], "session_id");
  const observations = groupBy(bundle.student_observations ?? [], "student_id");
  const interventions = groupBy(bundle.academic_interventions ?? [], "student_id");
  const reports = groupBy(bundle.generated_reports ?? [], "subject_id");

  const excludeExcused = settings.exclude_excused !== false;
  const latePresent = settings.late_present !== false;
  const attThreshold = Number(settings.attendance_threshold ?? 75);
  const assessThreshold = Number(settings.assessment_threshold ?? 50);
  const declineThreshold = Number(settings.decline_threshold ?? 15);
  const pendingThreshold = Number(settings.pending_threshold ?? 3);
  const consecThreshold = Number(settings.consecutive_absences ?? 3);

  const todayAndTo = bundle.today <= bundle.to ? bundle.today : bundle.to;
  const results: Record<string, StudentIndicators> = {};

  for (const student of bundle.students) {
    const identifier = String(student.id);
    const records = [...(attendanceByStudent.get(identifier) ?? [])].sort((a, b) => {
      const da = String(sessions.get(String(a.session_id))?.date ?? "");
      const db = String(sessions.get(String(b.session_id))?.date ?? "");
      return da.localeCompare(db) || String(a.session_id).localeCompare(String(b.session_id));
    });
    const eligible = records.filter(r => r.status !== "excused" || !excludeExcused);
    const isAttended = (r: DbRow) => r.status === "present" || (r.status === "late" && latePresent);

    const scoreEntries = [...(scoresByStudent.get(identifier) ?? [])]
      .filter(r => r.status === "evaluated" && r.marks != null)
      .sort((a, b) => {
        const da = String(assessments.get(String(a.assessment_id))?.assessment_on ?? "");
        const db = String(assessments.get(String(b.assessment_id))?.assessment_on ?? "");
        return da.localeCompare(db) || String(a.assessment_id).localeCompare(String(b.assessment_id));
      });
    const normalized = scoreEntries.map(r => {
      const maxMarks = Number(assessments.get(String(r.assessment_id))?.max_marks ?? 100);
      return (Number(r.marks) / maxMarks) * 100;
    });

    let consecutive = 0;
    let longestAbsences = 0;
    const missedTopics = new Set<string>();
    const revisedTopics = new Set<string>();
    const missedSubjects: Record<string, number> = {};

    for (const r of eligible) {
      const session = sessions.get(String(r.session_id));
      if (!session) continue;
      const named: Array<[string, boolean]> = [];
      for (const item of coverage.get(String(session.id)) ?? []) {
        const topic = topics.get(String(item.topic_id));
        if (topic) named.push([String(topic.name), Boolean(item.revision)]);
      }
      for (const item of subcoverage.get(String(session.id)) ?? []) {
        const sub = subtopics.get(String(item.subtopic_id));
        if (sub) named.push([String(sub.name), Boolean(item.revision)]);
      }

      if (isAttended(r)) {
        consecutive = 0;
        for (const [name, isRev] of named) {
          if (isRev && missedTopics.has(name)) {
            revisedTopics.add(name);
            missedTopics.delete(name);
          }
        }
      } else {
        consecutive += 1;
        if (consecutive > longestAbsences) longestAbsences = consecutive;
        const asgn = teaching.get(String(session.staff_assignment_id));
        const subjName = String(subjects.get(String(asgn?.subject_id ?? ""))?.name ?? "Subject");
        missedSubjects[subjName] = (missedSubjects[subjName] ?? 0) + 1;
        for (const [name] of named) missedTopics.add(name);
      }
    }

    const submitted = indexBy(submissionsByStudent.get(identifier) ?? [], "assignment_id");
    const dueIds = new Set<string>();
    for (const enrollment of enrolledByStudent.get(identifier) ?? []) {
      for (const work of workByBatch.get(String(enrollment.batch_id)) ?? []) {
        if (
          String(enrollment.starts_on) <= String(work.assigned_on) &&
          (!enrollment.ends_on || String(work.assigned_on) <= String(enrollment.ends_on)) &&
          String(work.due_on) <= todayAndTo
        ) {
          dueIds.add(String(work.id));
        }
      }
    }
    let pending = 0;
    for (const workId of dueIds) {
      const sub = submitted.get(workId);
      if ((sub?.status ?? "not_submitted") === "not_submitted") pending += 1;
    }
    let late = 0;
    for (const sub of submitted.values()) {
      if (sub.status === "late") late += 1;
    }

    const avgScore = average(normalized);
    const decline = normalized.length > 1 ? Math.round((normalized[normalized.length - 2] - normalized[normalized.length - 1]) * 10) / 10 : null;
    const rate = percent(eligible.filter(isAttended).length, eligible.length);

    const flags: string[] = [];
    if (rate !== null && rate < attThreshold) flags.push("low_attendance");
    if (avgScore !== null && avgScore < assessThreshold) flags.push("low_assessment_average");
    if (decline !== null && decline >= declineThreshold) flags.push("assessment_decline");
    if (pending >= pendingThreshold) flags.push("pending_assignments");
    if (longestAbsences >= consecThreshold) flags.push("consecutive_absences");

    results[identifier] = {
      attendance: rate,
      eligible_sessions: eligible.length,
      average_assessment: avgScore,
      evaluated_assessments: normalized.length,
      latest_score: normalized.length ? Math.round(normalized[normalized.length - 1] * 10) / 10 : null,
      previous_score: normalized.length > 1 ? Math.round(normalized[normalized.length - 2] * 10) / 10 : null,
      decline_percentage_points: decline,
      pending_assignments: pending,
      late_submissions: late,
      consecutive_missed_sessions: longestAbsences,
      missed_topics: [...missedTopics].sort().slice(0, 15),
      revised_topics: [...revisedTopics].sort().slice(0, 15),
      missed_subject_counts: missedSubjects,
      teacher_support_observations: (observations.get(identifier) ?? []).filter(r => Boolean(r.needs_support)).length,
      previous_interventions: (interventions.get(identifier) ?? []).length,
      previous_reports: (reports.get(identifier) ?? []).length,
      flags,
    };
  }

  return results;
}

export function resolveFilter(rows: DbRow[], name: string | null | undefined, context: string): string | null {
  if (!name) return null;
  const normalized = name.trim().toLowerCase();
  const matches = rows.filter(row => {
    const val = String(row.name ?? "").toLowerCase();
    return (
      val === normalized ||
      (val.startsWith("class ") && val.slice(6) === normalized) ||
      (val.startsWith("batch ") && val.slice(6) === normalized)
    );
  });
  if (matches.length !== 1) {
    throw new AiToolError(422, `An unambiguous, accessible ${context} is required for this filter.`);
  }
  return String(matches[0].id);
}

export async function toolFilters(actor: AiActor, request: QueryToolInput): Promise<FiltersInput> {
  const initial = await loadBundle(actor, {}, new Set());
  const classId = resolveFilter(initial.classes, request.class_name, "class");
  const batches = initial.batches.filter(r => !classId || r.class_id === classId);
  const batchId = resolveFilter(batches, request.batch_name, "batch");
  const students = initial.students.filter(r => !batchId || r.batch_id === batchId);
  return {
    class_id: classId,
    batch_id: batchId,
    subject_id: resolveFilter(initial.subjects, request.subject_name, "subject"),
    student_id: resolveFilter(students, request.student_name, "student"),
    from_date: request.from_date ?? null,
    to_date: request.to_date ?? null,
  };
}

function assessmentsWithPendingScores(bundle: AcademicBundle): DbRow[] {
  const teaching = indexBy(bundle.staff_assignments);
  const enrolledByBatch = groupBy(bundle.student_enrollments, "batch_id");
  const finalized = groupBy(bundle.assessment_scores ?? [], "assessment_id");
  const rows: DbRow[] = [];

  for (const assessment of bundle.assessments ?? []) {
    const day = String(assessment.assessment_on);
    if (day > bundle.today) continue;
    const asgn = teaching.get(String(assessment.staff_assignment_id));
    if (!asgn) continue;
    const roster = new Set(
      (enrolledByBatch.get(String(asgn.batch_id)) ?? [])
        .filter(r => String(r.starts_on) <= day && (!r.ends_on || day <= String(r.ends_on)))
        .map(r => String(r.student_id))
    );
    const reviewed = new Set(
      (finalized.get(String(assessment.id)) ?? [])
        .filter(r => r.status !== "not_evaluated")
        .map(r => String(r.student_id))
    );
    let pendingCount = 0;
    for (const sid of roster) {
      if (!reviewed.has(sid)) pendingCount += 1;
    }
    if (pendingCount > 0) rows.push({ ...assessment, pending_scores: pendingCount });
  }
  return rows;
}

const TOOL_TABLE_MAP: Record<string, Set<string>> = {
  student_profiles: new Set(),
  staff_schedule: new Set(["timetable_entries"]),
  teaching_hours: new Set(["class_sessions"]),
  calendar: new Set(["calendar_events", "timetable_entries"]),
  syllabus: new Set(["topic_progress", "topics", "subtopics", "syllabus_targets"]),
  pending_records: new Set([
    "timetable_entries",
    "class_sessions",
    "assignments",
    "assignment_submissions",
    "assessments",
    "assessment_scores",
  ]),
  observations: new Set(["class_sessions", "student_observations"]),
};

export async function runTool(actor: AiActor, request: QueryToolInput) {
  const filters = await toolFilters(actor, request);
  const name = request.tool;
  const tables = TOOL_TABLE_MAP[name] ?? BUNDLE_METRICS;
  const bundle = await loadBundle(actor, filters, tables);

  const students = indexBy(bundle.students);
  const teachers = indexBy(bundle.staff);
  const subjects = indexBy(bundle.subjects);
  const batches = indexBy(bundle.batches);
  const classes = indexBy(bundle.classes);
  const teaching = indexBy(bundle.staff_assignments);

  const lookupName = (map: Map<string, DbRow>, key: unknown) => map.get(String(key ?? ""))?.name ?? null;
  const rowContext = (row: DbRow) => {
    const alloc = teaching.get(String(row.staff_assignment_id));
    const group = batches.get(String(alloc?.batch_id ?? ""));
    return {
      subject: lookupName(subjects, alloc?.subject_id),
      staff: lookupName(teachers, alloc?.staff_id),
      class: lookupName(classes, group?.class_id),
      batch: group?.name ?? null,
    };
  };

  let rows: DbRow[] = [];

  if (name === "student_profiles") {
    rows = [...students.values()].map(r => ({
      student: r.name,
      batch: lookupName(batches, r.batch_id),
      active: r.active,
    }));
  } else if (name === "staff_schedule" || name === "calendar" || name === "pending_records") {
    const completedTimetableIds = new Set((bundle.class_sessions ?? []).map((r: DbRow) => String(r.timetable_id ?? "")));
    rows = (bundle.timetable_entries ?? [])
      .filter((r: DbRow) => {
        if (name !== "pending_records") return true;
        const startsDate = dateKey(new Date(String(r.starts_at)), bundle.timezone);
        return !completedTimetableIds.has(String(r.id)) && startsDate <= bundle.today;
      })
      .map((r: DbRow) => ({
        title: r.title,
        starts_at: r.starts_at,
        ends_at: r.ends_at,
        ...rowContext(r),
      }));
    if (name === "calendar") {
      rows.push(...(bundle.calendar_events ?? []));
    }
    if (name === "pending_records") {
      for (const r of assessmentsWithPendingScores(bundle)) {
        rows.push({
          pending_assessment: r.title,
          date: r.assessment_on,
          pending_scores: r.pending_scores,
          ...rowContext(r),
        });
      }
    }
  } else if (name === "teaching_hours") {
    const byStaff = new Map<string, DbRow[]>();
    for (const r of bundle.class_sessions ?? []) {
      const ctx = rowContext(r);
      const staffName = String(ctx.staff ?? "Unknown");
      const list = byStaff.get(staffName) ?? [];
      list.push(r);
      byStaff.set(staffName, list);
    }
    rows = [...byStaff.entries()].map(([staffName, list]) => ({
      staff: staffName,
      completed_sessions: list.length,
      teaching_hours: Math.round((list.reduce((sum, item) => sum + Number(item.duration_minutes ?? 0), 0) / 60) * 100) / 100,
    }));
  } else if (name === "syllabus") {
    const targetsByAsgn = groupBy(bundle.syllabus_targets ?? [], "staff_assignment_id");
    const topicNames = indexBy(bundle.topics ?? []);
    rows = (bundle.topic_progress ?? []).map((r: DbRow) => {
      const targets = (targetsByAsgn.get(String(r.staff_assignment_id)) ?? [])
        .filter(t => String(t.target_on) <= bundle.today)
        .sort((a, b) => String(a.target_on).localeCompare(String(b.target_on)));
      const latestTarget = targets[targets.length - 1];
      return {
        topic: lookupName(topicNames, r.topic_id),
        completion: r.completion,
        topic_target_date: r.target_on,
        status: r.status,
        teaching_target: latestTarget ? latestTarget.target_completion : null,
        ...rowContext(r),
      };
    });
  } else if (name === "observations") {
    rows = (bundle.student_observations ?? []).map((r: DbRow) => {
      const { session_id: _s, student_id: _st, ...rest } = r;
      return { ...rest, student: lookupName(students, r.student_id) };
    });
  } else {
    const metrics = calculatePerformance(bundle);
    const metricKeys: Record<string, Array<keyof StudentIndicators>> = {
      attendance: ["attendance", "eligible_sessions"],
      assessments: ["average_assessment", "latest_score", "previous_score"],
      topic_attendance: ["missed_topics", "revised_topics", "missed_subject_counts"],
      assignments: ["pending_assignments", "late_submissions"],
    };
    const fields = metricKeys[name];
    if (fields) {
      for (const [sid, entry] of Object.entries(metrics)) {
        const primary = entry[fields[0]];
        if (request.threshold != null && typeof primary === "number" && primary >= request.threshold) continue;
        const projected: DbRow = { student: lookupName(students, sid) };
        for (const k of fields) projected[k] = entry[k];
        rows.push(projected);
      }
    } else {
      const exam = indexBy(bundle.assessments ?? []);
      const enrollments = groupBy(bundle.student_enrollments ?? [], "student_id");
      const column = name.split("_")[0]; // class | batch | subject
      const groupedScores = new Map<string, number[]>();

      for (const row of bundle.assessment_scores ?? []) {
        if (row.status !== "evaluated" || row.marks == null) continue;
        const assessment = exam.get(String(row.assessment_id));
        if (!assessment) continue;
        const validEnrollment = (enrollments.get(String(row.student_id)) ?? []).some(
          e =>
            String(e.starts_on) <= String(assessment.assessment_on) &&
            (!e.ends_on || String(e.ends_on) >= String(assessment.assessment_on))
        );
        if (!validEnrollment) continue;
        const ctx = rowContext(assessment) as Record<string, string | null>;
        const labelVal = column === "batch" ? `${ctx.class ?? ""} · ${ctx.batch ?? ""}` : String(ctx[column] ?? "");
        const maxMarks = Number(assessment.max_marks ?? 100);
        const pct = (Number(row.marks) * 100) / maxMarks;
        const list = groupedScores.get(labelVal) ?? [];
        list.push(pct);
        groupedScores.set(labelVal, list);
      }

      rows = [...groupedScores.entries()].map(([key, vals]) => ({
        [column]: key,
        average_assessment: average(vals),
        evaluated_scores: vals.length,
      }));
    }
  }

  return {
    tool: name,
    count: rows.length,
    records: rows.slice(0, 40),
    truncated: rows.length > 40,
    period: [bundle.from, bundle.to] as [string, string],
  };
}
