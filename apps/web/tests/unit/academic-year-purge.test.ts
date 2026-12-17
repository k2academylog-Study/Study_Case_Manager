import { describe, expect, it } from "vitest";
import { parseCommand } from "../../lib/command";
import {
  AcademicYearPurgeError,
  EXCLUDED_PSYCHOLOGIST_TABLES,
  PRESERVED_CORE_TABLES,
  purgeAcademicYearData,
  type PgPoolLike,
} from "../../lib/academic-year-purge";
import { applyDemo } from "../../lib/demo-command";
import type { Data } from "../../lib/catalog";

const INST_ID = "00000000-0000-4000-8000-000000000001";
const YEAR_ID = "00000000-0000-4000-8000-000000000026";
const BATCH_ID = "00000000-0000-4000-8000-000000000101";
const SA_ID = "00000000-0000-4000-8000-000000000201";
const SESSION_ID = "00000000-0000-4000-8000-000000000301";
const PROGRESS_ID = "00000000-0000-4000-8000-000000000401";
const ASSESSMENT_ID = "00000000-0000-4000-8000-000000000501";
const ASSIGNMENT_ID = "00000000-0000-4000-8000-000000000601";
const EXAM_ID = "00000000-0000-4000-8000-000000000701";

describe("purge-academic-year command & execution", () => {
  it("validates purge-academic-year payload through parseCommand", () => {
    const valid = parseCommand({
      operation: "purge-academic-year",
      academicYearId: YEAR_ID,
      confirmYearName: "2026-2027",
    });
    expect(valid.success).toBe(true);

    const invalid = parseCommand({
      operation: "purge-academic-year",
      academicYearId: "not-a-uuid",
      confirmYearName: "",
    });
    expect(invalid.success).toBe(false);
  });

  it("rejects mismatched confirmation year names without running any DELETE", async () => {
    const executedSql: string[] = [];
    let released = false;
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql);
          if (sql.includes("FROM academic_years")) {
            return {
              rows: [
                {
                  id: YEAR_ID,
                  name: "2026-2027",
                  starts_on: "2026-06-01",
                  ends_on: "2027-05-31",
                },
              ],
            };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => {
          released = true;
        },
      }),
    };

    await expect(
      purgeAcademicYearData(pool, {
        institutionId: INST_ID,
        academicYearId: YEAR_ID,
        confirmYearName: "2025-2026",
      }),
    ).rejects.toThrow(AcademicYearPurgeError);

    expect(released).toBe(true);
    expect(executedSql.some(sql => sql.trim().startsWith("DELETE "))).toBe(false);
    expect(executedSql).toContain("ROLLBACK");
  });

  it("deletes operational records in FK-safe order while never touching students, staff, syllabus chapters, or psychologist tables", async () => {
    const executedSql: string[] = [];
    const deletedTables: string[] = [];
    let released = false;

    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql.trim());
          const deleteMatch = sql.match(/DELETE\s+FROM\s+([a-z_]+)/i);
          if (deleteMatch) {
            deletedTables.push(deleteMatch[1]);
            return { rows: [], rowCount: 2 };
          }
          if (sql.includes("FROM academic_years")) {
            return {
              rows: [
                {
                  id: YEAR_ID,
                  name: "2026-2027",
                  starts_on: "2026-06-01",
                  ends_on: "2027-05-31",
                },
              ],
            };
          }
          if (sql.includes("FROM batches")) return { rows: [{ id: BATCH_ID }] };
          if (sql.includes("FROM staff_assignments")) return { rows: [{ id: SA_ID }] };
          if (sql.includes("FROM class_sessions")) return { rows: [{ id: SESSION_ID }] };
          if (sql.includes("FROM topic_progress")) return { rows: [{ id: PROGRESS_ID }] };
          if (sql.includes("FROM assessments")) return { rows: [{ id: ASSESSMENT_ID }] };
          if (sql.includes("FROM assignments")) return { rows: [{ id: ASSIGNMENT_ID }] };
          if (sql.includes("FROM school_exams")) return { rows: [{ id: EXAM_ID }] };
          return { rows: [] };
        },
        release: () => {
          released = true;
        },
      }),
    };

    const result = await purgeAcademicYearData(pool, {
      institutionId: INST_ID,
      academicYearId: YEAR_ID,
      confirmYearName: "2026-2027",
    });

    expect(released).toBe(true);
    expect(executedSql[0]).toBe("BEGIN");
    expect(executedSql.at(-1)).toBe("COMMIT");
    expect(result.academicYearName).toBe("2026-2027");
    expect(result.totalDeleted).toBe(deletedTables.length * 2);

    for (const table of PRESERVED_CORE_TABLES) {
      expect(deletedTables).not.toContain(table);
    }
    for (const table of EXCLUDED_PSYCHOLOGIST_TABLES) {
      expect(deletedTables).not.toContain(table);
    }

    expect(deletedTables.indexOf("attendance_records")).toBeLessThan(deletedTables.indexOf("class_sessions"));
    expect(deletedTables.indexOf("student_observations")).toBeLessThan(deletedTables.indexOf("class_sessions"));
    expect(deletedTables.indexOf("class_sessions")).toBeLessThan(deletedTables.indexOf("timetable_entries"));
    expect(deletedTables.indexOf("syllabus_progress_history")).toBeLessThan(deletedTables.indexOf("topic_progress"));
    expect(deletedTables.indexOf("assessment_question_scores")).toBeLessThan(deletedTables.indexOf("assessment_questions"));
    expect(deletedTables.indexOf("assessment_scores")).toBeLessThan(deletedTables.indexOf("assessments"));
    expect(deletedTables.indexOf("assignment_submissions")).toBeLessThan(deletedTables.indexOf("assignments"));
    expect(deletedTables.indexOf("school_marks")).toBeLessThan(deletedTables.indexOf("school_exams"));
    expect(deletedTables.indexOf("communication_recipients")).toBeLessThan(deletedTables.indexOf("generated_reports"));
    expect(deletedTables.indexOf("ai_analysis_evidence")).toBeLessThan(deletedTables.indexOf("ai_analysis_results"));
    expect(deletedTables.indexOf("ai_analysis_results")).toBeLessThan(deletedTables.indexOf("ai_agent_runs"));
  });

  it("applies demo academic year purge while preserving students, staff, syllabus chapters, and psychologist data", () => {
    const mockData: Data = {
      academic_years: [{ id: YEAR_ID, name: "2026-2027", starts_on: "2026-06-01", ends_on: "2027-05-31" }],
      batches: [{ id: BATCH_ID, academic_year_id: YEAR_ID, name: "Batch A" }],
      students: [{ id: "st-1", name: "Aarav" }],
      staff: [{ id: "sf-1", name: "Priya" }],
      staff_assignments: [{ id: SA_ID, batch_id: BATCH_ID, staff_id: "sf-1", subject_id: "sub-1" }],
      chapters: [{ id: "ch-1", title: "Motion" }],
      topics: [{ id: "top-1", chapter_id: "ch-1", title: "Velocity" }],
      subtopics: [{ id: "subt-1", topic_id: "top-1", title: "Average velocity" }],
      class_sessions: [{ id: SESSION_ID, staff_assignment_id: SA_ID, date: "2026-08-15" }],
      attendance_records: [{ id: "att-1", session_id: SESSION_ID, student_id: "st-1", status: "present" }],
      topic_progress: [{ id: PROGRESS_ID, staff_assignment_id: SA_ID, topic_id: "top-1" }],
      assessments: [{ id: ASSESSMENT_ID, staff_assignment_id: SA_ID, assessment_on: "2026-09-01" }],
      assessment_scores: [{ id: "sc-1", assessment_id: ASSESSMENT_ID, student_id: "st-1", marks: 90 }],
      psychology_assessments: [{ id: "psy-1", academic_year_id: YEAR_ID, student_id: "st-1" }],
      psychology_guidance_reports: [{ id: "pgr-1", student_id: "st-1", title: "Support Plan" }],
    };

    const next = applyDemo(mockData, {
      operation: "purge-academic-year",
      academicYearId: YEAR_ID,
      confirmYearName: "2026-2027",
    });

    expect(next.class_sessions).toHaveLength(0);
    expect(next.attendance_records).toHaveLength(0);
    expect(next.topic_progress).toHaveLength(0);
    expect(next.assessments).toHaveLength(0);
    expect(next.assessment_scores).toHaveLength(0);

    expect(next.students).toHaveLength(1);
    expect(next.staff).toHaveLength(1);
    expect(next.chapters).toHaveLength(1);
    expect(next.topics).toHaveLength(1);
    expect(next.subtopics).toHaveLength(1);
    expect(next.psychology_assessments).toHaveLength(1);
    expect(next.psychology_guidance_reports).toHaveLength(1);
  });
});
