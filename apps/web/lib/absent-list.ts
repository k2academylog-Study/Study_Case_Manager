import { list, type Data } from "./catalog";
import { relativeDate } from "./metrics";

export type AbsentPeriodMode = "day" | "week" | "month" | "all";

export interface AbsentEntry {
  id: string;
  sessionId: string;
  date: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectName: string;
  staffId: string;
  staffName: string;
  remarks: string;
}

export interface AbsentFilters {
  period: AbsentPeriodMode;
  anchorDate: string;
  classId?: string;
  batchId?: string;
  subjectId?: string;
  staffId?: string;
  search?: string;
}

export interface AbsentClassGroup {
  classId: string;
  className: string;
  totalAbsences: number;
  uniqueStudents: number;
  entries: AbsentEntry[];
}

export interface AbsentSummary {
  totalAbsences: number;
  uniqueStudents: number;
  classesAffected: number;
  sessionsAffected: number;
}

export function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return { from: `${ym}-01`, to: `${ym}-28` };
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function shiftAbsentMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function absentPeriodRange(
  period: AbsentPeriodMode,
  anchorDate: string,
): { from?: string; to?: string; label: string } {
  if (period === "day") {
    return { from: anchorDate, to: anchorDate, label: anchorDate };
  }
  if (period === "week") {
    const from = relativeDate(anchorDate, -6);
    return { from, to: anchorDate, label: `${from} to ${anchorDate}` };
  }
  if (period === "month") {
    const ym = anchorDate.slice(0, 7);
    const { from, to } = monthBounds(ym);
    return { from, to, label: `${from} to ${to}` };
  }
  return { label: "All dates" };
}

export function buildAbsentEntries(data: Data): AbsentEntry[] {
  const sessions = new Map(
    list(data, "class_sessions")
      .filter(s => s.status === "completed")
      .map(s => [String(s.id), s]),
  );
  if (sessions.size === 0) return [];

  const students = new Map(list(data, "students").map(s => [String(s.id), s]));
  const assignments = new Map(list(data, "staff_assignments").map(a => [String(a.id), a]));
  const batches = new Map(list(data, "batches").map(b => [String(b.id), b]));
  const classes = new Map(list(data, "classes").map(c => [String(c.id), c]));
  const subjects = new Map(list(data, "subjects").map(s => [String(s.id), s]));
  const staff = new Map(list(data, "staff").map(st => [String(st.id), st]));

  const entries: AbsentEntry[] = [];
  for (const record of list(data, "attendance_records")) {
    if (String(record.status ?? "").trim().toLowerCase() !== "absent") continue;
    const sessionId = String(record.session_id ?? "");
    const session = sessions.get(sessionId);
    if (!session) continue;

    const studentId = String(record.student_id ?? "");
    const student = students.get(studentId);
    const asgn = assignments.get(String(session.staff_assignment_id ?? ""));

    const batchId = String(session.batch_id || asgn?.batch_id || student?.batch_id || "");
    const batch = batches.get(batchId);
    const classId = String(batch?.class_id || student?.class_id || "");
    const classObj = classes.get(classId);

    const subjectId = String(session.subject_id || asgn?.subject_id || "");
    const subjectObj = subjects.get(subjectId);

    const staffId = String(session.staff_id || asgn?.staff_id || "");
    const staffObj = staff.get(staffId);

    entries.push({
      id: String(record.id),
      sessionId,
      date: String(session.date ?? "").slice(0, 10),
      studentId,
      studentName: String(student?.name ?? "Unknown student"),
      admissionNumber: String(student?.admission_number ?? ""),
      classId,
      className: String(classObj?.name ?? (classId ? `Class ${classId}` : "Unassigned class")),
      batchId,
      batchName: String(batch?.name ?? (batchId ? batchId : "—")),
      subjectId,
      subjectName: String(subjectObj?.name ?? "General"),
      staffId,
      staffName: String(staffObj?.name ?? "—"),
      remarks: String(record.remarks ?? ""),
    });
  }

  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.className.localeCompare(b.className, undefined, { numeric: true }) ||
      a.batchName.localeCompare(b.batchName, undefined, { numeric: true }) ||
      a.studentName.localeCompare(b.studentName),
  );
}

export function filterAbsentEntries(entries: AbsentEntry[], filters: AbsentFilters): AbsentEntry[] {
  const { from, to } = absentPeriodRange(filters.period, filters.anchorDate);
  const query = (filters.search ?? "").trim().toLowerCase();

  return entries.filter(entry => {
    if (from && entry.date < from) return false;
    if (to && entry.date > to) return false;
    if (filters.classId && entry.classId !== filters.classId) return false;
    if (filters.batchId && entry.batchId !== filters.batchId) return false;
    if (filters.subjectId && entry.subjectId !== filters.subjectId) return false;
    if (filters.staffId && entry.staffId !== filters.staffId) return false;
    if (query) {
      const matches =
        entry.studentName.toLowerCase().includes(query) ||
        entry.admissionNumber.toLowerCase().includes(query) ||
        entry.className.toLowerCase().includes(query) ||
        entry.batchName.toLowerCase().includes(query) ||
        entry.subjectName.toLowerCase().includes(query) ||
        entry.staffName.toLowerCase().includes(query) ||
        entry.remarks.toLowerCase().includes(query) ||
        entry.date.includes(query);
      if (!matches) return false;
    }
    return true;
  });
}

export function groupAbsentByClass(entries: AbsentEntry[]): AbsentClassGroup[] {
  const map = new Map<string, AbsentEntry[]>();
  for (const entry of entries) {
    const key = entry.classId || `__unassigned__:${entry.className}`;
    const bucket = map.get(key);
    if (bucket) bucket.push(entry);
    else map.set(key, [entry]);
  }

  return [...map.entries()]
    .map(([key, groupEntries]) => {
      const first = groupEntries[0];
      return {
        classId: first?.classId || key,
        className: first?.className ?? "Unassigned class",
        totalAbsences: groupEntries.length,
        uniqueStudents: new Set(groupEntries.map(e => e.studentId)).size,
        entries: groupEntries,
      };
    })
    .sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }));
}

export function summarizeAbsentEntries(entries: AbsentEntry[]): AbsentSummary {
  return {
    totalAbsences: entries.length,
    uniqueStudents: new Set(entries.map(e => e.studentId)).size,
    classesAffected: new Set(entries.map(e => e.classId || e.className)).size,
    sessionsAffected: new Set(entries.map(e => e.sessionId)).size,
  };
}
