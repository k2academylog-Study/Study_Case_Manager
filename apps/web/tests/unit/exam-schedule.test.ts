import { expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { demoSchoolExamSchedule, upcomingSchoolExams } from "../../lib/exam-schedule";

it("shows enrolled students' school exams for the right classes starting two days before", () => {
  const data: Data = {
    batches: [{ id: "assigned-12", class_id: "12" }, { id: "unassigned-12", class_id: "12" }],
    students: [
      { id: "a", batch_id: "assigned-12", school_name: "  ARR   School ", active: true, academic_status: "enrolled" },
      { id: "b", batch_id: "unassigned-12", school_name: "Other School", active: true, academic_status: "enrolled" },
      { id: "c", batch_id: "assigned-12", school_name: "Withdrawn School", active: true, academic_status: "withdrawn" },
    ],
    school_exam_schedule: [
      { id: "today", class_id: "12", school_name: "ARR School", subject_name: "Tamil", exam_on: "2026-12-30" },
      { id: "tomorrow", class_id: "12", school_name: "ARR School", subject_name: "English", exam_on: "2026-12-31" },
      { id: "physics", class_id: "12", school_name: "arr school", subject_name: "Physics", exam_on: "2027-01-01", exam_time: "09:15:00" },
      { id: "past", class_id: "12", school_name: "ARR School", subject_name: "Mathematics", exam_on: "2026-12-29" },
      { id: "later", class_id: "12", school_name: "ARR School", subject_name: "Chemistry", exam_on: "2027-01-02" },
      { id: "different-class", class_id: "11", school_name: "ARR School", subject_name: "Physics", exam_on: "2027-01-01" },
      { id: "different-school", class_id: "12", school_name: "Other School", subject_name: "Biology", exam_on: "2027-01-01" },
      { id: "withdrawn", class_id: "12", school_name: "Withdrawn School", subject_name: "Science", exam_on: "2027-01-01" },
    ],
  };
  const visible = demoSchoolExamSchedule(data, [data.batches[0]], data.students);
  expect(upcomingSchoolExams({ school_exam_schedule: visible }, "2026-12-30")).toMatchObject([
    { id: "today", when: "Today" },
    { id: "tomorrow", when: "Tomorrow" },
    { id: "physics", when: "Day after tomorrow", time: "09:15" },
  ]);
});
