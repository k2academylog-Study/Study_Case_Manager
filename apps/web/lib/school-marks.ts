import { list, parseStudentSubjects, type Data } from "./catalog";

export const commonSchoolSubjects = ["Tamil", "English", "Mathematics", "Science", "Social Science"];

export type SchoolMarksStudent = {
  id: string;
  name: string;
  admission_number: string;
  school_name: string | null;
  subjects: string[];
};

export type SchoolExam = { id: string; title: string; exam_on: string; max_marks: number };
export type SchoolMark = { student_id: string; subject: string; marks: number | null };
export type SchoolMarksSheet = { students: SchoolMarksStudent[]; exams: SchoolExam[]; marks: SchoolMark[] };

export const schoolSubjectKey = (name: string) => name.trim().toLowerCase();
export const schoolMarkKey = (studentId: string, subject: string) => studentId + "/" + schoolSubjectKey(subject);

// The production roster resolves eligibility in SQL. The demo uses the same student profile data.
export function demoSchoolMarks(data: Data, batchId: string, grade: number, examId: string): SchoolMarksSheet {
  return {
    students: list(data, "students")
      .filter(student => student.batch_id === batchId && student.active !== false && student.academic_status === "enrolled")
      .map(student => ({
        id: student.id,
        name: String(student.name),
        admission_number: String(student.admission_number),
        school_name: typeof student.school_name === "string" ? student.school_name : null,
        subjects: grade <= 10 ? commonSchoolSubjects : parseStudentSubjects(student.stream),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.admission_number.localeCompare(b.admission_number)),
    exams: list(data, "school_exams")
      .filter(exam => exam.batch_id === batchId)
      .map(exam => ({
        id: exam.id, title: String(exam.title), exam_on: String(exam.exam_on), max_marks: Number(exam.max_marks),
      }))
      .sort((a, b) => b.exam_on.localeCompare(a.exam_on) || a.title.localeCompare(b.title)),
    marks: list(data, "school_marks").filter(mark => mark.exam_id === examId).map(mark => ({
      student_id: String(mark.student_id), subject: String(mark.subject), marks: Number(mark.marks),
    })),
  };
}

export function parseSchoolMark(value: string, maximum: number) {
  const input = value.trim();
  const mark = Number(input);
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(input) || !Number.isFinite(mark) || mark > maximum) {
    throw new Error(`Enter a mark from 0 to ${maximum} with up to two decimal places.`);
  }
  return mark;
}

const subjectAliases = new Map([
  ["tam", "tamil"], ["eng", "english"], ["math", "mathematics"], ["maths", "mathematics"],
  ["sci", "science"], ["soc", "social science"], ["social studies", "social science"],
]);
const rosterColumns = new Set(["admission number", "admission_number", "student", "student name", "school", "school name"]);

export function importSchoolMarks(rows: Record<string, string>[], students: SchoolMarksStudent[], maximum: number) {
  const roster = new Map(students.map(student => [student.admission_number.trim(), student]));
  const imported: Record<string, string> = {};
  for (const [index, row] of rows.entries()) {
    const admission = (row["admission number"] ?? row.admission_number ?? "").trim();
    const student = roster.get(admission);
    for (const [column, value] of Object.entries(row)) {
      const header = schoolSubjectKey(column);
      if (rosterColumns.has(header) || !value.trim()) continue;
      const subject = student?.subjects.find(name => schoolSubjectKey(name) === header)
        ?? student?.subjects.find(name => schoolSubjectKey(name) === subjectAliases.get(header));
      const prefix = `Row ${index + 2}`;
      if (!student) throw new Error(`${prefix} needs the admission number of a student in the selected roster.`);
      if (!subject) throw new Error(`${prefix} has a ${column} mark for ${student.name}, who does not take that subject.`);
      const key = schoolMarkKey(student.id, subject);
      if (Object.hasOwn(imported, key)) throw new Error(`${prefix} repeats a ${subject} mark for ${student.name}.`);
      try {
        imported[key] = String(parseSchoolMark(value, maximum));
      } catch (error) {
        throw new Error(`${prefix} has an invalid ${subject} mark. ${(error as Error).message}`);
      }
    }
  }
  if (!Object.keys(imported).length) throw new Error("The spreadsheet contains no marks. Use the CSV template to check the columns.");
  return imported;
}
