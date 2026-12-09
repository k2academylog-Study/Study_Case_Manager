import { describe, expect, it } from "vitest";
import {
  extractPracticeActivitiesFromNotes,
  formatPracticeModeSummary,
  parseStandardNumber,
  practiceActivitiesForClass,
} from "../../lib/practice-mode";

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

  it("shows all 6 activities (including Library and Handwriting) for Classes 6, 7, and 8", () => {
    for (const label of ["Class 6", "7th Standard", "Grade 8"]) {
      const cfg = practiceActivitiesForClass(label);
      expect(cfg.activities).toEqual([
        "Problem Solving",
        "Activity",
        "Self Study",
        "Revision",
        "Library",
        "Handwriting",
      ]);
    }
  });

  it("shows strictly the 4 senior activities without Library or Handwriting for Classes 9, 10, 11, and 12", () => {
    for (const label of ["Class 9", "10th Std", "Class 11", "Grade 12"]) {
      const cfg = practiceActivitiesForClass(label);
      expect(cfg.activities).toEqual([
        "Problem Solving",
        "Activity",
        "Self Study",
        "Revision",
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
