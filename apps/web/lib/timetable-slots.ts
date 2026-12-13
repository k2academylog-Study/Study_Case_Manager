import { defaultSubjects, teacherSubjectOptions, list, type Data, type Item } from "./catalog";

import { parseStandardNumber } from "./practice-mode";

type GradeGroup = "6–8" | "9–12";
function slot<K extends string>(key: K, grades: GradeGroup, start: number, end: number) {
  const period = start < 12 ? "Morning" : "Evening";
  const suffix = start < 12 ? "AM" : "PM";
  const clock = (hour: number) => String(hour).padStart(2, "0") + ":00";
  const shortLabel = `${period} · ${start % 12}:00–${end % 12}:00 ${suffix}`;
  return {
    key, grades, shortLabel, label: shortLabel,
    startTime: clock(start), endTime: clock(end),
    startMinutes: start * 60, endMinutes: end * 60,
  };
}

export const TIMETABLE_FIXED_SLOTS = [
  slot("early_morning", "9–12", 5, 6),
  slot("morning", "6–8", 6, 7),
  slot("evening_1", "6–8", 18, 19),
  slot("evening_2", "6–8", 19, 20),
  slot("senior_evening", "9–12", 19, 21),
] as const;
export type FixedTimetableSlot = typeof TIMETABLE_FIXED_SLOTS[number];
export type FixedTimetableSlotKey = FixedTimetableSlot["key"];

export function slotsForClass(className?: unknown) {
  const grade = parseStandardNumber(className);
  return TIMETABLE_FIXED_SLOTS.filter(slot => !grade || slot.grades === (grade <= 8 ? "6–8" : "9–12"));
}

export function localTime(value:string,zone:string){
  const requested=new Date(value+"Z");
  if(Number.isNaN(+requested))return "";
  let utc=+requested;
  for(let i=0;i<3;i++){
    const local=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,dateStyle:"short",timeStyle:"short",hourCycle:"h23"}).format(new Date(utc)).replace(" ","T");
    const shift=+requested- +new Date(local+"Z");
    if(shift===0)return new Date(utc).toISOString();
    utc+=shift;
  }
  return "";
}

export function weeklyEndDate(data: Data, day: string, batchId: string | null) {
  const batch = list(data, "batches").find(b => b.id === batchId);
  const year = list(data, "academic_years").filter(y =>
    (!batchId || y.id === batch?.academic_year_id) && String(y.starts_on) <= day && day <= String(y.ends_on)
  ).sort((a,b) => String(b.starts_on).localeCompare(String(a.starts_on)))[0];
  if (batchId && !year) return null;
  return year ? String(year.ends_on) : addDaysYmd(day, 51 * 7);
}

export const TIMETABLE_STANDARD_CLASS_NUMBERS = [6, 7, 8, 9, 10, 11, 12] as const;

export const TIMETABLE_WORKING_DAYS = [
  { isoDay: 1, name: "Monday", short: "Mon" },
  { isoDay: 2, name: "Tuesday", short: "Tue" },
  { isoDay: 3, name: "Wednesday", short: "Wed" },
  { isoDay: 4, name: "Thursday", short: "Thu" },
  { isoDay: 5, name: "Friday", short: "Fri" },
  { isoDay: 6, name: "Saturday", short: "Sat" },
] as const;

/** Format an ISO/timestamp into local YYYY-MM-DD, HH:mm, minutes from midnight, and ISO weekday (1=Mon..7=Sun). */
export function wallParts(value: unknown, timezone: string) {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return null;
  const formatted = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone || "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const [dateStr, timeStr] = formatted.split(" ");
  if (!dateStr || !timeStr) return null;
  const [hStr, mStr] = timeStr.split(":");
  const hour = Number(hStr);
  const minute = Number(mStr);
  const minutes = hour * 60 + minute;
  const dayObj = new Date(dateStr + "T12:00:00Z");
  const rawDay = dayObj.getUTCDay();
  const isoDay = rawDay === 0 ? 7 : rawDay;
  return { dateStr, timeStr, hour, minute, minutes, isoDay };
}

export function slotForWallMinutes(minutes: number, endMinutes: number, className?: unknown): FixedTimetableSlotKey | null {
  return slotsForClass(className).find(slot => slot.startMinutes === minutes && slot.endMinutes === endMinutes)?.key ?? null;
}

export function validateFixedTimetableSlot(
  startsAt: unknown,
  endsAt: unknown,
  timezone = "Asia/Kolkata",
  className?: unknown
): string | null {
  const s = wallParts(startsAt, timezone);
  const e = wallParts(endsAt, timezone);
  if (!s || !e) return "Enter valid start and end times.";
  if (e.dateStr !== s.dateStr || e.minutes <= s.minutes) {
    return "The class must start and end on the same day, with end time after start time.";
  }
  if (s.isoDay === 7) {
    return "Timetable classes can only be scheduled Monday to Saturday (no Sunday classes).";
  }
  if (!slotForWallMinutes(s.minutes, e.minutes, className)) {
    return "Choose one of the Monday–Saturday fixed slots for this class.";
  }
  return null;
}

export type TimetableClassOption = {
  value: string;
  label: string;
  existingId: string | null;
  gradeNumber: number | null;
};

