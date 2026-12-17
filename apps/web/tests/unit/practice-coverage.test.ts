import { expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { practiceCoverage, practiceModeTracker } from "../../lib/practice-coverage";
import { buildSyllabusTrackerData } from "../../lib/syllabus-tracker";
import { formatPracticeModeSummary, MIDDLE_PRACTICE_ACTIVITIES, SENIOR_PRACTICE_ACTIVITIES } from "../../lib/practice-mode";

it("shows missing practice by staff, batch, subject, and chapter through the report date", () => {
  const data: Data = {
    classes: [{ id: "middle", name: "Class 6" }, { id: "senior", name: "Class 10" }],
    batches: [
      { id: "middle-a", class_id: "middle", name: "Batch A", academic_year_id: "this-year" },
      { id: "senior-a", class_id: "senior", name: "Batch A", academic_year_id: "this-year" },
    ],
    subjects: [{ id: "science", name: "Science" }],
    staff: [{ id: "a", name: "First teacher" }, { id: "b", name: "Second teacher" }, { id: "former", active: false }],
    staff_assignments: [
      { id: "a-middle", staff_id: "a", batch_id: "middle-a", subject_id: "science" },
      { id: "b-middle", staff_id: "b", batch_id: "middle-a", subject_id: "science" },
      { id: "a-senior", staff_id: "a", batch_id: "senior-a", subject_id: "science" },
      { id: "inactive", staff_id: "former", batch_id: "middle-a", subject_id: "science" },
    ],
    syllabi: [
      { id: "middle-science", class_id: "middle", academic_year_id: "this-year", subject_id: "science" },
      { id: "senior-science", class_id: "senior", academic_year_id: "this-year", subject_id: "science" },
      { id: "old-science", class_id: "middle", academic_year_id: "last-year", subject_id: "science" },
    ],
    chapters: [
      { id: "forces", name: "Forces", syllabus_id: "middle-science" },
      { id: "motion", name: "Motion", syllabus_id: "middle-science" },
      { id: "waves", name: "Waves", syllabus_id: "senior-science" },
      { id: "old-chapter", name: "Old chapter", syllabus_id: "old-science" },
    ],
    topics: [{ id: "force-topic", chapter_id: "forces" }, { id: "motion-topic", chapter_id: "motion" }],
    subtopics: [{ id: "force-subtopic", topic_id: "force-topic" }],
    class_sessions: [
      { id: "first", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-01",
        practice_entries: [{ chapter_id: "forces", activities: ["Problem Solving", "Activity"] }] },
      { id: "second", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-02", revision: true,
        practice_entries: [{ chapter_id: "forces", activities: ["Revision"] }, { chapter_id: "motion", activities: ["Self Study"] }] },
      { id: "legacy", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-03",
        notes: formatPracticeModeSummary(["Library"]) },
      { id: "ambiguous", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-04",
        notes: formatPracticeModeSummary(["Handwriting", "Self Study"]) },
      { id: "cleared", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-05",
        practice_entries: [], notes: formatPracticeModeSummary(["Self Study"]) },
      { id: "draft", staff_assignment_id: "a-middle", status: "draft", date: "2026-12-06",
        practice_entries: [{ chapter_id: "forces", activities: ["Self Study"] }] },
      { id: "after-cutoff", staff_assignment_id: "a-middle", status: "completed", date: "2026-12-11",
        practice_entries: [{ chapter_id: "forces", activities: ["Handwriting"] }] },
      { id: "other-teacher", staff_assignment_id: "b-middle", status: "completed", date: "2026-12-06",
        practice_entries: [{ chapter_id: "forces", activities: MIDDLE_PRACTICE_ACTIVITIES }] },
      { id: "senior", staff_assignment_id: "a-senior", status: "completed", date: "2026-12-06",
        practice_entries: [{ chapter_id: "waves", activities: SENIOR_PRACTICE_ACTIVITIES }] },
    ],
    session_topics: [
      { id: "one", session_id: "ambiguous", topic_id: "force-topic" },
      { id: "two", session_id: "ambiguous", topic_id: "motion-topic" },
      { id: "three", session_id: "cleared", topic_id: "force-topic" },
    ],
    session_subtopics: [{ id: "four", session_id: "legacy", subtopic_id: "force-subtopic" }],
  };
  const report = practiceCoverage(data, {}, "2026-12-10");
  expect(report.chapterCount).toBe(5);
  expect(report.unlinkedSessions).toBe(1);
  expect(report.gaps).toMatchObject([
    { staffId: "a", batchId: "middle-a", subjectId: "science", chapterName: "Forces", missing: ["Self Study", "Class Test", "Handwriting"] },
    { staffId: "a", chapterName: "Motion", missing: ["Problem Solving", "Activity", "Revision", "Class Test", "Library", "Handwriting"] },
    { staffId: "b", chapterName: "Motion", missing: MIDDLE_PRACTICE_ACTIVITIES },
  ]);
  expect(practiceCoverage(data, { staffId: "b" }, "2026-12-10").gaps).toHaveLength(1);

  const tracker = practiceModeTracker(data, {}, "2026-12-10");
  const wavesRow = tracker.rows.find(r => r.chapterId === "waves");
  expect(wavesRow).toMatchObject({
    className: "Class 10",
    batchName: "Batch A",
    subjectName: "Science",
    allConducted: true,
    missing: [],
  });
  const forcesTeacherA = tracker.rows.find(r => r.chapterId === "forces" && r.staffId === "a");
  expect(forcesTeacherA).toMatchObject({
    allConducted: false,
    conducted: ["Problem Solving", "Activity", "Revision", "Library"],
    missing: ["Self Study", "Class Test", "Handwriting"],
  });

  const syllabusData = buildSyllabusTrackerData(
    {
      ...data,
      topics: [
        { id: "force-topic", name: "Newton's Laws", chapter_id: "forces" },
        { id: "motion-topic", name: "Velocity", chapter_id: "motion" },
      ],
      subtopics: [{ id: "force-subtopic", name: "First Law", topic_id: "force-topic" }],
      topic_progress: [
        { id: "tp-1", staff_assignment_id: "a-middle", topic_id: "force-topic", subtopic_id: "force-subtopic", status: "completed" },
      ],
    },
    { period: "month", anchorDate: "2026-12-01", classId: "middle", batchId: "middle-a", subjectId: "science", staffId: "a" }
  );
  expect(syllabusData.completedSyllabus).toEqual([
    expect.objectContaining({
      className: "Class 6",
      batchName: "Batch A",
      subjectName: "Science",
      chapterName: "Forces",
      chapterCompleted: true,
      completedTopicNames: ["Newton's Laws"],
      completedSubtopicNames: ["Newton's Laws → First Law"],
    }),
  ]);
});
