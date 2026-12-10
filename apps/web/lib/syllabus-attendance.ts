import { list, type Data, type Item } from "./catalog";

export type ProgressState = "not_started" | "in_progress" | "completed";

export type PriorProgressSnapshot = {
  completedSubtopicIds: Set<string>;
  inProgressSubtopicIds: Set<string>;
  completedTopicIds: Set<string>;
  inProgressTopicIds: Set<string>;
};

export function matchesSyllabusSubject(data: Data, selectedSubjectId: string, recordSubjectId: unknown): boolean {
  const recorded = String(recordSubjectId ?? "");
  if (!selectedSubjectId || !recorded) return false;
  if (selectedSubjectId === recorded) return true;
  if (!selectedSubjectId.startsWith("name:") && !recorded.startsWith("name:")) return false;

  const key = (id: string) => String(id.startsWith("name:")
    ? id.slice(5)
    : list(data, "subjects").find(subject => subject.id === id)?.name ?? ""
  ).trim().toLowerCase();
  const selectedName = key(selectedSubjectId);
  return Boolean(selectedName && selectedName === key(recorded));
}

/** Find the saved attendance for this teacher, batch, subject, and date. */
export function findAttendanceSession(
  data: Data,
  { batchId, subjectId, day, staffId, preferredSessionId }: {
    batchId: string;
    subjectId: string;
    day: string;
    staffId?: string;
    preferredSessionId?: string;
  }
): Item | undefined {
  if (!batchId || !subjectId || !day) return undefined;
  const assignments = new Map(list(data, "staff_assignments").map(row => [row.id, row]));
  const sessions = list(data, "class_sessions").filter(session => {
    if (session.date !== day) return false;
    const assignment = assignments.get(String(session.staff_assignment_id ?? ""));
    return (assignment?.batch_id ?? session.batch_id) === batchId
      && (!staffId || (assignment?.staff_id ?? session.staff_id) === staffId)
      && matchesSyllabusSubject(data, subjectId, assignment?.subject_id ?? session.subject_id);
  });
  return sessions.find(session => session.id === preferredSessionId) ?? sessions[0];
}

/**
 * Derive subtopic, topic, and chapter statuses from explicit subtopic states,
 * enforcing:
 * - A topic with subtopics is "completed" ONLY when ALL of its subtopics are "completed".
 * - Otherwise, if any subtopic is "completed" or "in_progress", the topic is "in_progress".
 * - A chapter is "completed" ONLY when ALL of its topics are "completed".
 */
export function deriveTopicStatus(
  topicId: string,
  subtopicsOfTopic: Item[],
  completedSubtopicIds: Set<string>,
  inProgressSubtopicIds: Set<string>,
  completedTopicIdsWithoutSubtopics: Set<string>,
  inProgressTopicIdsWithoutSubtopics?: Set<string>
): ProgressState {
  if (subtopicsOfTopic.length === 0) {
    if (completedTopicIdsWithoutSubtopics.has(topicId)) return "completed";
    if (inProgressTopicIdsWithoutSubtopics?.has(topicId)) return "in_progress";
    return "not_started";
  }

  let completedCount = 0;
  let startedCount = 0;
  for (const st of subtopicsOfTopic) {
    const id = String(st.id);
    if (completedSubtopicIds.has(id)) {
      completedCount++;
      startedCount++;
    } else if (inProgressSubtopicIds.has(id)) {
      startedCount++;
    }
  }

  if (completedCount === subtopicsOfTopic.length) return "completed";
  if (startedCount > 0) return "in_progress";
  return "not_started";
}

export function deriveChapterStatus(
  chapterTopics: Item[],
  topicSubtopicsMap: Record<string, Item[]>,
  completedSubtopicIds: Set<string>,
  inProgressSubtopicIds: Set<string>,
  completedTopicIdsWithoutSubtopics: Set<string>,
  inProgressTopicIdsWithoutSubtopics?: Set<string>
): { status: ProgressState; completedTopics: number; totalTopics: number } {
  const totalTopics = chapterTopics.length;
  if (totalTopics === 0) return { status: "not_started", completedTopics: 0, totalTopics: 0 };

  let completedTopics = 0;
  let startedTopics = 0;
  for (const topic of chapterTopics) {
    const tid = String(topic.id);
    const status = deriveTopicStatus(
      tid,
      topicSubtopicsMap[tid] ?? [],
      completedSubtopicIds,
      inProgressSubtopicIds,
      completedTopicIdsWithoutSubtopics,
      inProgressTopicIdsWithoutSubtopics
    );
    if (status === "completed") {
      completedTopics++;
      startedTopics++;
    } else if (status === "in_progress") {
      startedTopics++;
    }
  }

  const status: ProgressState =
    completedTopics === totalTopics ? "completed" : startedTopics > 0 ? "in_progress" : "not_started";
  return { status, completedTopics, totalTopics };
}

/**
 * Resolve progress for one batch and subject through the selected attendance day.
 * The record being edited does not lock its own items.
 */
