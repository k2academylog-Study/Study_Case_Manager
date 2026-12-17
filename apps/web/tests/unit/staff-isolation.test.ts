import { describe, expect, it } from "vitest";
import { scopeDataForStaff } from "../../lib/staff-subjects";
import type { Data } from "../../lib/catalog";

describe("scopeDataForStaff", () => {
  const mixedData: Data = {
    classes: [
      { id: "cls-8", name: "Class 8" },
      { id: "cls-11", name: "Class 11" },
    ],
    batches: [
      { id: "batch-1", name: "A", class_id: "cls-8" },
      { id: "batch-2", name: "b", class_id: "cls-11" },
    ],
    subjects: [
      { id: "sub-phy", name: "Physics" },
      { id: "sub-tam", name: "Tamil" },
    ],
    students: [
      { id: "stu-1", name: "Ananya", batch_id: "batch-1" },
      { id: "stu-2", name: "Rohan", batch_id: "batch-2" },
    ],
    staff: [
      { id: "staff-phy", name: "Physics Staff", handled_subjects: "Physics" },
      { id: "staff-tam", name: "Tamil Staff", handled_subjects: "Tamil" },
    ],
    staff_assignments: [
      { id: "asgn-phy", staff_id: "staff-phy", subject_id: "sub-phy", batch_id: "batch-1" },
      { id: "asgn-tam", staff_id: "staff-tam", subject_id: "sub-tam", batch_id: "batch-1" },
    ],
    class_sessions: [
      { id: "sess-phy", staff_assignment_id: "asgn-phy", date: "2026-12-15", status: "completed" },
      { id: "sess-tam", staff_assignment_id: "asgn-tam", date: "2026-12-15", status: "completed" },
    ],
    attendance_records: [
      { id: "att-phy", session_id: "sess-phy", student_id: "stu-1", status: "absent" },
      { id: "att-tam", session_id: "sess-tam", student_id: "stu-1", status: "present" },
    ],
    assignments: [
      { id: "hw-phy", staff_assignment_id: "asgn-phy", title: "Kinematics Sheet" },
      { id: "hw-tam", staff_assignment_id: "asgn-tam", title: "Thirukkural Essay" },
    ],
    assignment_submissions: [
      { id: "sub-phy", assignment_id: "hw-phy", student_id: "stu-1", status: "submitted" },
      { id: "sub-tam", assignment_id: "hw-tam", student_id: "stu-1", status: "pending" },
    ],
    assessments: [
      { id: "exam-phy", staff_assignment_id: "asgn-phy", title: "Physics Test" },
      { id: "exam-tam", staff_assignment_id: "asgn-tam", title: "Tamil Test" },
    ],
    assessment_scores: [
      { id: "score-phy", assessment_id: "exam-phy", student_id: "stu-1", score: 80 },
      { id: "score-tam", assessment_id: "exam-tam", student_id: "stu-1", score: 92 },
    ],
    student_observations: [
      { id: "obs-phy", staff_id: "staff-phy", session_id: "sess-phy", student_id: "stu-1", note: "Physics note" },
      { id: "obs-tam", staff_id: "staff-tam", session_id: "sess-tam", student_id: "stu-1", note: "Tamil note" },
    ],
    attendance_streaks: [
      { id: "streak-1", studentId: "stu-1", consecutiveAbsences: 3 },
    ],
  };

  it("isolates Tamil staff from Physics staff assignments, attendance, marks, and observations", () => {
    const scoped = scopeDataForStaff(mixedData, "staff-tam");

    expect(scoped.staff.map(r => r.id)).toEqual(["staff-tam"]);
    expect(scoped.staff_assignments.map(r => r.id)).toEqual(["asgn-tam"]);
    expect(scoped.class_sessions.map(r => r.id)).toEqual(["sess-tam"]);
    expect(scoped.attendance_records.map(r => r.id)).toEqual(["att-tam"]);
    expect(scoped.assignments.map(r => r.id)).toEqual(["hw-tam"]);
    expect(scoped.assignment_submissions.map(r => r.id)).toEqual(["sub-tam"]);
    expect(scoped.assessments.map(r => r.id)).toEqual(["exam-tam"]);
    expect(scoped.assessment_scores.map(r => r.id)).toEqual(["score-tam"]);
    expect(scoped.student_observations.map(r => r.id)).toEqual(["obs-tam"]);
    // Cross-subject absence alerts and all institution classes/batches/students remain visible for substitute attendance
    expect(scoped.attendance_streaks.map(r => r.id)).toEqual(["streak-1"]);
    expect(scoped.classes.map(r => r.id)).toEqual(["cls-8", "cls-11"]);
    expect(scoped.batches.map(r => r.id)).toEqual(["batch-1", "batch-2"]);
    expect(scoped.subjects.map(r => r.id)).toEqual(["sub-phy", "sub-tam"]);
    expect(scoped.students.map(r => r.id)).toEqual(["stu-1", "stu-2"]);
  });

  it("returns empty staff-owned lists when staffId is missing", () => {
    const scoped = scopeDataForStaff(mixedData, null);
    expect(scoped.staff).toEqual([]);
    expect(scoped.staff_assignments).toEqual([]);
    expect(scoped.class_sessions).toEqual([]);
    expect(scoped.attendance_records).toEqual([]);
    expect(scoped.assignments).toEqual([]);
    expect(scoped.assessments).toEqual([]);
    expect(scoped.student_observations).toEqual([]);
  });
});
