import { list, type Data, type Item } from "./catalog";
import { deriveTopicStatus, resolveBatchSubjectPriorProgress, type ProgressState } from "./syllabus-attendance";
import type { TrackerAssignmentSummary, TrackerPeriod } from "./syllabus-tracker";

export type PlanPeriod = Exclude<TrackerPeriod, "day">;
export type PlanItem = { kind: "topic" | "subtopic"; id: string };

export const planItemKey = (item: PlanItem) => item.kind + ":" + item.id;

export function planItems(plan?: Item): PlanItem[] {
  if (!Array.isArray(plan?.items)) return [];
  return plan.items.filter((item): item is PlanItem =>
    Boolean(item && (item.kind === "topic" || item.kind === "subtopic") && typeof item.id === "string")
  );
}

export function curriculumForPlan(data: Data, assignment: TrackerAssignmentSummary) {
  const batch = list(data, "batches").find(row => row.id === assignment.batchId);
  const curriculum = batch && list(data, "syllabi").find(row =>
    row.class_id === batch.class_id && row.subject_id === assignment.subjectId && row.academic_year_id === batch.academic_year_id
  );
  if (!curriculum) return [];
  const topicsByChapter = Map.groupBy(list(data, "topics"), topic => topic.chapter_id);
  const subtopicsByTopic = Map.groupBy(list(data, "subtopics"), subtopic => subtopic.topic_id);
  const byName = (a: Item, b: Item) => String(a.name).localeCompare(String(b.name));
  return list(data, "chapters")
    .filter(chapter => chapter.syllabus_id === curriculum.id && topicsByChapter.has(chapter.id))
    .sort((a, b) => Number(a.position ?? 1) - Number(b.position ?? 1) || byName(a, b))
    .map(chapter => ({
      chapter,
      topics: (topicsByChapter.get(chapter.id) ?? []).sort(byName).map(topic => ({
        topic, subtopics: (subtopicsByTopic.get(topic.id) ?? []).sort(byName),
      })),
    }));
}

export function buildPlanComparisons(
  data: Data,
  assignments: TrackerAssignmentSummary[],
  period: PlanPeriod,
  range: { from: string; to: string }
) {
  const plans = new Map(list(data, "syllabus_tracker_plans")
    .filter(plan => plan.period === period && plan.period_start === range.from)
    .map(plan => [plan.staff_assignment_id, plan]));
  return assignments.flatMap(assignment => {
    const plan = plans.get(assignment.assignmentId);
    if (!plan) return [];
    const actual = resolveBatchSubjectPriorProgress(data, assignment.batchId, assignment.subjectId, null, range.to, assignment.staffId);
    const options = new Map<string, { label: string; status: ProgressState }>();
    for (const { chapter, topics } of curriculumForPlan(data, assignment)) {
      for (const { topic, subtopics } of topics) {
        const label = `${chapter.name} · ${topic.name}`;
        options.set(planItemKey({ kind: "topic", id: topic.id }), {
          label,
          status: deriveTopicStatus(topic.id, subtopics, actual.completedSubtopicIds, actual.inProgressSubtopicIds,
            actual.completedTopicIds, actual.inProgressTopicIds),
        });
        for (const subtopic of subtopics) {
          const status = actual.completedSubtopicIds.has(subtopic.id) ? "completed"
            : actual.inProgressSubtopicIds.has(subtopic.id) ? "in_progress" : "not_started";
          options.set(planItemKey({ kind: "subtopic", id: subtopic.id }), {
            label: `${label} → ${subtopic.name}`, status,
          });
        }
      }
    }
    const items = planItems(plan).map(item => ({
      key: planItemKey(item),
      ...(options.get(planItemKey(item)) ?? { label: "Curriculum item unavailable", status: "unavailable" as const }),
    }));
    return [{ plan, assignment, items, completed: items.filter(item => item.status === "completed").length }];
  });
}
