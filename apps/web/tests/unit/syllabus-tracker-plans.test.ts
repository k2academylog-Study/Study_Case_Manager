import { expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { buildSyllabusTrackerData } from "../../lib/syllabus-tracker";
import { buildPlanComparisons } from "../../lib/syllabus-tracker-plans";

it("compares weekly and monthly targets with the matching teacher's coverage through each period", () => {
  const assignment = { id: "assignment", batch_id: "batch", staff_id: "teacher", subject_id: "subject" };
  const items = [{ kind: "topic", id: "planned" }, { kind: "topic", id: "unstarted" }];
  const data: Data = {
    classes: [{ id: "class", name: "Class 8" }],
    batches: [{ id: "batch", class_id: "class", academic_year_id: "year" }],
    staff: [{ id: "teacher" }, { id: "other" }],
    staff_assignments: [assignment, { ...assignment, id: "other-assignment", staff_id: "other" }],
    syllabi: [{ id: "curriculum", class_id: "class", subject_id: "subject", academic_year_id: "year" }],
    chapters: [{ id: "chapter", syllabus_id: "curriculum", name: "Chapter" }],
    topics: [
      { id: "planned", chapter_id: "chapter", name: "Planned" },
      { id: "unstarted", chapter_id: "chapter", name: "Unstarted" },
    ],
    subtopics: [{ id: "first", topic_id: "planned" }, { id: "second", topic_id: "planned" }],
    class_sessions: [
      { id: "early", staff_assignment_id: assignment.id, date: "2026-06-03", status: "completed" },
      { id: "late", staff_assignment_id: assignment.id, date: "2026-06-10", status: "completed" },
      { id: "other-session", staff_assignment_id: "other-assignment", date: "2026-06-04", status: "completed" },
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
      { id: "weekly", staff_assignment_id: assignment.id, period: "week", period_start: "2026-06-01", items },
      { id: "monthly", staff_assignment_id: assignment.id, period: "month", period_start: "2026-06-01", items },
    ],
  };

  const week = buildSyllabusTrackerData(data, { period: "week", anchorDate: "2026-06-04" });
  const weekComparison = buildPlanComparisons(data, week.summaries, "week", week.range);
  expect(weekComparison).toHaveLength(1);
  expect(weekComparison[0]).toMatchObject({
    plan: { id: "weekly" },
    items: [{ label: "Chapter · Planned", status: "in_progress" }, { status: "not_started" }],
    completed: 0,
  });

  const month = buildSyllabusTrackerData(data, { period: "month", anchorDate: "2026-06-04" });
  expect(buildPlanComparisons(data, month.summaries, "month", month.range)[0]).toMatchObject({
    plan: { id: "monthly" },
    items: [{ status: "completed" }, { status: "not_started" }],
    completed: 1,
  });
});
