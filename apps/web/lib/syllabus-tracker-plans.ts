import { list, type Data, type Item } from "./catalog";
import { deriveTopicStatus, resolveBatchSubjectPriorProgress, type ProgressState } from "./syllabus-attendance";
import type { SyllabusTrackerFilters, TrackerPeriod } from "./syllabus-tracker";

export type PlanPeriod = Exclude<TrackerPeriod, "day">;
export type PlanItem = { kind: "topic" | "subtopic"; id: string };
export type PlanScope = { batchId: string; subjectId: string };

export const planItemKey = (item: PlanItem) => item.kind + ":" + item.id;
export const planScopeKey = (batchId: unknown, subjectId: unknown) => `${batchId}:${subjectId}`;

export function assignedSyllabusPlans(data: Data, assignments: Item[]) {
  const scopes = new Set(assignments.filter(a => a.active !== false)
    .map(a => planScopeKey(a.batch_id, a.subject_id)));
  return list(data, "syllabus_tracker_plans").filter(plan =>
    scopes.has(planScopeKey(plan.batch_id, plan.subject_id)));
}

export function planItems(plan?: Item): PlanItem[] {
  if (!Array.isArray(plan?.items)) return [];
  return plan.items.filter((item): item is PlanItem =>
    Boolean(item && (item.kind === "topic" || item.kind === "subtopic") && typeof item.id === "string")
  );
}

export function getSyllabusPlanScopes(data: Data, filters: Pick<SyllabusTrackerFilters, "classId" | "batchId" | "subjectId">) {
  const curricula = Map.groupBy(list(data, "syllabi"), row => `${row.class_id}:${row.academic_year_id}`);
  const saved = Map.groupBy(list(data, "syllabus_tracker_plans"), row => row.batch_id);
  return list(data, "batches").flatMap(batch => {
    if ((filters.classId && batch.class_id !== filters.classId) || (filters.batchId && batch.id !== filters.batchId)) return [];
    const subjects = new Set([
      ...(curricula.get(`${batch.class_id}:${batch.academic_year_id}`) ?? []),
      ...(saved.get(batch.id) ?? []),
    ].map(row => String(row.subject_id)));
    return [...subjects].filter(subjectId => !filters.subjectId || subjectId === filters.subjectId)
      .map(subjectId => ({ batchId: batch.id, subjectId }));
  });
}

export function curriculumForPlan(data: Data, scope: PlanScope) {
  const batch = list(data, "batches").find(row => row.id === scope.batchId);
  const curriculum = batch && list(data, "syllabi").find(row =>
    row.class_id === batch.class_id && row.subject_id === scope.subjectId && row.academic_year_id === batch.academic_year_id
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
  scopes: PlanScope[],
  period: PlanPeriod,
  range: { from: string; to: string }
) {
  const plans = new Map(list(data, "syllabus_tracker_plans")
    .filter(plan => plan.period === period && plan.period_start === range.from)
    .map(plan => [planScopeKey(plan.batch_id, plan.subject_id), plan]));
  return scopes.flatMap(scope => {
    const plan = plans.get(planScopeKey(scope.batchId, scope.subjectId));
    if (!plan) return [];
    const actual = resolveBatchSubjectPriorProgress(data, scope.batchId, scope.subjectId, null, range.to);
    const options = new Map<string, { label: string; status: ProgressState }>();
    for (const { chapter, topics } of curriculumForPlan(data, scope)) {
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
    return [{ plan, scope, items, completed: items.filter(item => item.status === "completed").length }];
  });
}

/** Upgrade plans saved by the previous teacher-based demo editor. */
export function migrateDemoSyllabusPlans(data: Data): Data {
  const stored = list(data, "syllabus_tracker_plans");
  if (!stored.some(plan => plan.staff_assignment_id)) return data;
  const assignments = new Map(list(data, "staff_assignments").map(assignment => [assignment.id, assignment]));
  const subtopics = new Map(list(data, "subtopics").map(subtopic => [subtopic.id, subtopic]));
  const normalized = stored.map(({ staff_assignment_id, ...plan }) => {
    if (!staff_assignment_id) return plan;
    const assignment = assignments.get(String(staff_assignment_id));
    return assignment
      ? { ...plan, batch_id: assignment.batch_id, subject_id: assignment.subject_id }
      : { ...plan, staff_assignment_id };
  });
  const groups = Map.groupBy(normalized, (plan: Item) => plan.batch_id && plan.subject_id
    ? `${planScopeKey(plan.batch_id, plan.subject_id)}:${plan.period}:${plan.period_start}` : plan.id);
  const plans = [...groups.values()].map(group => {
    if (group.length === 1) return group[0];
    const items = new Map(group.flatMap(plan => planItems(plan)).map(item => [planItemKey(item), item]));
    return { ...group[0], items: [...items.values()].filter(item =>
      item.kind === "topic" || !items.has(`topic:${subtopics.get(item.id)?.topic_id}`)
    ) };
  });
  return { ...data, syllabus_tracker_plans: plans };
}
