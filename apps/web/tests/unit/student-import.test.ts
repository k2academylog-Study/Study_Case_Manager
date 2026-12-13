import { expect, it } from "vitest";
import { Workbook } from "exceljs";
import { readSpreadsheet } from "../../lib/spreadsheet";
import { prepareStudentImport, studentTemplate } from "../../lib/student-import";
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
  expect(plan.choices).toHaveLength(0);
  const result = applyDemo(data, { operation: "import", module: "students", rows: plan.rows });
  expect(result.students).toContainEqual(expect.objectContaining({
    name: "Ravi", school_name: "West School", admission_number: "SCM-1044", batch_id: batch.id,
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
  expect(plan.rows[0]).toMatchObject({ school_name: "School, East", batch_id: "" });
});

it("rejects unknown classes, missing values and missing batches before saving", () => {
  const row = { name: "Sam", class: "8", "school name": "East" };
  expect(() => prepareStudentImport([row, {...row, class: "9"}], data, today)).toThrow(/Row 3/);
  expect(() => prepareStudentImport([{...row, name: ""}], data, today)).toThrow(/Name/);
  expect(() => prepareStudentImport([row], {...data, batches: []}, today)).toThrow(/batch/);
});
