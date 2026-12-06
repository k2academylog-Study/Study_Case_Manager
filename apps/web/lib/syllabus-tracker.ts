import { list, type Data, type Item } from "./catalog";
import { academicDate, inRange, relativeDate, syllabusProgress } from "./metrics";
import { deriveChapterStatus, deriveTopicStatus } from "./syllabus-attendance";

export type TrackerPeriod = "day" | "week" | "month";

export type SyllabusTrackerFilters = {
  period: TrackerPeriod;
  anchorDate: string;
  allDates?: boolean;
  classId?: string;
  batchId?: string;
  staffId?: string;
  subjectId?: string;
  search?: string;
};

export type TrackerSessionEntry = {
  id: string;
  date: string;
  durationMinutes: number;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  staffId: string;
  staffName: string;
  subjectId: string;
  subjectName: string;
  revision: boolean;
  chapters: string[];
  completedTopics: string[];
  inProgressTopics: string[];
  completedSubtopics: string[];
  inProgressSubtopics: string[];
  notes: string;
};

export type TrackerDayGroup = {
  date: string;
  label: string;
  entries: TrackerSessionEntry[];
  completedCount: number;
  inProgressCount: number;
};

export type TrackerAssignmentSummary = {
  assignmentId: string;
  staffId: string;
  staffName: string;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectName: string;
  totalChapters: number;
  completedChapters: number;
  totalTopics: number;
  completedTopics: number;
  inProgressTopics: number;
  completionPercent: number | null;
  sessionsInPeriod: number;
};

export type SyllabusTrackerResult = {
  range: { from: string; to: string; label: string };
  entries: TrackerSessionEntry[];
  dayGroups: TrackerDayGroup[];
  summaries: TrackerAssignmentSummary[];
  kpis: {
    sessionsLogged: number;
    activeTeachers: number;
    completedEntries: number;
    inProgressEntries: number;
    overallCompletion: number | null;
  };
};

export function trackerDateRange(
  period: TrackerPeriod,
  anchorDate: string,
  timezone = "Asia/Kolkata"
): { from: string; to: string; label: string } {
  const safeAnchor = /^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? anchorDate : new Date().toISOString().slice(0, 10);
  if (period === "day") {
    return {
      from: safeAnchor,
      to: safeAnchor,
      label: academicDate(new Date(safeAnchor + "T12:00:00Z"), timezone, true),
    };
  }
  if (period === "week") {
    const dt = new Date(safeAnchor + "T12:00:00Z");
    const dayOfWeek = dt.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const from = relativeDate(safeAnchor, mondayOffset);
    const to = relativeDate(from, 6);
    const fmt = (ymd: string) =>
      new Date(ymd + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    return {
      from,
      to,
      label: `${fmt(from)} – ${fmt(to)}`,
    };
  }
  const [yStr, mStr] = safeAnchor.split("-");
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;
  const firstDay = `${yStr}-${mStr}-01`;
  const lastDayDate = new Date(Date.UTC(year, monthIndex + 1, 0));
  const to = lastDayDate.toISOString().slice(0, 10);
  const label = new Date(firstDay + "T12:00:00Z").toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { from: firstDay, to, label };
}

export function shiftAnchorDate(period: TrackerPeriod, anchorDate: string, direction: -1 | 1): string {
  const safeAnchor = /^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? anchorDate : new Date().toISOString().slice(0, 10);
  if (period === "day") return relativeDate(safeAnchor, direction);
  if (period === "week") return relativeDate(safeAnchor, direction * 7);
  const [yStr, mStr] = safeAnchor.split("-");
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + direction, 15));
  return dt.toISOString().slice(0, 10);
}

