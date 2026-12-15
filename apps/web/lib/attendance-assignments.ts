import { list, type Data, type Item } from "./catalog";

export const MAX_ATTENDANCE_ASSIGNMENTS = 2;

export function eligibleAssignmentStudentIdSet(
  data: Data,
  assignment: Item | null | undefined,
  fallbackBatchId?: string
): Set<string> {
  if (!assignment) return new Set<string>();
  const asgn = list(data, "staff_assignments").find(a => a.id === assignment.staff_assignment_id);
  const batchId = String(asgn?.batch_id || fallbackBatchId || "");
  const assignedDay = String(assignment.assigned_on ?? "").slice(0, 10);
  if (!batchId || !assignedDay) return new Set<string>();
  return new Set(
    list(data, "student_enrollments")
      .filter(e =>
        String(e.batch_id) === batchId &&
        String(e.starts_on) <= assignedDay &&
        (!e.ends_on || String(e.ends_on) >= assignedDay)
      )
      .map(e => String(e.student_id))
  );
}

export type AssignmentType = "written_assignment" | "seminar" | "quiz" | "project" | "homework";

/** Returns true when an assignment submission status counts as submitted. */
export function isSubmittedAssignmentStatus(status: unknown): boolean {
  return status === "submitted" || status === "late" || status === "evaluated";
}

/** Counts how many of the visible latest `assignments` each student has submitted. */
export function countSubmittedAssignmentsByStudent(
  data: Data,
  assignments: Item[],
  submissionEdits: Record<string, Record<string, unknown>> = {},
): Map<string, number> {
  const counts = new Map<string, number>();
  if (assignments.length === 0) return counts;
  const visibleIds = new Set(assignments.map(a => String(a.id)));
  const statusByAssignment = new Map<string, Map<string, unknown>>();

  for (const row of list(data, "assignment_submissions")) {
    const assignmentId = String(row.assignment_id);
    if (!visibleIds.has(assignmentId)) continue;
    let perStudent = statusByAssignment.get(assignmentId);
    if (!perStudent) {
      perStudent = new Map();
      statusByAssignment.set(assignmentId, perStudent);
    }
    perStudent.set(String(row.student_id), row.status);
  }

  for (const assignmentId of visibleIds) {
    const edits = submissionEdits[assignmentId];
    if (!edits) continue;
    let perStudent = statusByAssignment.get(assignmentId);
    if (!perStudent) {
      perStudent = new Map();
      statusByAssignment.set(assignmentId, perStudent);
    }
    for (const [studentId, status] of Object.entries(edits)) {
      perStudent.set(studentId, status);
    }
  }

  for (const perStudent of statusByAssignment.values()) {
    for (const [studentId, status] of perStudent) {
      if (isSubmittedAssignmentStatus(status)) {
        counts.set(studentId, (counts.get(studentId) ?? 0) + 1);
      }
    }
  }

  return counts;
}

/** Parses structured assignment metadata encoded in the `instructions` field or title/description. */
export function parseAssignmentMeta(item?: Item | null) {
  let kind: AssignmentType = "written_assignment";
  let subtopicIds: string[] = [];
  let detailsText: string = String(item?.instructions ?? "");
  let batchId = "";
  let classId = "";
  let subjectId = "";

  if (item?.instructions) {
    try {
      const parsed = JSON.parse(String(item.instructions));
      if (parsed && typeof parsed === "object") {
        if (parsed.kind) kind = parsed.kind as AssignmentType;
        if (parsed.batch_id) batchId = String(parsed.batch_id);
        if (parsed.class_id) classId = String(parsed.class_id);
        if (parsed.subject_id) subjectId = String(parsed.subject_id);
        if (Array.isArray(parsed.subtopic_ids)) subtopicIds = parsed.subtopic_ids.map(String);
        if (parsed.details !== undefined) detailsText = String(parsed.details);
      }
    } catch { }
  }

  const desc = String(item?.description ?? "").toLowerCase();
  const title = String(item?.title ?? "").toLowerCase();
  if (desc.includes("seminar") || title.includes("seminar")) kind = "seminar";
  else if (desc.includes("quiz") || title.includes("quiz")) kind = "quiz";
  else if (desc.includes("project") || title.includes("project")) kind = "project";
  else if (desc.includes("homework") || title.includes("homework")) kind = "homework";
  else if (desc.includes("written") || title.includes("written")) kind = "written_assignment";

  return { kind, subtopicIds, detailsText, batchId, classId, subjectId };
}

/**
 * Selects only the latest `limit` (default 2) assignments for the Mark Attendance
 * assignment dropdown without removing or mutating underlying records.
 */
export function selectAttendanceAssignments(
  data: Data,
  selectedBatch: string,
  selectedSubject: string,
  limit = MAX_ATTENDANCE_ASSIGNMENTS,
): Item[] {
  if (!selectedBatch || limit <= 0) return [];
  const staffAsgns = list(data, "staff_assignments").filter(a => a.batch_id === selectedBatch);
  const asgnIds = new Set(staffAsgns.map(a => a.id));

  const allBatchAssignments = list(data, "assignments").filter(a => {
    if (asgnIds.has(String(a.staff_assignment_id))) return true;
    const meta = parseAssignmentMeta(a);
    return Boolean(meta.batchId && meta.batchId === selectedBatch);
  });

  const allSubjects = list(data, "subjects");
  const subObj = allSubjects.find(s => s.id === selectedSubject);
  const selectedSubName = String(subObj?.name ?? "").trim().toLowerCase();

  return allBatchAssignments.sort((a, b) => {
    const metaA = parseAssignmentMeta(a);
    const metaB = parseAssignmentMeta(b);
    const saA = staffAsgns.find(sa => sa.id === a.staff_assignment_id);
    const saB = staffAsgns.find(sa => sa.id === b.staff_assignment_id);

    const subIdA = metaA.subjectId || saA?.subject_id;
    const subIdB = metaB.subjectId || saB?.subject_id;

    const subNameA = String(allSubjects.find(s => s.id === subIdA)?.name ?? "").trim().toLowerCase();
    const subNameB = String(allSubjects.find(s => s.id === subIdB)?.name ?? "").trim().toLowerCase();

    const aExact = (selectedSubject && subIdA === selectedSubject) || (selectedSubName && subNameA === selectedSubName);
    const bExact = (selectedSubject && subIdB === selectedSubject) || (selectedSubName && subNameB === selectedSubName);

    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;

    const aGeneral = !subIdA || subNameA === "general";
    const bGeneral = !subIdB || subNameB === "general";

    if (aGeneral && !bGeneral) return -1;
    if (!aGeneral && bGeneral) return 1;

    const dueDiff = String(b.due_on ?? "").localeCompare(String(a.due_on ?? ""));
    if (dueDiff !== 0) return dueDiff;
    const assignedDiff = String(b.assigned_on ?? "").localeCompare(String(a.assigned_on ?? ""));
    if (assignedDiff !== 0) return assignedDiff;
    return String(b.created_at ?? b.id ?? "").localeCompare(String(a.created_at ?? a.id ?? ""));
  }).slice(0, limit);
}
