import { expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { staffDemo } from "../../lib/demo";
import { buildSyllabusTrackerData } from "../../lib/syllabus-tracker";
import { buildPlanComparisons, getSyllabusPlanScopes, migrateDemoSyllabusPlans } from "../../lib/syllabus-tracker-plans";

it("shows only targets for the teacher's active batch and subject pairs", () => {
  const mine = { id: "mine", batch_id: "a", subject_id: "math", staff_id: "teacher", active: true };
  const other = { ...mine, id: "other", staff_id: "someone-else", subject_id: "english" };
  const past = { ...mine, id: "past", batch_id: "b", active: false };
  const assignments = [mine, other, past];
  const data = staffDemo({
    staff: [{ id: "teacher" }],
    staff_assignments: assignments,
    syllabus_tracker_plans: assignments.map(({id, batch_id, subject_id}) => ({id, batch_id, subject_id})),
    syllabus_targets: assignments.map(({id}) => ({id, staff_assignment_id: id})),
  });
  expect(data.syllabus_tracker_plans.map(p => p.id)).toEqual(["mine"]);
  expect(data.syllabus_targets.map(p => p.id)).toEqual(["mine"]);
});

it("compares subject plans with all teachers' coverage in the same batch through each period", () => {
  const assignment = { id: "assignment", batch_id: "batch", staff_id: "teacher", subject_id: "subject" };
  const items = [{ kind: "topic", id: "planned" }, { kind: "topic", id: "later" }];
  const data: Data = {
    classes: [{ id: "class", name: "Class 8" }],
    batches: [
      { id: "batch", class_id: "class", academic_year_id: "year" },
      { id: "other-batch", class_id: "class", academic_year_id: "year" },
    ],
    staff: [{ id: "teacher" }, { id: "other" }],
    staff_assignments: [
      assignment, { ...assignment, id: "other-assignment", staff_id: "other" },
      { ...assignment, id: "other-batch-assignment", batch_id: "other-batch" },
    ],
    syllabi: [{ id: "curriculum", class_id: "class", subject_id: "subject", academic_year_id: "year" }],
    chapters: [{ id: "chapter", syllabus_id: "curriculum", name: "Chapter" }],
    topics: [
      { id: "planned", chapter_id: "chapter", name: "Planned" },
      { id: "later", chapter_id: "chapter", name: "Later" },
    ],
    subtopics: [{ id: "first", topic_id: "planned" }, { id: "second", topic_id: "planned" }],
    class_sessions: [
      { id: "early", staff_assignment_id: assignment.id, date: "2026-06-03", status: "completed" },
      { id: "late", staff_assignment_id: assignment.id, date: "2026-06-10", status: "completed" },
      { id: "other-session", staff_assignment_id: "other-assignment", date: "2026-06-04", status: "completed" },
      { id: "other-batch-session", staff_assignment_id: "other-batch-assignment", date: "2026-06-05", status: "completed" },
    ],
    session_topics: [
      { id: "later-done", session_id: "late", topic_id: "later" },
      { id: "other-batch-done", session_id: "other-batch-session", topic_id: "later" },
    ],
    session_subtopics: [
      { id: "first-done", session_id: "early", subtopic_id: "first", status: "completed" },
      { id: "second-done", session_id: "late", subtopic_id: "second", status: "completed" },
      { id: "other-done", session_id: "other-session", subtopic_id: "second", status: "completed" },
    ],
    topic_progress: [
      { id: "projected", staff_assignment_id: assignment.id, topic_id: "planned", subtopic_id: "second",
        status: "completed", completed_on: "2026-06-10" },
    ],
    syllabus_tracker_plans: [
      { id: "weekly", batch_id: "batch", subject_id: "subject", period: "week", period_start: "2026-06-01", items },
      { id: "monthly", batch_id: "batch", subject_id: "subject", period: "month", period_start: "2026-06-01", items },
    ],
  };

  const week = buildSyllabusTrackerData(data, { period: "week", anchorDate: "2026-06-04" });
  const scopes = getSyllabusPlanScopes(data, { classId: "class", subjectId: "subject" });
  expect(scopes).toHaveLength(2);
  const weekComparison = buildPlanComparisons(data, scopes, "week", week.range);
  expect(weekComparison).toHaveLength(1);
  expect(weekComparison[0]).toMatchObject({
    plan: { id: "weekly" },
    items: [{ label: "Chapter · Planned", status: "completed" }, { status: "not_started" }],
    completed: 1,
  });

  const month = buildSyllabusTrackerData(data, { period: "month", anchorDate: "2026-06-04" });
  expect(buildPlanComparisons(data, scopes, "month", month.range)[0]).toMatchObject({
    plan: { id: "monthly" },
    items: [{ status: "completed" }, { status: "completed" }],
    completed: 2,
  });
});

it("combines legacy demo plans for the same subject, batch, and period", () => {
  const plan = { staff_assignment_id: "first", period: "week", period_start: "2026-06-01" };
  const topic = { kind: "topic", id: "whole" };
  const subtopic = { kind: "subtopic", id: "part" };
  const separate = { kind: "topic", id: "separate" };
  const data: Data = {
    staff_assignments: [
      { id: "first", batch_id: "batch", subject_id: "subject" },
      { id: "second", batch_id: "batch", subject_id: "subject" },
    ],
    subtopics: [{ id: "part", topic_id: "whole" }],
    syllabus_tracker_plans: [
      { ...plan, id: "one", items: [topic] },
      { ...plan, id: "two", staff_assignment_id: "second", items: [subtopic, separate] },
      { ...plan, id: "three", period: "month", items: [subtopic] },
    ],
  };
  const result = migrateDemoSyllabusPlans(data);
  expect(result.syllabus_tracker_plans).toEqual([
    { id: "one", batch_id: "batch", subject_id: "subject", period: "week", period_start: "2026-06-01", items: [topic, separate] },
    { id: "three", batch_id: "batch", subject_id: "subject", period: "month", period_start: "2026-06-01", items: [subtopic] },
  ]);
});