/** Build ordered class options covering Class 6–12 (creating virtual tokens for missing grades) plus extra classes. */
export function timetableClassOptions(classes: readonly { id: string; name?: unknown }[]): TimetableClassOption[] {
  const usedIds = new Set<string>();
  const options: TimetableClassOption[] = [];

  for (const grade of TIMETABLE_STANDARD_CLASS_NUMBERS) {
    const match = classes.find(row => parseStandardNumber(row.name) === grade);
    if (match) {
      usedIds.add(match.id);
      options.push({
        value: match.id,
        label: String(match.name ?? `Class ${grade}`),
        existingId: match.id,
        gradeNumber: grade,
      });
    } else {
      options.push({
        value: `class:Class ${grade}`,
        label: `Class ${grade}`,
        existingId: null,
        gradeNumber: grade,
      });
    }
  }

  const extras = classes
    .filter(row => !usedIds.has(row.id))
    .slice()
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, { numeric: true }));
  for (const row of extras) {
    options.push({
      value: row.id,
      label: String(row.name ?? row.id),
      existingId: row.id,
      gradeNumber: parseStandardNumber(row.name),
    });
  }

  return options;
}

/** Return the Monday (YYYY-MM-DD) of the week containing `dateStr` (shifting Sunday forward to Monday). */
export function mondayOfWeek(dateStr: string): string {
  const base = new Date(dateStr + "T12:00:00Z");
  const rawDay = base.getUTCDay();
  const diffToMonday = rawDay === 0 ? 1 : 1 - rawDay;
  base.setUTCDate(base.getUTCDate() + diffToMonday);
  return base.toISOString().slice(0, 10);
}

/** Add N days to a YYYY-MM-DD date string in UTC calendar space. */
export function addDaysYmd(dateStr: string, days: number): string {
  const base = new Date(dateStr + "T12:00:00Z");
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/** Ensure a YYYY-MM-DD date lands on Monday–Saturday (moves Sunday forward to Monday). */
export function nextWorkingYmd(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z");
  return d.getUTCDay() === 0 ? addDaysYmd(dateStr, 1) : dateStr;
}

const SUBJECT_ALIASES: Record<string, readonly string[]> = {
  mathematics: ["math", "maths"],
  "computer science": ["cs"],
  "information practices (ip)": ["information practices", "ip"],
  "physical education": ["pe", "p.e."],
  "environmental science": ["evs"],
  "general knowledge": ["gk"],
};

function matchesSubjectPhrase(titleLower: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(titleLower);
}

/** Resolve the distinct handled and assigned subject names for a staff member. */
export function teacherSubjectScope(data: Data, staffId: string | null | undefined) {
  if (!staffId) {
    return {
      displayNames: [] as string[],
      subjectSet: new Set<string>(),
      assignmentIds: new Set<string>(),
    };
  }
  const staffRow = list(data, "staff").find(row => row.id === staffId);
  const myAssignments = list(data, "staff_assignments").filter(
    a => a.staff_id === staffId && a.active !== false
  );
  const assignmentIds = new Set(myAssignments.map(a => String(a.id)));
  const subjectById = new Map(
    list(data, "subjects").map(s => [String(s.id), String(s.name ?? "").trim()])
  );

  const displayNames: string[] = [];
  const subjectSet = new Set<string>();
  const addSubject = (raw: unknown) => {
    const clean = String(raw ?? "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (subjectSet.has(key)) return;
    subjectSet.add(key);
    displayNames.push(clean);
  };

  for (const part of String(staffRow?.handled_subjects ?? "").split(",")) {
    addSubject(part);
  }
  for (const asgn of myAssignments) {
    addSubject(subjectById.get(String(asgn.subject_id)));
  }

  return { displayNames, subjectSet, assignmentIds };
}

/**
 * Filter timetable entries so a staff teacher with selected subject(s) or assignments
 * sees only their own assigned classes and unassigned sessions matching their subject(s).
 */
export function filterTimetableEntriesForStaff(
  data: Data,
  staffId: string | null | undefined,
  entries: Item[] = list(data, "timetable_entries")
): Item[] {
  if (!staffId) return [];
  const { subjectSet, assignmentIds } = teacherSubjectScope(data, staffId);

  const allKnownSubjects = new Set<string>(
    [...defaultSubjects, ...teacherSubjectOptions].map(s => s.toLowerCase())
  );
  for (const row of list(data, "subjects")) {
    const clean = String(row.name ?? "").trim().toLowerCase();
    if (clean) allKnownSubjects.add(clean);
  }

  return entries.filter(entry => {
    if (entry.staff_assignment_id) {
      return assignmentIds.has(String(entry.staff_assignment_id));
    }
    if (entry.subject_id) {
      const assigned = list(data, "staff_assignments").filter(a =>
        assignmentIds.has(a.id) && a.subject_id === entry.subject_id);
      if (assigned.length) return assigned.some(a => entry.batch_id
        ? a.batch_id === entry.batch_id
        : list(data, "batches").some(b => b.id === a.batch_id && b.class_id === entry.class_id));
      const subject = list(data, "subjects").find(s => s.id === entry.subject_id);
      return subjectSet.has(String(subject?.name ?? "").trim().toLowerCase());
    }
    if (subjectSet.size === 0) return false;

    const titleLower = String(entry.title ?? "").trim().toLowerCase();
    if (!titleLower) return false;

    for (const sub of subjectSet) {
      const candidates = [sub, ...(SUBJECT_ALIASES[sub] ?? [])];
      if (!candidates.some(phrase => matchesSubjectPhrase(titleLower, phrase))) continue;

      const blockedByMoreSpecificSubject = [...allKnownSubjects].some(
        other =>
          !subjectSet.has(other) &&
          other.length > sub.length &&
          other.includes(sub) &&
          matchesSubjectPhrase(titleLower, other)
      );
      if (!blockedByMoreSpecificSubject) return true;
    }

    return false;
  });
}
