export const CLASS_TYPE_OPTIONS = [
  { value: "lecture", label: "Lecture" },
  { value: "numerical_problem", label: "Numerical Problem" },
  { value: "activity", label: "Activity" },
  { value: "self_study", label: "Self Study" },
  { value: "revision", label: "Revision" },
] as const;

export type ClassType = (typeof CLASS_TYPE_OPTIONS)[number]["value"];

export function attendanceClassType(session?: Record<string, unknown>): ClassType | "" {
  return session?.revision === true ? "revision" : extractClassTypeFromNotes(session?.notes).classType;
}

const CLASS_TYPE_TAG_PREFIX = "Class Type:";

export function formatClassTypeSummary(classType: ClassType | ""): string {
  const matched = CLASS_TYPE_OPTIONS.find(option => option.value === classType);
  return matched ? `${CLASS_TYPE_TAG_PREFIX} ${matched.label}` : "";
}

export function extractClassTypeFromNotes(rawNotes: unknown): {
  classType: ClassType | "";
  cleanNotes: string;
} {
  const text = String(rawNotes ?? "").trim();
  if (!text) return { classType: "", cleanNotes: "" };

  const match = text.match(/(?:^|\s—\s)Class Type:\s*([^—]+)(?=$|\s—\s)/i);
  if (!match) return { classType: "", cleanNotes: text };

  const rawLabel = match[1].trim().toLowerCase();
  const matched = CLASS_TYPE_OPTIONS.find(
    opt => opt.label.toLowerCase() === rawLabel || opt.value === rawLabel
  );
  const cleanNotes = text
    .replace(match[0], "")
    .replace(/^\s*—\s*|\s*—\s*$/g, "")
    .trim();

  return { classType: matched?.value ?? "", cleanNotes };
}

export const SENIOR_PRACTICE_ACTIVITIES = [
  "Problem Solving",
  "Activity",
  "Self Study",
  "Revision",
  "Class Test",
] as const;

export const MIDDLE_EXTRA_PRACTICE_ACTIVITIES = [
  "Library",
  "Handwriting",
] as const;

export const MIDDLE_PRACTICE_ACTIVITIES = [
  ...SENIOR_PRACTICE_ACTIVITIES,
  ...MIDDLE_EXTRA_PRACTICE_ACTIVITIES,
] as const;

export type PracticeActivity = (typeof MIDDLE_PRACTICE_ACTIVITIES)[number];
export type ChapterPractice = { chapter_id: string; activities: PracticeActivity[] };

const PRACTICE_TAG_PREFIX = "Practice Mode:";

/** Resolve numeric school standard (6-12) from a class name such as "Class 7", "8th Std", or "Grade XII". */
export function parseStandardNumber(className: unknown): number | null {
  const text = String(className ?? "").trim();
  if (!text) return null;

  const digitMatch = text.match(/(?:^|\D)(1[0-2]|[6-9])(?:\D|$)/);
  if (digitMatch) return Number(digitMatch[1]);

  const lower = text.toLowerCase();
  const romanMap: Array<[RegExp, number]> = [
    [/\bxii\b/, 12],
    [/\bxi\b/, 11],
    [/\bviii\b/, 8],
    [/\bvii\b/, 7],
    [/\bvi\b/, 6],
    [/\bix\b/, 9],
    [/\bx\b/, 10],
  ];
  for (const [pattern, num] of romanMap) {
    if (pattern.test(lower)) return num;
  }
  return null;
}

/**
 * Classes 6–12 share the core practice activities. Classes 6–8 also receive Library and Handwriting.
 */
export function practiceActivitiesForClass(className: unknown): {
  grade: number | null;
  tierLabel: string;
  activities: readonly PracticeActivity[];
} {
  const grade = parseStandardNumber(className);
  if (grade !== null && grade >= 6 && grade <= 8) {
    return {
      grade,
      tierLabel: `Class ${grade} (6–8)`,
      activities: MIDDLE_PRACTICE_ACTIVITIES,
    };
  }
  if (grade !== null && grade >= 9 && grade <= 12) {
    return {
      grade,
      tierLabel: `Class ${grade} (9–12)`,
      activities: SENIOR_PRACTICE_ACTIVITIES,
    };
  }
  return {
    grade: null,
    tierLabel: grade ? `Class ${grade}` : "General",
    activities: SENIOR_PRACTICE_ACTIVITIES,
  };
}

export function formatPracticeModeSummary(selected: readonly PracticeActivity[]): string {
  if (selected.length === 0) return "";
  return `${PRACTICE_TAG_PREFIX} ${selected.join(", ")}`;
}

export function extractPracticeActivitiesFromNotes(rawNotes: unknown): {
  activities: PracticeActivity[];
  cleanNotes: string;
} {
  const text = String(rawNotes ?? "").trim();
  if (!text) return { activities: [], cleanNotes: "" };

  const match = text.match(/(?:^|\s—\s)Practice Mode:\s*([^—]+)(?=$|\s—\s)/i);
  if (!match) return { activities: [], cleanNotes: text };

  const rawList = match[1]
    .split(",")
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);

  const activities = MIDDLE_PRACTICE_ACTIVITIES.filter(opt => rawList.includes(opt.toLowerCase()));
  const cleanNotes = text
    .replace(match[0], "")
    .replace(/^\s*—\s*|\s*—\s*$/g, "")
    .trim();

  return { activities, cleanNotes };
}

// Older sessions prefixed manual remarks with one or more generated topic summaries.
export function attendanceRemarks(raw: unknown, recorded: { chapter: string; topic: string }[]) {
  const { cleanNotes: withoutClassType } = extractClassTypeFromNotes(raw);
  let { cleanNotes } = extractPracticeActivitiesFromNotes(withoutClassType);
  while (cleanNotes) {
    let rest = cleanNotes;
    let chapter: string | undefined;
    while (true) {
      const match = recorded.find(item => chapter === undefined
        ? rest.startsWith(item.chapter + ": " + item.topic + " ")
        : item.chapter === chapter && rest.startsWith(item.topic + " "));
      if (!match) return cleanNotes;
      const prefix = (chapter === undefined ? match.chapter + ": " : "") + match.topic;
      const status = rest.slice(prefix.length).match(/^ (?:\(Completed\)|\[(?:Topic Completed|In Progress)(?: — (?:Completed|In Progress): [^\]]*)?\])/);
      if (!status) return cleanNotes;
      rest = rest.slice(prefix.length + status[0].length);
      if (!rest) return "";
      if (rest.startsWith(" — ")) {
        cleanNotes = rest.slice(3);
        break;
      }
      if (rest.startsWith("; ")) {
        chapter = match.chapter;
        rest = rest.slice(2);
      } else if (rest.startsWith(" | ")) {
        chapter = undefined;
        rest = rest.slice(3);
      } else return cleanNotes;
    }
  }
  return cleanNotes;
}
