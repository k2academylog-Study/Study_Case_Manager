import { list, type Data, type Item } from "./catalog";

export type ResolvedSubject = { id: string; name: string };

export type StaffSubjectScope = {
  staff: Item | undefined;
  assignments: Item[];
  assignedBatchIds: Set<string>;
  assignedClassIds: Set<string>;
  handledSubjectNames: string[];
  handledSubjects: ResolvedSubject[];
  otherSubjects: ResolvedSubject[];
};

/** Parse comma-separated `handled_subjects`, deduplicating case-insensitively. */
export function parseHandledSubjects(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Merge extra subject names into an existing comma-separated `handled_subjects` string. */
export function mergeHandledSubjectNames(existingRaw: unknown, extraNames: string[]): string | null {
  const merged = parseHandledSubjects(existingRaw);
  const seen = new Set(merged.map(name => name.toLowerCase()));
  for (const raw of extraNames) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (key === "general" || seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  return merged.length > 0 ? merged.join(", ") : null;
}

/**
 * Resolve all subjects, batches, and classes allocated to a staff member from
 * both `staff.handled_subjects` and active `staff_assignments`.
 */
export function resolveStaffSubjectScope(
  data: Data,
  staffId?: string | null,
  fallbackUserName?: string
): StaffSubjectScope {
  const allStaff = list(data, "staff");
  const allBatches = list(data, "batches");
  const catalogSubjects = list(data, "subjects");

  const staff =
    (staffId ? allStaff.find(s => s.id === staffId) : undefined) ??
    (!staffId && fallbackUserName ? allStaff.find(s => s.name === fallbackUserName || s.email === fallbackUserName) : undefined) ??
    (!staffId && !fallbackUserName ? allStaff[0] : undefined);

  const assignments = staff
    ? list(data, "staff_assignments").filter(a => a.staff_id === staff.id && a.active !== false)
    : [];

  const assignedBatchIds = new Set(assignments.map(a => String(a.batch_id ?? "")).filter(Boolean));
  const assignedClassIds = new Set(
    allBatches
      .filter(b => assignedBatchIds.has(String(b.id)))
      .map(b => String(b.class_id ?? ""))
      .filter(Boolean)
  );

  const handledSubjectNames = parseHandledSubjects(staff?.handled_subjects);
  const handledKeySet = new Set(handledSubjectNames.map(name => name.toLowerCase()));
  const assignedSubIds = new Set(assignments.map(a => String(a.subject_id ?? "")).filter(Boolean));

  const handledSubjects: ResolvedSubject[] = [];
  const seenNames = new Set<string>();

  for (const sub of catalogSubjects) {
    const name = String(sub.name ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (handledKeySet.has(key) || assignedSubIds.has(sub.id)) {
      if (!seenNames.has(key)) {
        seenNames.add(key);
        handledSubjects.push({ id: sub.id, name });
      }
    }
  }

  for (const name of handledSubjectNames) {
    const key = name.toLowerCase();
    if (!seenNames.has(key)) {
      seenNames.add(key);
      const matchedCatalog = catalogSubjects.find(s => String(s.name ?? "").trim().toLowerCase() === key);
      handledSubjects.push({ id: matchedCatalog?.id ?? `name:${name}`, name });
    }
  }

  handledSubjects.sort((a, b) => {
    const aGen = a.name.toLowerCase() === "general";
    const bGen = b.name.toLowerCase() === "general";
    if (aGen !== bGen) return aGen ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  const handledIds = new Set(handledSubjects.map(s => s.id));
  const otherSubjects: ResolvedSubject[] = catalogSubjects
    .filter(s => {
      const name = String(s.name ?? "").trim();
      return name && !handledIds.has(s.id) && !seenNames.has(name.toLowerCase());
    })
    .map(s => ({ id: s.id, name: String(s.name ?? "").trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    staff,
    assignments,
    assignedBatchIds,
    assignedClassIds,
    handledSubjectNames,
    handledSubjects,
    otherSubjects,
  };
}
