import { list, type Data, type Item } from "./catalog";

export type ProgressState = "not_started" | "in_progress" | "completed";

export type PriorProgressSnapshot = {
  completedSubtopicIds: Set<string>;
  inProgressSubtopicIds: Set<string>;
  completedTopicIds: Set<string>;
  inProgressTopicIds: Set<string>;
};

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
 * Resolve completed and in-progress topics/subtopics from prior (non-current) sessions
 * and `topic_progress` for a given batch + subject scope.
 * When `excludeSessionId` is provided (Edit mode), items recorded in that session are
 * excluded from the "prior completed" lock so the teacher can freely edit them.
 */
export function resolveBatchSubjectPriorProgress(
  data: Data,
  batchId: string,
  subjectId: string,
  excludeSessionId?: string | null
): PriorProgressSnapshot {
  const completedSubtopicIds = new Set<string>();
  const inProgressSubtopicIds = new Set<string>();
  const completedTopicIds = new Set<string>();
  const inProgressTopicIds = new Set<string>();

  if (!batchId) {
    return { completedSubtopicIds, inProgressSubtopicIds, completedTopicIds, inProgressTopicIds };
  }

  const normalizedSubId = subjectId && !subjectId.startsWith("name:") ? subjectId : "";
  const subjectName = subjectId.startsWith("name:")
    ? subjectId.replace(/^name:/, "").trim().toLowerCase()
    : String(list(data, "subjects").find(s => s.id === subjectId)?.name ?? "").trim().toLowerCase();

  const matchingAsgnIds = new Set(
    list(data, "staff_assignments")
      .filter(a => {
        if (a.batch_id !== batchId) return false;
        if (!subjectId) return true;
        if (normalizedSubId && a.subject_id === normalizedSubId) return true;
        const aSubName = String(list(data, "subjects").find(s => s.id === a.subject_id)?.name ?? "").trim().toLowerCase();
        return Boolean(subjectName && aSubName === subjectName);
      })
      .map(a => String(a.id))
  );

  // Include direct session_topics / session_subtopics from other completed sessions in this batch+subject
  const otherSessions = list(data, "class_sessions").filter(s => {
    if (s.status !== "completed") return false;
    if (excludeSessionId && s.id === excludeSessionId) return false;
    if (s.staff_assignment_id && matchingAsgnIds.has(String(s.staff_assignment_id))) return true;
    return s.batch_id === batchId && (!normalizedSubId || s.subject_id === normalizedSubId);
  });
  const otherSessionIds = new Set(otherSessions.map(s => String(s.id)));

  for (const st of list(data, "session_subtopics")) {
    if (!otherSessionIds.has(String(st.session_id)) || st.revision === true) continue;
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
    if (!otherSessionIds.has(String(tp.session_id)) || tp.revision === true) continue;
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

  // Also consult topic_progress when creating a brand-new session (or for legacy rows without session_subtopics)
  if (!excludeSessionId) {
    for (const prog of list(data, "topic_progress")) {
      if (!matchingAsgnIds.has(String(prog.staff_assignment_id))) continue;
      if (prog.subtopic_id) {
        const sid = String(prog.subtopic_id);
        if (prog.status === "completed") {
          completedSubtopicIds.add(sid);
          inProgressSubtopicIds.delete(sid);
        } else if (prog.status === "in_progress" && !completedSubtopicIds.has(sid)) {
          inProgressSubtopicIds.add(sid);
        }
      } else {
        const tid = String(prog.topic_id);
        const children = subtopicsByTopic.get(tid) ?? [];
        if (children.length === 0) {
          if (prog.status === "completed") {
            completedTopicIds.add(tid);
            inProgressTopicIds.delete(tid);
          } else if (prog.status === "in_progress" && !completedTopicIds.has(tid)) {
            inProgressTopicIds.add(tid);
          }
        }
      }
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
