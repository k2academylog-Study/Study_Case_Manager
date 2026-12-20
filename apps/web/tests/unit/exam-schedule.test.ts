import { expect, it } from "vitest";
import type { Data } from "../../lib/catalog";
import { demoSchoolExamSchedule, examsMatchClass, examSubjectsForClass, scheduledSchoolExams, upcomingSchoolExams } from "../../lib/exam-schedule";

it("uses common subjects through Class 10 and senior subjects in Classes 11 and 12", () => {
  for (const grade of ["Class 6", "Standard VII", "Class VIII", "9", "Class 10"]) {
    expect(examSubjectsForClass(grade)).toEqual(["Tamil", "English", "Mathematics", "Science", "Social Science"]);
  }
  for (const grade of ["Class 11", "Grade XII"]) {
    expect(examSubjectsForClass(grade)).toEqual(["Physics", "Chemistry", "Mathematics", "Computer Science", "Biology"]);
  }
  expect(examSubjectsForClass("Class 5")).toEqual([]);
});

it("accepts a subset of class subjects and rejects duplicate subjects or exam IDs", () => {
  const physics = { id: "one", subject: "Physics" };
  const biology = { id: "two", subject: "Biology" };
  expect(examsMatchClass("Class 11", [physics, biology])).toBe(true);
  expect(examsMatchClass("Class 10", [physics])).toBe(false);
  expect(examsMatchClass("Class 12", [physics, { ...physics, id: "two" }])).toBe(false);
  expect(examsMatchClass("Class 12", [physics, { ...biology, id: "one" }])).toBe(false);
  expect(examsMatchClass("Class 12", [])).toBe(false);
});

it("shows enrolled students' school exams for the right classes starting one week before", () => {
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
      { id: "week", class_id: "12", school_name: "ARR School", subject_name: "Biology", exam_on: "2027-01-06" },
      { id: "outside", class_id: "12", school_name: "ARR School", subject_name: "English", exam_on: "2027-01-07" },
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
    { id: "later", when: "In 3 days" },
    { id: "week", when: "In 7 days" },
  ]);
  expect(scheduledSchoolExams({ school_exam_schedule: visible }, "2026-12-30", 60)).toMatchObject([
    { id: "today", when: "Today" },
    { id: "tomorrow", when: "Tomorrow" },
    { id: "physics", when: "Day after tomorrow", time: "09:15" },
    { id: "later", when: "In 3 days" },
    { id: "week", when: "In 7 days" },
    { id: "outside", when: "Upcoming", examOn: "2027-01-07" },
  ]);
});