export function buildSyllabusTrackerData(
  data: Data,
  filters: SyllabusTrackerFilters,
  timezone = "Asia/Kolkata"
): SyllabusTrackerResult {
  const range = trackerDateRange(filters.period, filters.anchorDate, timezone);
  const classes = list(data, "classes");
  const batches = list(data, "batches");
  const subjects = list(data, "subjects");
  const staffList = list(data, "staff");
  const assignments = list(data, "staff_assignments");
  const syllabi = list(data, "syllabi");
  const chapters = list(data, "chapters");
  const topics = list(data, "topics");
  const subtopics = list(data, "subtopics");
  const sessionTopics = list(data, "session_topics");
  const sessionSubtopics = list(data, "session_subtopics");
  const topicProgress = list(data, "topic_progress");

  const classMap = new Map(classes.map(c => [c.id, c]));
  const batchMap = new Map(batches.map(b => [b.id, b]));
  const subjectMap = new Map(subjects.map(s => [s.id, s]));
  const staffMap = new Map(staffList.map(st => [st.id, st]));
  const assignmentMap = new Map(assignments.map(a => [a.id, a]));
  const chapterMap = new Map(chapters.map(ch => [ch.id, ch]));
  const topicMap = new Map(topics.map(t => [t.id, t]));
  const subtopicMap = new Map(subtopics.map(st => [st.id, st]));

  const subtopicsByTopic: Record<string, Item[]> = {};
  for (const st of subtopics) {
    const tid = String(st.topic_id ?? "");
    (subtopicsByTopic[tid] ??= []).push(st);
  }

  const sessionTopicsBySession = Map.groupBy(sessionTopics, row => String(row.session_id));
  const sessionSubtopicsBySession = Map.groupBy(sessionSubtopics, row => String(row.session_id));

  const q = (filters.search ?? "").trim().toLowerCase();

  const entries: TrackerSessionEntry[] = [];
  for (const session of list(data, "class_sessions")) {
    if (session.status !== "completed") continue;
    const date = String(session.date ?? "").slice(0, 10);
    if (!date) continue;
    if (!filters.allDates && !inRange(date, range.from, range.to)) continue;

    const asgn = assignmentMap.get(String(session.staff_assignment_id ?? ""));
    const batchId = String(session.batch_id ?? asgn?.batch_id ?? "");
    const batch = batchMap.get(batchId);
    const classId = String(batch?.class_id ?? "");
    const subjectId = String(session.subject_id ?? asgn?.subject_id ?? "");
    const staffId = String(session.staff_id ?? asgn?.staff_id ?? "");

    if (filters.classId && classId !== filters.classId) continue;
    if (filters.batchId && batchId !== filters.batchId) continue;
    if (filters.staffId && staffId !== filters.staffId) continue;
    if (filters.subjectId && subjectId !== filters.subjectId) continue;

    const className = String(classMap.get(classId)?.name ?? "—");
    const batchName = String(batch?.name ?? "—");
    const subjectName = String(subjectMap.get(subjectId)?.name ?? "General");
    const staffName = String(staffMap.get(staffId)?.name ?? "Assigned Staff");

    const sTopics = sessionTopicsBySession.get(String(session.id)) ?? [];
    const sSubtopics = sessionSubtopicsBySession.get(String(session.id)) ?? [];

    const chapterSet = new Set<string>();
    const completedTopics: string[] = [];
    const inProgressTopics: string[] = [];
    const completedSubtopics: string[] = [];
    const inProgressSubtopics: string[] = [];

    for (const row of sTopics) {
      const tp = topicMap.get(String(row.topic_id));
      if (!tp) continue;
      const ch = chapterMap.get(String(tp.chapter_id));
      if (ch?.name) chapterSet.add(String(ch.name));
      if (row.status === "in_progress") {
        inProgressTopics.push(String(tp.name));
      } else {
        completedTopics.push(String(tp.name));
      }
    }

    for (const row of sSubtopics) {
      const sub = subtopicMap.get(String(row.subtopic_id));
      if (!sub) continue;
      const tp = topicMap.get(String(sub.topic_id));
      const ch = tp ? chapterMap.get(String(tp.chapter_id)) : undefined;
      if (ch?.name) chapterSet.add(String(ch.name));
      const label = tp ? `${tp.name} → ${sub.name}` : String(sub.name);
      if (row.status === "in_progress") {
        inProgressSubtopics.push(label);
      } else {
        completedSubtopics.push(label);
      }
    }

    const notes = String(session.notes ?? "").trim();

    if (q) {
      const haystack = [
        staffName,
        subjectName,
        className,
        batchName,
        ...chapterSet,
        ...completedTopics,
        ...inProgressTopics,
        ...completedSubtopics,
        ...inProgressSubtopics,
        notes,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) continue;
    }

    entries.push({
      id: String(session.id),
      date,
      durationMinutes: Number(session.duration_minutes ?? 45),
      classId,
      className,
      batchId,
      batchName,
      staffId,
      staffName,
      subjectId,
      subjectName,
      revision: Boolean(session.revision),
      chapters: [...chapterSet],
      completedTopics: [...new Set(completedTopics)],
      inProgressTopics: [...new Set(inProgressTopics)],
      completedSubtopics: [...new Set(completedSubtopics)],
      inProgressSubtopics: [...new Set(inProgressSubtopics)],
      notes,
    });
  }

  entries.sort((a, b) => b.date.localeCompare(a.date) || a.staffName.localeCompare(b.staffName));

  // Group entries by date for clear daily inspection across Day / Week / Month views
  const groupMap = new Map<string, TrackerSessionEntry[]>();
  for (const entry of entries) {
    const arr = groupMap.get(entry.date);
    if (arr) arr.push(entry);
    else groupMap.set(entry.date, [entry]);
  }
  const dayGroups: TrackerDayGroup[] = [...groupMap.entries()].map(([date, dayEntries]) => ({
    date,
    label: academicDate(new Date(date + "T12:00:00Z"), timezone, true),
    entries: dayEntries,
    completedCount: dayEntries.reduce(
      (sum, e) => sum + e.completedTopics.length + e.completedSubtopics.length,
      0
    ),
    inProgressCount: dayEntries.reduce(
      (sum, e) => sum + e.inProgressTopics.length + e.inProgressSubtopics.length,
      0
    ),
  }));

  // Build teacher-batch-subject syllabus progress summaries
  const scopedAssignments = assignments.filter(a => {
    if (a.active === false) return false;
    const batch = batchMap.get(String(a.batch_id));
    const classId = String(batch?.class_id ?? "");
    if (filters.classId && classId !== filters.classId) return false;
    if (filters.batchId && String(a.batch_id) !== filters.batchId) return false;
    if (filters.staffId && String(a.staff_id) !== filters.staffId) return false;
    if (filters.subjectId && String(a.subject_id) !== filters.subjectId) return false;
    if (q) {
      const hay = [
        staffMap.get(String(a.staff_id))?.name,
        subjectMap.get(String(a.subject_id))?.name,
        classMap.get(classId)?.name,
        batch?.name,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q) && !entries.some(e => e.batchId === a.batch_id && e.subjectId === a.subject_id && e.staffId === a.staff_id)) {
        return false;
      }
    }
    return true;
  });

  const summaries: TrackerAssignmentSummary[] = scopedAssignments.map(a => {
    const batch = batchMap.get(String(a.batch_id));
    const classId = String(batch?.class_id ?? "");
    const syllabusRows = syllabi.filter(
      s =>
        s.class_id === classId &&
        s.subject_id === a.subject_id &&
        (!batch?.academic_year_id || s.academic_year_id === batch.academic_year_id)
    );
    const syllabusIds = new Set(syllabusRows.map(s => String(s.id)));
    const matchingChapters = chapters.filter(c => syllabusIds.has(String(c.syllabus_id)));
    const chapterIds = new Set(matchingChapters.map(c => String(c.id)));
    const matchingTopics = topics.filter(t => chapterIds.has(String(t.chapter_id)));

    const asgnProgress = topicProgress.filter(p => p.staff_assignment_id === a.id);
    const doneSubs = new Set(
      asgnProgress.filter(p => p.subtopic_id && p.status === "completed").map(p => String(p.subtopic_id))
    );
    const inProgSubs = new Set(
      asgnProgress.filter(p => p.subtopic_id && p.status === "in_progress").map(p => String(p.subtopic_id))
    );
    const doneTopicsNoSub = new Set(
      asgnProgress.filter(p => !p.subtopic_id && p.status === "completed").map(p => String(p.topic_id))
    );
    const inProgTopicsNoSub = new Set(
      asgnProgress.filter(p => !p.subtopic_id && p.status === "in_progress").map(p => String(p.topic_id))
    );

    let completedChapters = 0;
    let completedTopics = 0;
    let inProgressTopics = 0;

    for (const ch of matchingChapters) {
      const chTopics = matchingTopics.filter(t => t.chapter_id === ch.id);
      const chState = deriveChapterStatus(
        chTopics,
        subtopicsByTopic,
        doneSubs,
        inProgSubs,
        doneTopicsNoSub,
        inProgTopicsNoSub
      );
      if (chState.status === "completed") completedChapters++;
    }

    for (const tp of matchingTopics) {
      const tid = String(tp.id);
      const tState = deriveTopicStatus(
        tid,
        subtopicsByTopic[tid] ?? [],
        doneSubs,
        inProgSubs,
        doneTopicsNoSub,
        inProgTopicsNoSub
      );
      if (tState === "completed") completedTopics++;
      else if (tState === "in_progress") inProgressTopics++;
    }

    const sessionsInPeriod = entries.filter(
      e => e.batchId === a.batch_id && e.subjectId === a.subject_id && e.staffId === a.staff_id
    ).length;

    return {
      assignmentId: String(a.id),
      staffId: String(a.staff_id),
      staffName: String(staffMap.get(String(a.staff_id))?.name ?? "Staff"),
      classId,
      className: String(classMap.get(classId)?.name ?? "Class"),
      batchId: String(a.batch_id),
      batchName: String(batch?.name ?? "Batch"),
      subjectId: String(a.subject_id),
      subjectName: String(subjectMap.get(String(a.subject_id))?.name ?? "Subject"),
      totalChapters: matchingChapters.length,
      completedChapters,
      totalTopics: matchingTopics.length,
      completedTopics,
      inProgressTopics,
      completionPercent: syllabusProgress(data, asgnProgress, [a]),
      sessionsInPeriod,
    };
  });

  summaries.sort(
    (a, b) => b.sessionsInPeriod - a.sessionsInPeriod || a.staffName.localeCompare(b.staffName) || a.className.localeCompare(b.className)
  );

  const scopedProg = topicProgress.filter(p => scopedAssignments.some(a => a.id === p.staff_assignment_id));
  return {
    range,
    entries,
    dayGroups,
    summaries,
    kpis: {
      sessionsLogged: entries.length,
      activeTeachers: new Set(entries.map(e => e.staffId).filter(Boolean)).size,
      completedEntries: entries.reduce((sum, e) => sum + e.completedTopics.length + e.completedSubtopics.length, 0),
      inProgressEntries: entries.reduce((sum, e) => sum + e.inProgressTopics.length + e.inProgressSubtopics.length, 0),
      overallCompletion: syllabusProgress(data, scopedProg, scopedAssignments),
    },
  };
}
