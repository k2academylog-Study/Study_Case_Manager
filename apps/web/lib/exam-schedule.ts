import { list, type Data, type Item } from "./catalog";
import { relativeDate } from "./metrics";
import { parseStandardNumber } from "./practice-mode";
import { commonSchoolSubjects } from "./school-marks";

const seniorExamSubjects = ["Physics", "Chemistry", "Mathematics", "Computer Science", "Biology"] as const;
export const schoolKey = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";

export function examSubjectsForClass(className: unknown): readonly string[] {
  const grade = parseStandardNumber(className);
  return grade === null ? [] : grade <= 10 ? commonSchoolSubjects : seniorExamSubjects;
}

export function examsMatchClass(className: unknown, exams: readonly { id: string; subject: string }[]) {
  const allowed = examSubjectsForClass(className);
  return exams.length > 0 && exams.every(exam => allowed.includes(exam.subject))
    && new Set(exams.map(exam => exam.subject)).size === exams.length
    && new Set(exams.map(exam => exam.id)).size === exams.length;
}

/** Mirror the database policy for the fictional staff workspace. */
export function demoSchoolExamSchedule(data: Data, batches: Item[], students: Item[]) {
  const classesByBatch = new Map(batches.map(batch => [batch.id, batch.class_id]));
  const schoolsByClass = new Map<unknown, Set<string>>();
  for (const student of students) {
    const classId = classesByBatch.get(String(student.batch_id));
    const school = schoolKey(student.school_name);
    if (!classId || !school || student.active === false || student.academic_status !== "enrolled") continue;
    const schools = schoolsByClass.get(classId) ?? new Set<string>();
    schools.add(school);
    schoolsByClass.set(classId, schools);
  }
  return list(data, "school_exam_schedule").filter(row => schoolsByClass.get(row.class_id)?.has(schoolKey(row.school_name)));
}

export function schoolNameSuggestions(data: Data) {
  const names = new Map<string, string>();
  for (const name of [
    ...list(data, "exam_schedule_schools").map(row => row.name),
    ...list(data, "students").map(row => row.school_name),
    ...list(data, "school_exam_schedule").map(row => row.school_name),
  ]) {
    if (typeof name !== "string") continue;
    const key = schoolKey(name);
    if (key && !names.has(key)) names.set(key, name.trim().replace(/\s+/g, " "));
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export function upcomingSchoolExams(data: Data, today: string) {
  const labels = new Map([
    [today, "Today"],
    [relativeDate(today, 1), "Tomorrow"],
    [relativeDate(today, 2), "Day after tomorrow"],
  ]);
  return list(data, "school_exam_schedule").flatMap(row => {
    const examOn = String(row.exam_on);
    const when = labels.get(examOn);
    return when ? [{ id: row.id, examOn, when, classId: row.class_id, school: String(row.school_name),
      subject: String(row.subject_name), time: typeof row.exam_time === "string" ? row.exam_time.slice(0, 5) : "" }] : [];
  }).sort((a, b) => a.examOn.localeCompare(b.examOn) || a.time.localeCompare(b.time) || a.subject.localeCompare(b.subject));
}

export function scheduledSchoolExams(data: Data, today: string, horizonDays = 60) {
  const maxDate = relativeDate(today, horizonDays);
  const labels = new Map([
    [today, "Today"],
    [relativeDate(today, 1), "Tomorrow"],
    [relativeDate(today, 2), "Day after tomorrow"],
  ]);
  return list(data, "school_exam_schedule").flatMap(row => {
    const examOn = String(row.exam_on);
    if (!examOn || examOn < today || examOn > maxDate) return [];
    const when = labels.get(examOn) ?? "Upcoming";
    return [{ id: row.id, examOn, when, classId: row.class_id, school: String(row.school_name),
      subject: String(row.subject_name), time: typeof row.exam_time === "string" ? row.exam_time.slice(0, 5) : "" }];
  }).sort((a, b) => a.examOn.localeCompare(b.examOn) || a.time.localeCompare(b.time) || a.subject.localeCompare(b.subject));
}
