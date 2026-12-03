export type FixedTimetableSlotKey = "morning" | "evening";

export type FixedTimetableSlot = {
  key: FixedTimetableSlotKey;
  label: string;
  shortLabel: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
};

export const TIMETABLE_FIXED_SLOTS: readonly FixedTimetableSlot[] = [
  {
    key: "morning",
    label: "Morning Slot (6:00 AM – 8:00 AM)",
    shortLabel: "Morning · 6:00–8:00 AM",
    startTime: "06:00",
    endTime: "08:00",
    startMinutes: 6 * 60,
    endMinutes: 8 * 60,
  },
  {
    key: "evening",
    label: "Evening Slot (6:00 PM – 9:00 PM)",
    shortLabel: "Evening · 6:00–9:00 PM",
    startTime: "18:00",
    endTime: "21:00",
    startMinutes: 18 * 60,
    endMinutes: 21 * 60,
  },
] as const;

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

/** Identify which fixed slot a session falls inside based on its start hour in local timezone. */
export function slotForWallMinutes(minutes: number): FixedTimetableSlotKey | null {
  if (minutes >= 6 * 60 && minutes < 12 * 60) {
    return minutes <= 8 * 60 ? "morning" : null;
  }
  if (minutes >= 18 * 60 && minutes <= 21 * 60) {
    return "evening";
  }
  return null;
}

/**
 * Validate that a timetable session falls on Monday–Saturday and strictly within
 * either Morning (6:00 AM – 8:00 AM) or Evening (6:00 PM – 9:00 PM).
 * Returns an error message string, or null if valid.
 */
export function validateFixedTimetableSlot(
  startsAt: unknown,
  endsAt: unknown,
  timezone = "Asia/Kolkata"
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
  const inMorning = s.minutes >= 6 * 60 && e.minutes <= 8 * 60;
  const inEvening = s.minutes >= 18 * 60 && e.minutes <= 21 * 60;
  if (!inMorning && !inEvening) {
    return "Timetable classes must be within Monday–Saturday fixed slots: Morning (6:00 AM – 8:00 AM) or Evening (6:00 PM – 9:00 PM).";
  }
  return null;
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