export function resolveBatchSubjectPriorProgress(
  data: Data,
  batchId: string,
  subjectId: string,
  excludeSessionId?: string | null,
  throughDay?: string,
  staffId?: string
): PriorProgressSnapshot {
  const completedSubtopicIds = new Set<string>();
  const inProgressSubtopicIds = new Set<string>();
  const completedTopicIds = new Set<string>();
  const inProgressTopicIds = new Set<string>();

  if (!batchId || !subjectId) {
    return { completedSubtopicIds, inProgressSubtopicIds, completedTopicIds, inProgressTopicIds };
  }

  const assignments = new Map(list(data, "staff_assignments").map(row => [row.id, row]));
  const matchingAsgnIds = new Set(
    [...assignments.values()]
      .filter(a => a.batch_id === batchId && (!staffId || a.staff_id === staffId)
        && matchesSyllabusSubject(data, subjectId, a.subject_id))
      .map(a => a.id)
  );

  const sessions = new Map(list(data, "class_sessions").filter(session => {
    if (session.status !== "completed" || session.revision === true) return false;
    const assignmentId = String(session.staff_assignment_id ?? "");
    if (assignments.has(assignmentId)) return matchingAsgnIds.has(assignmentId);
    return session.batch_id === batchId && (!staffId || session.staff_id === staffId)
      && matchesSyllabusSubject(data, subjectId, session.subject_id);
  }).map(session => [session.id, session]));
  const excludedProjectionKeys = new Set<string>();
  const projectionKey = (assignmentId: unknown, field: string, itemId: unknown) => `${assignmentId}:${field}:${itemId}`;
  const includeSessionItem = (row: Item, field: "topic_id" | "subtopic_id") => {
    const session = sessions.get(String(row.session_id));
    if (!session || row.revision === true) return false;
    if (session.id === excludeSessionId || (throughDay && session.date && String(session.date) > throughDay)) {
      excludedProjectionKeys.add(projectionKey(session.staff_assignment_id, field, row[field]));
      return false;
    }
    return true;
  };

  for (const st of list(data, "session_subtopics")) {
    if (!includeSessionItem(st, "subtopic_id")) continue;
    const subId = String(st.subtopic_id);
    if (st.status === "in_progress") {
      inProgressSubtopicIds.add(subId);
    } else {
      completedSubtopicIds.add(subId);
    }
  }
  for (const id of completedSubtopicIds) {
    inProgressSubtopicIds.delete(id);
  }

  const subtopicsByTopic = Map.groupBy(list(data, "subtopics"), row => String(row.topic_id));
  for (const tp of list(data, "session_topics")) {
    if (!includeSessionItem(tp, "topic_id")) continue;
    const topicId = String(tp.topic_id);
    const children = subtopicsByTopic.get(topicId) ?? [];
    if (children.length === 0) {
      if (tp.status === "in_progress") {
        inProgressTopicIds.add(topicId);
      } else {
        completedTopicIds.add(topicId);
      }
    }
  }

  // Preserve older progress when its session rows are absent from the attendance dataset.
  for (const prog of list(data, "topic_progress")) {
    if (!matchingAsgnIds.has(String(prog.staff_assignment_id))) continue;
    const field = prog.subtopic_id ? "subtopic_id" : "topic_id";
    const itemId = String(prog[field]);
    if (excludedProjectionKeys.has(projectionKey(prog.staff_assignment_id, field, itemId))) continue;
    const recordedOn = prog.status === "completed" ? prog.completed_on ?? prog.actual_starts_on : prog.actual_starts_on;
    if (throughDay && recordedOn && String(recordedOn) > throughDay) continue;
    if (field === "topic_id" && subtopicsByTopic.has(itemId)) continue;

    const completed = field === "subtopic_id" ? completedSubtopicIds : completedTopicIds;
    const inProgress = field === "subtopic_id" ? inProgressSubtopicIds : inProgressTopicIds;
    if (prog.status === "completed") {
      completed.add(itemId);
      inProgress.delete(itemId);
    } else if (prog.status === "in_progress" && !completed.has(itemId)) {
      inProgress.add(itemId);
    }
  }

  // Re-check any topic that has subtopics: completed ONLY if all its subtopics are completed
  for (const [topicId, children] of subtopicsByTopic.entries()) {
    if (children.length === 0) continue;
    const state = deriveTopicStatus(
      topicId,
      children,
      completedSubtopicIds,
      inProgressSubtopicIds,
      completedTopicIds,
      inProgressTopicIds
    );
    if (state === "completed") {
      completedTopicIds.add(topicId);
      inProgressTopicIds.delete(topicId);
    } else if (state === "in_progress") {
      inProgressTopicIds.add(topicId);
      completedTopicIds.delete(topicId);
    }
  }

  for (const id of completedTopicIds) {
    inProgressTopicIds.delete(id);
  }

  return {
    completedSubtopicIds,
    inProgressSubtopicIds,
    completedTopicIds,
    inProgressTopicIds,
  };
}
