import { list, rowName, type Data, type Item } from "./catalog";
import type { Filters } from "./metrics";
import {
  extractPracticeActivitiesFromNotes, MIDDLE_PRACTICE_ACTIVITIES, practiceActivitiesForClass,
  type ChapterPractice, type PracticeActivity,
} from "./practice-mode";
import { matchesSyllabusSubject } from "./syllabus-attendance";

export function chaptersForPractice(data: Data, batchId: string, subjectId: string) {
  const batch = list(data, "batches").find(item => item.id === batchId);
  if (!batch || !subjectId) return [];
  const curricula = new Set(list(data, "syllabi").filter(item =>
    item.class_id === batch.class_id && item.academic_year_id === batch.academic_year_id
    && matchesSyllabusSubject(data, subjectId, item.subject_id)
  ).map(item => item.id));
  return list(data, "chapters").filter(chapter => curricula.has(String(chapter.syllabus_id)))
    .sort((a, b) => Number(a.position ?? 1) - Number(b.position ?? 1) || String(a.name).localeCompare(String(b.name)));
}

export function indexPracticeSessionChapters(data: Data) {
  const topicChapters = new Map(list(data, "topics").map(topic => [topic.id, String(topic.chapter_id ?? "")]));
  const subtopicTopics = new Map(list(data, "subtopics").map(subtopic => [subtopic.id, String(subtopic.topic_id ?? "")]));
  const chapters = new Map<string, Set<string>>();
  function attach(sessionId: unknown, topicId: unknown) {
    const chapterId = topicChapters.get(String(topicId));
    if (!chapterId) return;
    const id = String(sessionId);
    const group = chapters.get(id) ?? new Set<string>();
    group.add(chapterId);
    chapters.set(id, group);
  }
  for (const row of list(data, "session_topics")) attach(row.session_id, row.topic_id);
  for (const row of list(data, "session_subtopics")) attach(row.session_id, subtopicTopics.get(String(row.subtopic_id)));
  return chapters;
}

export function recordedChapterPractice(session: Item | undefined, chapters?: Set<string>): {
  entries: ChapterPractice[];
  unlinked: PracticeActivity[];
} {
  if (Array.isArray(session?.practice_entries)) {
    const entries = session.practice_entries.flatMap((entry: Partial<ChapterPractice> | null) => {
      if (typeof entry?.chapter_id !== "string" || !Array.isArray(entry.activities)) return [];
      const activities = MIDDLE_PRACTICE_ACTIVITIES.filter(activity => entry.activities?.includes(activity));
      return activities.length ? [{ chapter_id: entry.chapter_id, activities }] : [];
    });
    return { entries, unlinked: [] };
  }
  const { activities } = extractPracticeActivitiesFromNotes(session?.notes);
  if (!activities.length) return { entries: [], unlinked: [] };
  if (chapters?.size === 1) {
    return { entries: [{ chapter_id: [...chapters][0], activities }], unlinked: [] };
  }
  return { entries: [], unlinked: activities };
}

function collectChapterPracticeState(
  data: Data,
  filters: Pick<Filters, "staffId" | "classId" | "batchId" | "subjectId">,
  through: string
) {
  const staff = new Set(list(data, "staff").filter(item => item.active !== false).map(item => item.id));
  const batches = new Map(list(data, "batches").map(batch => [batch.id, batch]));
  const chaptersByScope = new Map<string, Item[]>();
  const assignments = list(data, "staff_assignments").flatMap(assignment => {
    const staffId = String(assignment.staff_id);
    const batchId = String(assignment.batch_id);
    const subjectId = String(assignment.subject_id);
    const batch = batches.get(batchId);
    if (!batch || assignment.active === false || !staff.has(staffId)
      || (filters.staffId && filters.staffId !== staffId)
      || (filters.batchId && filters.batchId !== batchId)
      || (filters.classId && filters.classId !== batch.class_id)
      || (filters.subjectId && filters.subjectId !== subjectId)) return [];
    const key = batchId + "/" + subjectId;
    const chapters = chaptersByScope.get(key) ?? chaptersForPractice(data, batchId, subjectId);
    chaptersByScope.set(key, chapters);
    const className = rowName(data, "classes", batch.class_id);
    return [{
      id: assignment.id, staffId, batchId, subjectId, classId: String(batch.class_id), chapters, className,
      staffName: rowName(data, "staff", staffId), batchName: String(batch.name),
      subjectName: rowName(data, "subjects", subjectId),
      required: practiceActivitiesForClass(className).activities,
    }];
  });
  const scopedAssignments = new Map(assignments.map(assignment => [assignment.id, new Set(assignment.chapters.map(chapter => chapter.id))]));
  const legacyChapters = indexPracticeSessionChapters(data);
  const recorded = new Map<string, Set<PracticeActivity>>();
  let unlinkedSessions = 0;
  for (const session of list(data, "class_sessions")) {
    const assignmentId = String(session.staff_assignment_id);
    const chapters = scopedAssignments.get(assignmentId);
    if (!chapters || session.status !== "completed" || !session.date || String(session.date).slice(0, 10) > through) continue;
    const { entries, unlinked } = recordedChapterPractice(session, legacyChapters.get(session.id));
    if (unlinked.length || (!Array.isArray(session.practice_entries) && entries.some(entry => !chapters.has(entry.chapter_id)))) {
      unlinkedSessions++;
    }
    for (const entry of entries) {
      if (!chapters.has(entry.chapter_id)) continue;
      const key = assignmentId + "/" + entry.chapter_id;
      const activities = recorded.get(key) ?? new Set<PracticeActivity>();
      for (const activity of entry.activities) activities.add(activity);
      recorded.set(key, activities);
    }
  }
  return { assignments, recorded, unlinkedSessions };
}

