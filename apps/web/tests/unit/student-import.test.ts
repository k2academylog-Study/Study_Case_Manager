import { expect, it } from "vitest";
import { Workbook } from "exceljs";
import { readSpreadsheet } from "../../lib/spreadsheet";
import { prepareStudentImport, studentTemplate } from "../../lib/student-import";
import { demoData, staffDemo } from "../../lib/demo";
import { demoSchoolMarks } from "../../lib/school-marks";
import { applyDemo } from "../../lib/demo-command";

const today = "2026-12-13";
const classId = crypto.randomUUID();
const batch = { id: crypto.randomUUID(), class_id: classId, academic_year_id: "current" };
const data = {
  classes: [{ id: classId, name: "Class 8" }],
  academic_years: [{ id: "current", starts_on: "2026-04-01", ends_on: "2027-03-31" }],
  batches: [batch, { ...batch, id: crypto.randomUUID(), academic_year_id: "previous" }],
  students: [{ id: crypto.randomUUID(), admission_number: "SCM-1042" }],
};

it("imports Excel rows with generated admissions and enrollments", async () => {
  const book = new Workbook();
  book.addWorksheet("Students").addRows([studentTemplate, ["Meena", 8, "East School"], [" Ravi ", "VIII", "West School"]]);
  const file = new File([new Uint8Array(await book.xlsx.writeBuffer())], "students.xlsx");
  const plan = prepareStudentImport(await readSpreadsheet(file), data, today);
  expect(plan.choices).toHaveLength(1);
  const result = applyDemo(data, { operation: "import", module: "students", rows: plan.rows });
  expect(result.students).toContainEqual(expect.objectContaining({
    name: "Ravi", school_name: "West School", admission_number: "SCM-1044", batch_id: result.batches.find(b => b.is_class_roster)?.id,
  }));
  expect(result.students).toContainEqual(expect.objectContaining({ name: "Meena", admission_number: "SCM-1043" }));
  expect(result.student_enrollments).toHaveLength(2);
});

it("reads quoted CSV and requests one batch choice for the class", async () => {
  const file = new File(['Name,Class,School Name\r\nAnu,8th,"School, East"\r\nSam,Class 8,West'], "students.csv");
  const plan = prepareStudentImport(await readSpreadsheet(file), {
    ...data, batches: [...data.batches, { ...batch, id: crypto.randomUUID() }],
  }, today);
  expect(plan.choices).toHaveLength(1);
  expect(plan.choices[0].count).toBe(2);
  expect(plan.rows[0]).toMatchObject({ school_name: "School, East", batch_id: null });
});

it("rejects unknown classes and missing values before saving", () => {
  const row = { name: "Sam", class: "8", "school name": "East" };
  expect(() => prepareStudentImport([row, {...row, class: "9"}], data, today)).toThrow(/Row 3/);
  expect(() => prepareStudentImport([{...row, name: ""}], data, today)).toThrow(/Name/);
});

it("keeps students enrolled when joining or leaving a named batch", () => {
  const plan = prepareStudentImport([{ name: "Sam", class: "8", "school name": "East" }], {...data, batches: []}, today);
  expect(plan.choices).toHaveLength(0);
  const values = plan.rows[0];
  const id = crypto.randomUUID();
  const save = { operation: "save", module: "students", id, values, create: true } as const;
  const added = applyDemo(data, save);
  const roster = added.batches.find(b => b.is_class_roster)!;
  expect(added.students[0]).toMatchObject({ class_id: classId, batch_id: roster.id });
  expect(added.student_enrollments).toContainEqual(expect.objectContaining({student_id:id, batch_id:roster.id}));
  const assigned = applyDemo(added, {...save, create: false, values: {...values, batch_id: batch.id}});
  expect(assigned.student_enrollments.find(row => !row.ends_on)).toMatchObject({ student_id: id, batch_id: batch.id });
  const cleared = applyDemo(assigned, {...save, create: false});
  expect(cleared.student_enrollments.filter(row => !row.ends_on)).toEqual([expect.objectContaining({batch_id:roster.id})]);
});

it("limits marks for students without a batch to teachers assigned to their class roster", () => {
  const demo = demoData(today);
  const group = demo.classes[0];
  const plan = prepareStudentImport([{ name: "Anu", class: String(group.name), "school name": "East" }], demo, today);
  const added = applyDemo(demo, { operation: "import", module: "students", rows: plan.rows });
  const student = added.students.find(s => s.name === "Anu")!;
  expect(staffDemo(added).students.some(s => s.id === student.id)).toBe(false);
  const assigned = applyDemo(added, {
    operation: "save", module: "teaching-assignments", id: crypto.randomUUID(), create: true,
    values: { class_id: group.id, staff_id: demo.staff[0].id, subject_id: demo.subjects[0].id, active: true },
  });
  const roster = String(student.batch_id);
  const sheet = demoSchoolMarks(staffDemo(assigned), roster, 6, "");
  expect(sheet.students.map(s => s.id)).toEqual([student.id]);
  const saved = applyDemo(assigned, {
    operation: "school-marks", exam: { batch_id: roster, title: "Term", exam_on: today, max_marks: 100 },
    rows: [{ student_id: student.id, subject: "English", marks: 84 }],
  });
  const exam = saved.school_exams.find(e => e.batch_id === roster)!;
  expect(demoSchoolMarks(staffDemo(saved), roster, 6, exam.id).marks).toEqual([
    { student_id: student.id, subject: "English", marks: 84 },
  ]);
});
