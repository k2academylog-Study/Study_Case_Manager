import { list, rowName, type Data, type Item } from "./catalog";

export type AbsenceEventRecord = {
  studentId: string;
  sessionId: string;
  date: string;
  sortTs: string;
  subjectId: string;
  subjectName: string;
  status: string;
};

export type SubjectAbsenceStreak = {
  subjectId: string;
  subjectName: string;
  count: number;
  dates: string[];
};

export type StudentAbsenceAlert = Item & {
  studentId: string;
  threshold: number;
  crossSubjectCount: number;
  crossSubjectNames: string[];
  crossSubjectDates: string[];
  subjectStreaks: SubjectAbsenceStreak[];
};

export type AbsenceStreakRules = {
  threshold: number;
  excludeExcused: boolean;
  latePresent: boolean;
};

export function resolveAbsenceStreakRules(settings?: Record<string, unknown> | null): AbsenceStreakRules {
  const rawThreshold = Number(settings?.consecutive_absences ?? 3);
  return {
    threshold: Number.isFinite(rawThreshold) && rawThreshold >= 1 ? Math.floor(rawThreshold) : 3,
    excludeExcused: settings?.exclude_excused !== false,
    latePresent: settings?.late_present !== false,
  };
}

function sortEventsChronologically(events: AbsenceEventRecord[]): AbsenceEventRecord[] {
  return [...events].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.sortTs.localeCompare(b.sortTs) ||
      a.sessionId.localeCompare(b.sessionId)
  );
}

function updateStreak(
  current: AbsenceEventRecord[],
  event: AbsenceEventRecord,
  rules: AbsenceStreakRules
): AbsenceEventRecord[] {
  if (event.status === "excused") {
    return rules.excludeExcused ? current : [];
  }
  if (event.status === "present" || (event.status === "late" && rules.latePresent)) {
    return [];
  }
  if (event.status === "absent" || (event.status === "late" && !rules.latePresent)) {
    return [...current, event];
  }
  return current;
}

export function computeAttendanceStreaks(
  events: AbsenceEventRecord[],
  rules: AbsenceStreakRules
): StudentAbsenceAlert[] {
  const byStudent = new Map<string, AbsenceEventRecord[]>();
  for (const event of events) {
    if (!event.studentId || !event.sessionId) continue;
    const bucket = byStudent.get(event.studentId);
    if (bucket) bucket.push(event);
    else byStudent.set(event.studentId, [event]);
  }

  const alerts: StudentAbsenceAlert[] = [];
  for (const [studentId, studentEvents] of byStudent) {
    const ordered = sortEventsChronologically(studentEvents);
    let crossTrailing: AbsenceEventRecord[] = [];
    const bySubject = new Map<string, AbsenceEventRecord[]>();

    for (const ev of ordered) {
      crossTrailing = updateStreak(crossTrailing, ev, rules);
      if (ev.subjectId) {
        const prevSub = bySubject.get(ev.subjectId) ?? [];
        bySubject.set(ev.subjectId, updateStreak(prevSub, ev, rules));
      }
    }

    const subjectStreaks: SubjectAbsenceStreak[] = [];
    for (const [subjectId, subTrailing] of bySubject) {
      if (subTrailing.length >= rules.threshold) {
        subjectStreaks.push({
          subjectId,
          subjectName: subTrailing[subTrailing.length - 1]?.subjectName || "Subject",
          count: subTrailing.length,
          dates: subTrailing.map(item => item.date),
        });
      }
    }
    subjectStreaks.sort((a, b) => b.count - a.count || a.subjectName.localeCompare(b.subjectName));

    const hasCrossAlert = crossTrailing.length >= rules.threshold;
    if (!hasCrossAlert && subjectStreaks.length === 0) continue;

    alerts.push({
      id: studentId,
      studentId,
      threshold: rules.threshold,
      crossSubjectCount: crossTrailing.length,
      crossSubjectNames: crossTrailing.map(item => item.subjectName || "Class"),
      crossSubjectDates: crossTrailing.map(item => item.date),
      subjectStreaks,
    });
  }

  return alerts;
}

function buildEventsFromData(data: Data): AbsenceEventRecord[] {
  const sessions = new Map(list(data, "class_sessions").map(s => [String(s.id), s]));
  const assignments = new Map(list(data, "staff_assignments").map(a => [String(a.id), a]));
  const events: AbsenceEventRecord[] = [];

  for (const record of list(data, "attendance_records")) {
    const session = sessions.get(String(record.session_id));
    if (!session || session.status !== "completed") continue;
    const asgn = assignments.get(String(session.staff_assignment_id));
    const subjectId = String(session.subject_id || asgn?.subject_id || "");
    const subjectName = subjectId ? rowName(data, "subjects", subjectId) : "Class";
    events.push({
      studentId: String(record.student_id),
      sessionId: String(session.id),
      date: String(session.date ?? ""),
      sortTs: String(session.actual_start ?? session.created_at ?? ""),
      subjectId,
      subjectName,
      status: String(record.status ?? ""),
    });
  }

  return events;
}

export function getStudentAbsenceAlerts(data: Data): Map<string, StudentAbsenceAlert> {
  const precomputed = data.attendance_streaks as StudentAbsenceAlert[] | undefined;
  if (Array.isArray(precomputed)) {
    return new Map(precomputed.map(alert => [String(alert.studentId || alert.id), alert]));
  }
  const rules = resolveAbsenceStreakRules(list(data, "institution_settings")[0]);
  const computed = computeAttendanceStreaks(buildEventsFromData(data), rules);
  return new Map(computed.map(alert => [alert.studentId, alert]));
}

export function formatAbsenceAlert(
  alert: StudentAbsenceAlert,
  currentSubjectId?: string
): { badge: string; title: string } {
  const matchingSubject = currentSubjectId
    ? alert.subjectStreaks.find(item => item.subjectId === currentSubjectId)
    : undefined;
  const primarySubject = matchingSubject ?? alert.subjectStreaks[0];
  const hasCross = alert.crossSubjectCount >= alert.threshold;

  const crossSubjectsOrdered: string[] = [];
  for (const name of alert.crossSubjectNames) {
    if (!crossSubjectsOrdered.includes(name)) crossSubjectsOrdered.push(name);
  }
  const crossSummary = crossSubjectsOrdered.slice(-3).join(", ");
  const crossTrail = alert.crossSubjectNames
    .map((subj, idx) => {
      const dt = alert.crossSubjectDates[idx];
      return dt ? `${subj} (${dt})` : subj;
    })
    .slice(-alert.crossSubjectCount)
    .join(" -> ");

  if (hasCross && primarySubject) {
    const sameCount = primarySubject.count;
    return {
      badge: `${alert.crossSubjectCount} continuous absent (${primarySubject.subjectName} x${sameCount})`,
      title: `Absent ${alert.crossSubjectCount} consecutive classes across subjects: ${crossTrail}. Also absent ${sameCount} consecutive ${primarySubject.subjectName} classes.`,
    };
  }

  if (hasCross) {
    return {
      badge: `${alert.crossSubjectCount} continuous absent${crossSummary ? ` · ${crossSummary}` : ""}`,
      title: `Absent ${alert.crossSubjectCount} consecutive classes across subjects: ${crossTrail}.`,
    };
  }

  return {
    badge: `${primarySubject.count} ${primarySubject.subjectName} absent`,
    title: `Absent ${primarySubject.count} consecutive ${primarySubject.subjectName} classes (${primarySubject.dates.slice(-primarySubject.count).join(", ")}).`,
  };
}
