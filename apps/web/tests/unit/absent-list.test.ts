import { describe, expect, it } from "vitest";
import {
  absentPeriodRange,
  buildAbsentEntries,
  filterAbsentEntries,
  groupAbsentByClass,
  summarizeAbsentEntries,
} from "../../lib/absent-list";
import type { Data } from "../../lib/catalog";

const sampleData: Data = {
  classes: [
    { id: "cls-8", name: "Class 8" },
    { id: "cls-11", name: "Class 11" },
  ],
  batches: [
    { id: "b-8a", name: "A", class_id: "cls-8" },
    { id: "b-11b", name: "B", class_id: "cls-11" },
  ],
  subjects: [
    { id: "sub-math", name: "Mathematics" },
    { id: "sub-phy", name: "Physics" },
  ],
  staff: [
    { id: "st-1", name: "Priya" },
    { id: "st-2", name: "Arjun" },
  ],
  staff_assignments: [
    { id: "sa-1", batch_id: "b-8a", subject_id: "sub-math", staff_id: "st-1" },
    { id: "sa-2", batch_id: "b-11b", subject_id: "sub-phy", staff_id: "st-2" },
  ],
  students: [
    { id: "stu-1", name: "Aarav", admission_number: "K2-001", batch_id: "b-8a" },
    { id: "stu-2", name: "Diya", admission_number: "K2-002", batch_id: "b-8a" },
    { id: "stu-3", name: "Kabir", admission_number: "K2-003", batch_id: "b-11b" },
  ],
  class_sessions: [
    { id: "sess-1", staff_assignment_id: "sa-1", date: "2026-12-19", status: "completed" },
    { id: "sess-2", staff_assignment_id: "sa-2", date: "2026-12-15", status: "completed" },
    { id: "sess-3", staff_assignment_id: "sa-1", date: "2026-12-01", status: "completed" },
    { id: "sess-draft", staff_assignment_id: "sa-1", date: "2026-12-19", status: "draft" },
  ],
  attendance_records: [
    { id: "att-1", session_id: "sess-1", student_id: "stu-1", status: "absent", remarks: "Fever" },
    { id: "att-2", session_id: "sess-1", student_id: "stu-2", status: "present", remarks: "" },
    { id: "att-3", session_id: "sess-2", student_id: "stu-3", status: "absent", remarks: "Travel" },
    { id: "att-4", session_id: "sess-3", student_id: "stu-1", status: "absent", remarks: "Family event" },
    { id: "att-5", session_id: "sess-2", student_id: "stu-3", status: "late", remarks: "" },
    { id: "att-draft", session_id: "sess-draft", student_id: "stu-2", status: "absent", remarks: "Draft" },
  ],
};

describe("admin absent list helpers", () => {
  it("includes only absent records from completed sessions", () => {
    const entries = buildAbsentEntries(sampleData);
    expect(entries).toHaveLength(3);
    expect(entries.map(e => e.id)).toEqual(["att-1", "att-3", "att-4"]);
    expect(entries[0]).toMatchObject({
      studentName: "Aarav",
      admissionNumber: "K2-001",
      className: "Class 8",
      batchName: "A",
      subjectName: "Mathematics",
      staffName: "Priya",
      remarks: "Fever",
    });
  });

  it("filters accurately by day, week, month, and all periods", () => {
    const entries = buildAbsentEntries(sampleData);

    expect(absentPeriodRange("day", "2026-12-19")).toEqual({
      from: "2026-12-19",
      to: "2026-12-19",
      label: "2026-12-19",
    });
    expect(filterAbsentEntries(entries, { period: "day", anchorDate: "2026-12-19" }).map(e => e.id)).toEqual(["att-1"]);
    expect(filterAbsentEntries(entries, { period: "week", anchorDate: "2026-12-19" }).map(e => e.id)).toEqual(["att-1", "att-3"]);
    expect(filterAbsentEntries(entries, { period: "month", anchorDate: "2026-12-19" }).map(e => e.id)).toEqual(["att-1", "att-3", "att-4"]);
    expect(filterAbsentEntries(entries, { period: "all", anchorDate: "2026-12-19" }).map(e => e.id)).toEqual(["att-1", "att-3", "att-4"]);
  });

  it("filters by class, batch, subject, staff, and search text", () => {
    const entries = buildAbsentEntries(sampleData);
    expect(filterAbsentEntries(entries, { period: "all", anchorDate: "2026-12-19", classId: "cls-11" }).map(e => e.id)).toEqual(["att-3"]);
    expect(filterAbsentEntries(entries, { period: "all", anchorDate: "2026-12-19", batchId: "b-8a", subjectId: "sub-math" }).map(e => e.id)).toEqual(["att-1", "att-4"]);
    expect(filterAbsentEntries(entries, { period: "all", anchorDate: "2026-12-19", staffId: "st-2" }).map(e => e.id)).toEqual(["att-3"]);
    expect(filterAbsentEntries(entries, { period: "all", anchorDate: "2026-12-19", search: "K2-003" }).map(e => e.id)).toEqual(["att-3"]);
  });

  it("groups absent entries class-wise and computes summary KPIs", () => {
    const entries = buildAbsentEntries(sampleData);
    const groups = groupAbsentByClass(entries);
    expect(groups.map(g => g.className)).toEqual(["Class 8", "Class 11"]);
    expect(groups[0]).toMatchObject({ totalAbsences: 2, uniqueStudents: 1 });
    expect(groups[1]).toMatchObject({ totalAbsences: 1, uniqueStudents: 1 });

    expect(summarizeAbsentEntries(entries)).toEqual({
      totalAbsences: 3,
      uniqueStudents: 2,
      classesAffected: 2,
      sessionsAffected: 3,
    });
  });
});
