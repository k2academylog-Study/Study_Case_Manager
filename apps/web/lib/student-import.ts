import { list, type Data, type Item } from "./catalog";
import { parseStandardNumber } from "./practice-mode";

export const studentTemplate = ["Name", "Class", "School Name"];

export function admissionSequence(data: Data) {
  let prefix = "SCM-";
  let last = 1000;
  for (const student of list(data, "students")) {
    const match = String(student.admission_number ?? "").trim().match(/^(.*?)(\d+)$/);
    if (!match) continue;
    if (match[1]) prefix = match[1];
    last = Math.max(last, Number(match[2]));
  }
  return () => {
    if (!Number.isSafeInteger(++last)) throw new Error("Check the existing admission number sequence.");
    return prefix + last;
  };
}

function classKey(value: unknown) {
  const text = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  const grade = text.match(/^(?:(?:class|grade|std|standard)[ .-]*)?(\d{1,2}|[ivx]+)(?:st|nd|rd|th)?(?:\s*(?:std|standard|class))?$/);
  return grade ? String(parseStandardNumber(grade[1]) ?? grade[1]) : text;
}

export function prepareStudentImport(sheet: Record<string,string>[], data: Data, today: string) {
  const classes = list(data, "classes");
  const years = list(data, "academic_years");
  const current = new Set(years.filter(y => String(y.starts_on) <= today && today <= String(y.ends_on)).map(y => y.id));
  const nextAdmission = admissionSequence(data);
  const choices = new Map<string, { group: Item; batches: Item[]; count: number }>();
  const rows = sheet.map((row, index) => {
    const name = row.name?.trim();
    const value = row.class?.trim();
    const school = (row["school name"] ?? row.school_name)?.trim();
    const at = "Row " + (index + 2) + ". ";
    if (!name || !value || !school) throw new Error(at + "Enter Name, Class and School Name.");
    const exact = classes.filter(c => String(c.name).trim().toLowerCase() === value.toLowerCase());
    const matches = exact.length ? exact : classes.filter(c => classKey(c.name) === classKey(value));
    if (matches.length !== 1) throw new Error(at + "Check class “" + value + "”. Use a unique class name from SCM.");
    const group = matches[0];
    const batches = list(data, "batches").filter(b => b.class_id === group.id && b.active !== false &&
      (!years.length || current.has(String(b.academic_year_id))));
    if (!batches.length) throw new Error(at + "Create a batch for " + group.name + " in the current academic year before importing.");
    if (batches.length > 1) {
      const count = (choices.get(group.id)?.count ?? 0) + 1;
      choices.set(group.id, { group, batches, count });
    }
    return {
      name, school_name: school, class_id: group.id, batch_id: batches.length === 1 ? batches[0].id : "",
      admission_number: nextAdmission(), admission_date: today, academic_status: "enrolled", active: true,
      stream: (parseStandardNumber(group.name) ?? 0) >= 11 ? null : "Common (All Subjects)",
    };
  });
  return { rows, choices: [...choices.values()] };
}
