import { list, type Data, type Item } from "./catalog";

export type ResolvedSubject = { id: string; name: string };

export type StaffSubjectScope = {
  staff: Item | undefined;
  assignments: Item[];
  assignedBatchIds: Set<string>;
  assignedClassIds: Set<string>;
  handledSubjectNames: string[];
  handledSubjects: ResolvedSubject[];
  otherSubjects: ResolvedSubject[];
};

/** Parse comma-separated `handled_subjects`, deduplicating case-insensitively. */
export function parseHandledSubjects(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Merge extra subject names into an existing comma-separated `handled_subjects` string. */
export function mergeHandledSubjectNames(existingRaw: unknown, extraNames: string[]): string | null {
  const merged = parseHandledSubjects(existingRaw);
  const seen = new Set(merged.map(name => name.toLowerCase()));
  for (const raw of extraNames) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (key === "general" || seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  return merged.length > 0 ? merged.join(", ") : null;
}

/**
 * Resolve all subjects, batches, and classes allocated to a staff member from
 * both `staff.handled_subjects` and active `staff_assignments`.
 */
export function resolveStaffSubjectScope(
  data: Data,
  staffId?: string | null,
  fallbackUserName?: string
): StaffSubjectScope {
  const allStaff = list(data, "staff");
  const allBatches = list(data, "batches");
  const catalogSubjects = list(data, "subjects");

  const staff =
    (staffId ? allStaff.find(s => s.id === staffId) : undefined) ??
    (!staffId && fallbackUserName ? allStaff.find(s => s.name === fallbackUserName || s.email === fallbackUserName) : undefined) ??
    (!staffId && !fallbackUserName ? allStaff[0] : undefined);

  const assignments = staff
    ? list(data, "staff_assignments").filter(a => a.staff_id === staff.id && a.active !== false)
    : [];

  const assignedBatchIds = new Set(assignments.map(a => String(a.batch_id ?? "")).filter(Boolean));
  const assignedClassIds = new Set(
    allBatches
      .filter(b => assignedBatchIds.has(String(b.id)))
      .map(b => String(b.class_id ?? ""))
      .filter(Boolean)
  );

  const handledSubjectNames = parseHandledSubjects(staff?.handled_subjects);
  const handledKeySet = new Set(handledSubjectNames.map(name => name.toLowerCase()));
  const assignedSubIds = new Set(assignments.map(a => String(a.subject_id ?? "")).filter(Boolean));

  const handledSubjects: ResolvedSubject[] = [];
  const seenNames = new Set<string>();

  for (const sub of catalogSubjects) {
    const name = String(sub.name ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (handledKeySet.has(key) || assignedSubIds.has(sub.id)) {
      if (!seenNames.has(key)) {
        seenNames.add(key);
        handledSubjects.push({ id: sub.id, name });
      }
    }
  }

  for (const name of handledSubjectNames) {
    const key = name.toLowerCase();
    if (!seenNames.has(key)) {
      seenNames.add(key);
      const matchedCatalog = catalogSubjects.find(s => String(s.name ?? "").trim().toLowerCase() === key);
      handledSubjects.push({ id: matchedCatalog?.id ?? `name:${name}`, name });
    }
  }

  handledSubjects.sort((a, b) => {
    const aGen = a.name.toLowerCase() === "general";
    const bGen = b.name.toLowerCase() === "general";
    if (aGen !== bGen) return aGen ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  const handledIds = new Set(handledSubjects.map(s => s.id));
  const otherSubjects: ResolvedSubject[] = catalogSubjects
    .filter(s => {
      const name = String(s.name ?? "").trim();
      return name && !handledIds.has(s.id) && !seenNames.has(name.toLowerCase());
    })
    .map(s => ({ id: s.id, name: String(s.name ?? "").trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    staff,
    assignments,
    assignedBatchIds,
    assignedClassIds,
    handledSubjectNames,
    handledSubjects,
    otherSubjects,
  };
}

/**
 * Restricts staff-owned academic records in a workspace dataset to a single staff member
 * so one teacher's assignments, attendance sessions, marks, and observations never leak to another.
 */
export function scopeDataForStaff(data: Data, staffId: string | null | undefined): Data {
  const sid = staffId ? String(staffId) : "";
  const next: Data = { ...data };

  next.staff = sid ? list(data, "staff").filter(row => String(row.id) === sid) : [];
  if ("staff_assignments" in data) {
    next.staff_assignments = sid
      ? list(data, "staff_assignments").filter(row => String(row.staff_id ?? "") === sid)
      : [];
  }
  const myAssignmentIds = new Set(list(next, "staff_assignments").map(row => String(row.id)));

  if ("class_sessions" in data) {
    next.class_sessions = sid
      ? list(data, "class_sessions").filter(
          row => myAssignmentIds.has(String(row.staff_assignment_id ?? "")) || String(row.staff_id ?? "") === sid
        )
      : [];
  }
  const mySessionIds = new Set(list(next, "class_sessions").map(row => String(row.id)));

  if ("attendance_records" in data) {
    next.attendance_records = list(data, "attendance_records").filter(row => mySessionIds.has(String(row.session_id ?? "")));
  }
  if ("session_topics" in data) {
    next.session_topics = list(data, "session_topics").filter(row => mySessionIds.has(String(row.session_id ?? "")));
  }
  if ("session_subtopics" in data) {
    next.session_subtopics = list(data, "session_subtopics").filter(row => mySessionIds.has(String(row.session_id ?? "")));
  }

  if ("assignments" in data) {
    next.assignments = sid
      ? list(data, "assignments").filter(
          row => myAssignmentIds.has(String(row.staff_assignment_id ?? "")) || String(row.staff_id ?? "") === sid
        )
      : [];
  }
  const myWorkIds = new Set(list(next, "assignments").map(row => String(row.id)));
  if ("assignment_submissions" in data) {
    next.assignment_submissions = list(data, "assignment_submissions").filter(row =>
      myWorkIds.has(String(row.assignment_id ?? ""))
    );
  }
  if ("assignment_topics" in data) {
    next.assignment_topics = list(data, "assignment_topics").filter(row => myWorkIds.has(String(row.assignment_id ?? "")));
  }

  if ("assessments" in data) {
    next.assessments = sid
      ? list(data, "assessments").filter(
          row => myAssignmentIds.has(String(row.staff_assignment_id ?? "")) || String(row.staff_id ?? "") === sid
        )
      : [];
  }
  const myAssessmentIds = new Set(list(next, "assessments").map(row => String(row.id)));
  if ("assessment_scores" in data) {
    next.assessment_scores = list(data, "assessment_scores").filter(row =>
      myAssessmentIds.has(String(row.assessment_id ?? ""))
    );
  }
  if ("assessment_topics" in data) {
    next.assessment_topics = list(data, "assessment_topics").filter(row =>
      myAssessmentIds.has(String(row.assessment_id ?? ""))
    );
  }
  if ("assessment_questions" in data) {
    next.assessment_questions = list(data, "assessment_questions").filter(row =>
      myAssessmentIds.has(String(row.assessment_id ?? ""))
    );
  }
  const myQuestionIds = new Set(list(next, "assessment_questions").map(row => String(row.id)));
  const myScoreIds = new Set(list(next, "assessment_scores").map(row => String(row.id)));
  if ("assessment_question_scores" in data) {
    next.assessment_question_scores = list(data, "assessment_question_scores").filter(
      row =>
        (row.question_id ? myQuestionIds.has(String(row.question_id)) : false) ||
        (row.assessment_score_id ? myScoreIds.has(String(row.assessment_score_id)) : false) ||
        (row.score_id ? myScoreIds.has(String(row.score_id)) : false)
    );
  }

  if ("topic_progress" in data) {
    next.topic_progress = list(data, "topic_progress").filter(row =>
      myAssignmentIds.has(String(row.staff_assignment_id ?? ""))
    );
  }
  if ("syllabus_targets" in data) {
    next.syllabus_targets = list(data, "syllabus_targets").filter(row =>
      myAssignmentIds.has(String(row.staff_assignment_id ?? ""))
    );
  }
  if ("syllabus_tracker_plans" in data) {
    next.syllabus_tracker_plans = list(data, "syllabus_tracker_plans").filter(
      row => !row.staff_assignment_id || myAssignmentIds.has(String(row.staff_assignment_id))
    );
  }

  if ("student_observations" in data) {
    next.student_observations = sid
      ? list(data, "student_observations").filter(
          row =>
            String(row.staff_id ?? "") === sid ||
            (row.session_id ? mySessionIds.has(String(row.session_id)) : false)
        )
      : [];
  }

  return next;
}
