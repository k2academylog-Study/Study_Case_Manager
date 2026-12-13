import { describe, expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { findAttendanceSession, resolveBatchSubjectPriorProgress } from "../../lib/syllabus-attendance";

const today = "2026-12-10";
const yesterday = "2026-12-09";

const data: Data = {
  subjects: [{ id: "physics", name: "Physics" }, { id: "chemistry", name: "Chemistry" }],
  staff_assignments: [
    { id: "physics-a", batch_id: "batch-a", subject_id: "physics", staff_id: "teacher-a" },
    { id: "chemistry-a", batch_id: "batch-a", subject_id: "chemistry", staff_id: "teacher-a" },
    { id: "physics-b", batch_id: "batch-b", subject_id: "physics", staff_id: "teacher-a" },
    { id: "another-teacher", batch_id: "batch-a", subject_id: "physics", staff_id: "teacher-b" },
  ],
  class_sessions: [
    { id: "chemistry-today", staff_assignment_id: "chemistry-a", date: today, status: "completed" },
    { id: "other-teacher-today", staff_assignment_id: "another-teacher", date: today, status: "completed" },
    { id: "physics-b-today", staff_assignment_id: "physics-b", date: today, status: "completed" },
    { id: "physics-yesterday", staff_assignment_id: "physics-a", date: yesterday, status: "completed" },
    { id: "physics-today", staff_assignment_id: "physics-a", date: today, status: "completed" },
    { id: "revision", staff_assignment_id: "physics-a", date: yesterday, status: "completed", revision: true },
    { id: "legacy-chemistry", batch_id: "batch-a", subject_id: "name:Chemistry", date: yesterday, status: "completed" },
  ],
  subtopics: [
    { id: "done", topic_id: "first" },
    { id: "started", topic_id: "first" },
    { id: "other-batch", topic_id: "first" },
    { id: "other-subject", topic_id: "first" },
  ],
  session_subtopics: [
    { id: "1", session_id: "physics-yesterday", subtopic_id: "done", status: "completed" },
    { id: "2", session_id: "physics-yesterday", subtopic_id: "started", status: "in_progress" },
    { id: "3", session_id: "physics-today", subtopic_id: "started", status: "completed" },
    { id: "4", session_id: "physics-b-today", subtopic_id: "other-batch", status: "in_progress" },
    { id: "5", session_id: "legacy-chemistry", subtopic_id: "other-subject", status: "in_progress" },
  ],
  session_topics: [{ id: "6", session_id: "revision", topic_id: "revision-only", status: "completed" }],
  topic_progress: [
    { id: "7", staff_assignment_id: "physics-a", topic_id: "first", subtopic_id: "started", status: "completed", completed_on: today },
    { id: "8", staff_assignment_id: "physics-a", topic_id: "older", status: "completed", completed_on: "2026-12-01" },
    { id: "9", staff_assignment_id: "physics-a", topic_id: "future", status: "in_progress", actual_starts_on: "2026-12-11" },
  ],
};

describe("attendance syllabus progress", () => {
  it("opens a saved record only for the selected teacher, batch, subject, and date", () => {
    const scope = { batchId: "batch-a", subjectId: "physics", staffId: "teacher-a", day: today };
    expect(findAttendanceSession(data, scope)).toBeUndefined();
    expect(findAttendanceSession(data, { ...scope, editSessionId: "physics-yesterday" })).toBeUndefined();
    expect(findAttendanceSession(data, { ...scope, editSessionId: "physics-b-today" })).toBeUndefined();
    expect(findAttendanceSession(data, { ...scope, editSessionId: "other-teacher-today" })).toBeUndefined();
    expect(findAttendanceSession(data, { ...scope, editSessionId: "chemistry-today" })).toBeUndefined();
    expect(findAttendanceSession(data, { ...scope, editSessionId: "physics-today" })?.id).toBe("physics-today");
    expect(findAttendanceSession(data, { ...scope, subjectId: "name:Physics", day: yesterday, editSessionId: "revision" })?.id).toBe("revision");
  });

  it("locks completed items and carries unfinished items only within the selected scope", () => {
    const beforeToday = resolveBatchSubjectPriorProgress(data, "batch-a", "name:Physics", null, yesterday);
    expect(beforeToday.completedSubtopicIds).toEqual(new Set(["done"]));
    expect(beforeToday.inProgressSubtopicIds).toEqual(new Set(["started"]));
    expect(beforeToday.completedTopicIds).toEqual(new Set(["older"]));
    expect(beforeToday.inProgressTopicIds.has("future")).toBe(false);

    const editingToday = resolveBatchSubjectPriorProgress(data, "batch-a", "physics", "physics-today", today);
    expect(editingToday.completedSubtopicIds).toEqual(new Set(["done"]));
    expect(editingToday.inProgressSubtopicIds).toEqual(new Set(["started"]));
    expect(editingToday.completedTopicIds.has("older")).toBe(true);

    const afterToday = resolveBatchSubjectPriorProgress(data, "batch-a", "physics", null, today);
    expect(afterToday.completedSubtopicIds).toEqual(new Set(["done", "started"]));
    expect(afterToday.inProgressSubtopicIds.size).toBe(0);
  });
});
