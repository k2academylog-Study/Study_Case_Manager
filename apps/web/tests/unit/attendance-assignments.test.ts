import { describe, expect, it } from "vitest";
import type { Data, Item } from "../../lib/catalog";
import { countSubmittedAssignmentsByStudent, eligibleAssignmentStudentIdSet, selectAttendanceAssignments } from "../../lib/attendance-assignments";

function makeData(assignments: Item[]): Data {
  return {
    subjects: [
      { id: "sub-phy", name: "Physics" },
      { id: "sub-chem", name: "Chemistry" },
    ],
    staff_assignments: [
      { id: "sa-phy", batch_id: "batch-1", subject_id: "sub-phy" },
      { id: "sa-chem", batch_id: "batch-1", subject_id: "sub-chem" },
      { id: "sa-other", batch_id: "batch-2", subject_id: "sub-phy" },
    ],
    assignments,
  };
}

describe("Mark Attendance assignment slot window", () => {
  it("shows only the latest 2 scheduled assignments without altering saved assignment data", () => {
    const a1: Item = { id: "a1", staff_assignment_id: "sa-phy", title: "Week 1", assigned_on: "2026-12-01", due_on: "2026-12-07" };
    const a2: Item = { id: "a2", staff_assignment_id: "sa-phy", title: "Week 2", assigned_on: "2026-12-08", due_on: "2026-12-14" };
    const a3: Item = { id: "a3", staff_assignment_id: "sa-phy", title: "Week 3", assigned_on: "2026-12-15", due_on: "2026-12-21" };
    const a4: Item = { id: "a4", staff_assignment_id: "sa-phy", title: "Week 4", assigned_on: "2026-12-22", due_on: "2026-12-28" };
    const otherBatch: Item = { id: "other", staff_assignment_id: "sa-other", title: "Other batch", assigned_on: "2026-12-25", due_on: "2026-12-30" };

    expect(selectAttendanceAssignments(makeData([a1]), "batch-1", "sub-phy").map(a => a.id)).toEqual(["a1"]);
    expect(selectAttendanceAssignments(makeData([a1, a2]), "batch-1", "sub-phy").map(a => a.id)).toEqual(["a2", "a1"]);
    expect(selectAttendanceAssignments(makeData([a1, a2, a3]), "batch-1", "sub-phy").map(a => a.id)).toEqual(["a3", "a2"]);

    const stored = [a1, a2, a3, a4, otherBatch];
    const data = makeData(stored);
    expect(selectAttendanceAssignments(data, "batch-1", "sub-phy").map(a => a.id)).toEqual(["a4", "a3"]);
    expect(data.assignments).toHaveLength(5);
  });

  it("prioritizes the selected subject and breaks same-due-date ties by assigned_on", () => {
    const olderSameDue: Item = { id: "phy-1", staff_assignment_id: "sa-phy", title: "Phy 1", assigned_on: "2026-12-01", due_on: "2026-12-20" };
    const newerSameDue: Item = { id: "phy-2", staff_assignment_id: "sa-phy", title: "Phy 2", assigned_on: "2026-12-10", due_on: "2026-12-20" };
    const newestSameDue: Item = { id: "phy-3", staff_assignment_id: "sa-phy", title: "Phy 3", assigned_on: "2026-12-15", due_on: "2026-12-20" };
    const chemNewerDue: Item = { id: "chem-1", staff_assignment_id: "sa-chem", title: "Chem 1", assigned_on: "2026-12-18", due_on: "2026-12-29" };

    const picked = selectAttendanceAssignments(
      makeData([olderSameDue, chemNewerDue, newestSameDue, newerSameDue]),
      "batch-1",
      "sub-phy",
    );
    expect(picked.map(a => a.id)).toEqual(["phy-3", "phy-2"]);
  });

  it("counts submitted assignments out of the visible 2 including live edits", () => {
    const a1: Item = { id: "a1", staff_assignment_id: "sa-phy", title: "Week 1", assigned_on: "2026-12-01", due_on: "2026-12-07" };
    const a2: Item = { id: "a2", staff_assignment_id: "sa-phy", title: "Week 2", assigned_on: "2026-12-08", due_on: "2026-12-14" };
    const a3: Item = { id: "a3", staff_assignment_id: "sa-phy", title: "Week 3", assigned_on: "2026-12-15", due_on: "2026-12-21" };
    const visible = selectAttendanceAssignments(makeData([a1, a2, a3]), "batch-1", "sub-phy");

    const data: Data = {
      ...makeData([a1, a2, a3]),
      assignment_submissions: [
        // Week 1 submission is ignored in the 2-assignment tally once Week 3 is scheduled
        { id: "s0", assignment_id: "a1", student_id: "st-1", status: "submitted" },
        { id: "s1", assignment_id: "a2", student_id: "st-1", status: "late" },
        { id: "s2", assignment_id: "a3", student_id: "st-1", status: "not_submitted" },
        { id: "s3", assignment_id: "a2", student_id: "st-2", status: "evaluated" },
      ],
    };

    const savedOnly = countSubmittedAssignmentsByStudent(data, visible);
    expect(savedOnly.get("st-1")).toBe(1);
    expect(savedOnly.get("st-2")).toBe(1);

    const withLiveEdit = countSubmittedAssignmentsByStudent(data, visible, {
      a3: { "st-1": "submitted", "st-2": "submitted" },
    });
    expect(withLiveEdit.get("st-1")).toBe(2);
    expect(withLiveEdit.get("st-2")).toBe(2);

    const withUndo = countSubmittedAssignmentsByStudent(data, visible, {
      a2: { "st-1": "not_submitted" },
    });
    expect(withUndo.get("st-1") ?? 0).toBe(0);
  });

  it("includes only students enrolled on or before assignment.assigned_on in eligible roster", () => {
    const a1: Item = { id: "a1", staff_assignment_id: "sa-phy", title: "Week 1", assigned_on: "2026-12-05", due_on: "2026-12-12" };
    const data: Data = {
      ...makeData([a1]),
      student_enrollments: [
        { id: "e1", student_id: "st-before", batch_id: "batch-1", starts_on: "2026-12-01", ends_on: null },
        { id: "e2", student_id: "st-later", batch_id: "batch-1", starts_on: "2026-12-10", ends_on: null },
        { id: "e3", student_id: "st-left", batch_id: "batch-1", starts_on: "2026-11-01", ends_on: "2026-12-04" },
      ],
    };

    const eligible = eligibleAssignmentStudentIdSet(data, a1, "batch-1");
    expect([...eligible]).toEqual(["st-before"]);
  });
});
