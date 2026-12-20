import { describe, expect, it } from "vitest";
import {
  attendanceClassType,
  attendanceRemarks,
  CLASS_TYPE_OPTIONS,
  extractClassTypeFromNotes,
  extractPracticeActivitiesFromNotes,
  formatClassTypeSummary,
  formatPracticeModeSummary,
  parseStandardNumber,
  practiceActivitiesForClass,
} from "../../lib/practice-mode";

describe("Manual attendance remarks", () => {
  const topics = [
    { chapter: "Kinematics", topic: "Vectors" },
    { chapter: "Kinematics", topic: "Motion" },
    { chapter: "Dynamics", topic: "Force" },
  ];
  const summary = "Kinematics: Vectors [Topic Completed — Completed: Addition, Subtraction]";

  it("leaves the box empty for topic-only sessions, including repeated summaries", () => {
    expect(attendanceRemarks(null, topics)).toBe("");
    expect(attendanceRemarks(summary, topics)).toBe("");
    expect(attendanceRemarks(summary + " — " + summary, topics)).toBe("");
  });

  it("preserves homework after topics and practice activities", () => {
    const saved = summary + "; Motion [In Progress — In Progress: Speed] | Dynamics: Force (Completed) — Practice Mode: Library — Read p. 4 — Q1";
    expect(attendanceRemarks(saved, topics)).toBe("Read p. 4 — Q1");
  });

  it("keeps teacher text without a matching generated prefix", () => {
    const manual = "Kinematics: Vectors — revise tomorrow";
    expect(attendanceRemarks(manual, topics)).toBe(manual);
    expect(attendanceRemarks(summary, [])).toBe(summary);
  });

  it("extracts and strips Class Type summary cleanly from session notes", () => {
    expect(CLASS_TYPE_OPTIONS.map(o => o.label)).toEqual([
      "Lecture",
      "Numerical Problem",
      "Activity",
      "Self Study",
      "Revision",
    ]);
    const formatted = [formatClassTypeSummary("numerical_problem"), "Practice Mode: Problem Solving", "Ch 2"].join(" — ");
    expect(extractClassTypeFromNotes(formatted)).toEqual({
      classType: "numerical_problem",
      cleanNotes: "Practice Mode: Problem Solving — Ch 2",
    });
    expect(attendanceRemarks(formatted, topics)).toBe("Ch 2");
  });

  it("distinguishes revision classes from optional revision practice and restores older sessions", () => {
    expect(attendanceClassType({ notes: formatClassTypeSummary("revision") })).toBe("revision");
    expect(attendanceClassType({ revision: true })).toBe("revision");
    expect(attendanceClassType({ notes: "Class Type: Lecture — Practice Mode: Revision" })).toBe("lecture");
  });
});

describe("Practice Mode class-level activity rules", () => {
  it("parses standard grades from numeric and Roman class names", () => {
    expect(parseStandardNumber("Class 6")).toBe(6);
    expect(parseStandardNumber("7th Standard")).toBe(7);
    expect(parseStandardNumber("Grade 8-A")).toBe(8);
    expect(parseStandardNumber("Class 9")).toBe(9);
    expect(parseStandardNumber("10-B")).toBe(10);
    expect(parseStandardNumber("XI Science")).toBe(11);
    expect(parseStandardNumber("Grade XII")).toBe(12);
    expect(parseStandardNumber("")).toBeNull();
  });

  it("shows all seven activities for Classes 6, 7, and 8", () => {
    for (const label of ["Class 6", "7th Standard", "Grade 8"]) {
      const cfg = practiceActivitiesForClass(label);
      expect(cfg.activities).toEqual([
        "Problem Solving",
        "Activity",
        "Self Study",
        "Revision",
        "Class Test",
        "Library",
        "Handwriting",
      ]);
    }
  });

  it("shows the five core activities for Classes 9, 10, 11, and 12", () => {
    for (const label of ["Class 9", "10th Std", "Class 11", "Grade 12"]) {
      const cfg = practiceActivitiesForClass(label);
      expect(cfg.activities).toEqual([
        "Problem Solving",
        "Activity",
        "Self Study",
        "Revision",
        "Class Test",
      ]);
      expect(cfg.activities).not.toContain("Library");
      expect(cfg.activities).not.toContain("Handwriting");
    }
  });

  it("formats and round-trips Practice Mode activities alongside session remarks cleanly", () => {
    const summary = formatPracticeModeSummary(["Problem Solving", "Library"]);
    expect(summary).toBe("Practice Mode: Problem Solving, Library");

    const combined = `Chapter 1: Fractions — ${summary} — Assigned worksheet`;
    const parsed = extractPracticeActivitiesFromNotes(combined);
    expect(parsed.activities).toEqual(["Problem Solving", "Library"]);
    expect(parsed.cleanNotes).toBe("Chapter 1: Fractions — Assigned worksheet");
  });
});