export function practiceCoverage(data: Data, filters: Pick<Filters, "staffId" | "classId" | "batchId" | "subjectId">, through: string) {
  const { assignments, recorded, unlinkedSessions } = collectChapterPracticeState(data, filters, through);

  const gaps = assignments.flatMap(({ chapters, required, ...assignment }) => chapters.flatMap(chapter => {
    const key = assignment.id + "/" + chapter.id;
    const activities = recorded.get(key);
    const missing = required.filter(activity => !activities?.has(activity));
    return missing.length ? [{ ...assignment, key, chapterName: String(chapter.name), missing }] : [];
  })).sort((a, b) => a.staffName.localeCompare(b.staffName) || a.className.localeCompare(b.className, undefined, { numeric: true })
    || a.batchName.localeCompare(b.batchName) || a.subjectName.localeCompare(b.subjectName));

  return { gaps, unlinkedSessions, chapterCount: assignments.reduce((count, row) => count + row.chapters.length, 0) };
}

export type ModeTrackerRow = {
  key: string;
  assignmentId: string;
  staffId: string;
  staffName: string;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  required: readonly PracticeActivity[];
  conducted: PracticeActivity[];
  missing: PracticeActivity[];
  allConducted: boolean;
};

export function practiceModeTracker(
  data: Data,
  filters: Pick<Filters, "staffId" | "classId" | "batchId" | "subjectId"> & { search?: string },
  through: string
): { rows: ModeTrackerRow[]; unlinkedSessions: number } {
  const { assignments, recorded, unlinkedSessions } = collectChapterPracticeState(data, filters, through);
  const q = (filters.search ?? "").trim().toLowerCase();

  const rows: ModeTrackerRow[] = assignments.flatMap(({ chapters, required, ...assignment }) =>
    chapters.flatMap(chapter => {
      const key = assignment.id + "/" + chapter.id;
      const activities = recorded.get(key);
      const conducted = required.filter(activity => activities?.has(activity));
      const missing = required.filter(activity => !activities?.has(activity));
      const chapterName = String(chapter.name ?? "");
      if (q) {
        const hay = [
          assignment.className,
          assignment.batchName,
          assignment.subjectName,
          assignment.staffName,
          chapterName,
          ...conducted,
          ...missing,
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return [];
      }
      return [{
        key,
        assignmentId: String(assignment.id),
        staffId: assignment.staffId,
        staffName: assignment.staffName,
        classId: assignment.classId,
        className: assignment.className,
        batchId: assignment.batchId,
        batchName: assignment.batchName,
        subjectId: assignment.subjectId,
        subjectName: assignment.subjectName,
        chapterId: String(chapter.id),
        chapterName,
        required,
        conducted,
        missing,
        allConducted: required.length > 0 && missing.length === 0,
      }];
    })
  ).sort((a, b) =>
    a.className.localeCompare(b.className, undefined, { numeric: true }) ||
    a.batchName.localeCompare(b.batchName) ||
    a.subjectName.localeCompare(b.subjectName) ||
    a.chapterName.localeCompare(b.chapterName, undefined, { numeric: true })
  );

  return { rows, unlinkedSessions };
}
