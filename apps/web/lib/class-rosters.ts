import { list, type Data, type Item } from "./catalog";
import { dateKey, relativeDate } from "./metrics";

export function rosterYear(data: Data, today = dateKey()) {
  const years = [...list(data, "academic_years")].sort((a,b) =>
    String(b.starts_on).localeCompare(String(a.starts_on)) || a.id.localeCompare(b.id));
  return years.find(y => String(y.starts_on) <= today && today <= String(y.ends_on))
    ?? years.find(y => String(y.starts_on) <= today) ?? years[0];
}

export function classRoster(data: Data, classId: unknown, today = dateKey()) {
  const year = rosterYear(data, today);
  return list(data, "batches").find(b => b.class_id === classId && b.is_class_roster
    && b.academic_year_id === year?.id);
}

export function teachingRoster(data: Data, values: Record<string, unknown>) {
  const roster = values.batch_id
    ? list(data, "batches").find(b => b.id === values.batch_id)
    : classRoster(data, values.class_id);
  if (!roster || (values.class_id && roster.class_id !== values.class_id)) {
    throw new Error("Choose a class with an academic year and check the optional batch.");
  }
  return roster.id;
}

// Mirror database provisioning on fresh demo data and saved browser sessions.
export function provisionDemoRosters(data: Data, today = dateKey()) {
  const year = rosterYear(data, today);
  if (!year) return data;
  const batches = data.batches ??= [];
  for (const group of list(data, "classes")) {
    if (!classRoster(data, group.id, today)) {
      batches.push({ id: crypto.randomUUID(), class_id: group.id, academic_year_id: year.id,
        name: "No batch", is_class_roster: true });
    }
  }
  for (const student of list(data, "students")) {
    if (student.batch_id || !student.class_id) continue;
    const roster = classRoster(data, student.class_id, today);
    if (!roster) continue;
    student.batch_id = roster.id;
    syncDemoEnrollment(data, student, today);
  }
  return data;
}

export function syncDemoEnrollment(data: Data, student: Item, day: string) {
  const rows = data.student_enrollments ??= [];
  const current = rows.find(e => e.student_id === student.id && !e.ends_on);
  const active = student.active !== false && student.batch_id;
  if (current && active && current.batch_id === student.batch_id) return;
  if (current && String(current.starts_on) >= day) {
    if (active) current.batch_id = student.batch_id;
    else rows.splice(rows.indexOf(current), 1);
    return;
  }
  if (current) current.ends_on = relativeDate(day, -1);
  if (active) rows.push({ id: crypto.randomUUID(), student_id: student.id,
    batch_id: student.batch_id, starts_on: day, ends_on: null });
}
