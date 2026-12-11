import { list, type Data, type Item } from "./catalog";

export type StudentAcademicDetails = { tests: Item[]; schoolMarks: Item[]; attendance: Item[] };

export function demoStudentAcademicDetails(data: Data, studentId: string): StudentAcademicDetails {
  const assignments = new Map(list(data, "staff_assignments").map(item => [item.id, item]));
  const subjects = new Map(list(data, "subjects").map(item => [item.id, item.name]));
  const tests = new Map(list(data, "assessments").map(item => [item.id, item]));
  const schoolExams = new Map(list(data, "school_exams").map(item => [item.id, item]));
  const sessions = new Map(list(data, "class_sessions").map(item => [item.id, item]));
  const subject = (assignmentId: unknown) => subjects.get(String(assignments.get(String(assignmentId))?.subject_id));
  const byDate = (a: Item, b: Item) => String(b.date).localeCompare(String(a.date));
  return {
    tests: list(data, "assessment_scores").flatMap(score => {
      const exam = tests.get(String(score.assessment_id));
      if (score.student_id !== studentId || score.draft || !exam) return [];
      return [{
        id: score.id, date: exam.assessment_on, title: exam.title, subject: subject(exam.staff_assignment_id),
        status: score.status, marks: score.marks, max_marks: exam.max_marks,
      }];
    }).sort(byDate),
    schoolMarks: list(data, "school_marks").flatMap(score => {
      const exam = schoolExams.get(String(score.exam_id));
      if (score.student_id !== studentId || !exam) return [];
      return [{
        id: `${exam.id}:${score.subject}`, date: exam.exam_on, title: exam.title,
        subject: score.subject, marks: score.marks, max_marks: exam.max_marks,
      }];
    }).sort(byDate),
    attendance: list(data, "attendance_records").flatMap(record => {
      const session = sessions.get(String(record.session_id));
      if (record.student_id !== studentId || session?.status !== "completed") return [];
      return [{
        id: record.id, date: session.date, subject: subject(session.staff_assignment_id), status: record.status,
        attentive: record.attentive, assignment_submitted: record.assignment_submitted, remarks: record.remarks,
      }];
    }).sort(byDate),
  };
}
