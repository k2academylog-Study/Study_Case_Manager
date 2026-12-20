import { describe, expect, it } from "vitest";
import type { PgPoolLike } from "../../lib/academic-year-purge";
import type { Data } from "../../lib/catalog";
import { applyDemo } from "../../lib/demo-command";
import { deleteBatchCascade, deleteStudentCascade, RecordDeleteError } from "../../lib/record-delete";

const INST_ID = "00000000-0000-4000-8000-000000000001";
const BATCH_ID = "00000000-0000-4000-8000-000000000101";
const CLASS_ID = "00000000-0000-4000-8000-000000000011";
const STU_ID = "00000000-0000-4000-8000-000000000201";

describe("cascade deletion for batches and students", () => {
  it("detaches students and deletes batch dependencies in FK-safe order", async () => {
    const queries: string[] = [];
    let released = false;

    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          queries.push(sql.replace(/\s+/g, " ").trim());
          if (sql.includes("FROM public.batches WHERE id")) {
            return { rows: [{ id: BATCH_ID, class_id: CLASS_ID }] };
          }
          if (sql.includes("FROM public.staff_assignments")) return { rows: [{ id: "sa-1" }] };
          if (sql.includes("FROM public.timetable_entries")) return { rows: [{ id: "tt-1" }] };
          if (sql.includes("FROM public.class_sessions")) return { rows: [{ id: "sess-1" }] };
          if (sql.includes("FROM public.topic_progress")) return { rows: [{ id: "tp-1" }] };
          if (sql.includes("FROM public.assessments")) return { rows: [{ id: "as-1" }] };
          if (sql.includes("FROM public.assignments")) return { rows: [{ id: "hw-1" }] };
          if (sql.includes("FROM public.school_exams")) return { rows: [{ id: "ex-1" }] };
          return { rows: [], rowCount: 1 };
        },
        release: () => {
          released = true;
        },
      }),
    };

    await deleteBatchCascade(pool, { institutionId: INST_ID, batchId: BATCH_ID });

    expect(released).toBe(true);
    expect(queries[0]).toBe("BEGIN");
    expect(queries.at(-1)).toBe("COMMIT");

    const studentDetachIdx = queries.findIndex(q => q.startsWith("UPDATE public.students"));
    const enrollmentDeleteIdx = queries.findIndex(q => q.includes("DELETE FROM public.student_enrollments"));
    const sessionDeleteIdx = queries.findIndex(q => q.includes("DELETE FROM public.class_sessions"));
    const ttDeleteIdx = queries.findIndex(q => q.includes("DELETE FROM public.timetable_entries"));
    const saDeleteIdx = queries.findIndex(q => q.includes("DELETE FROM public.staff_assignments"));
    const batchDeleteIdx = queries.findIndex(q => q.includes("DELETE FROM public.batches"));

    expect(studentDetachIdx).toBeGreaterThan(0);
    expect(enrollmentDeleteIdx).toBeGreaterThan(studentDetachIdx);
    expect(sessionDeleteIdx).toBeLessThan(ttDeleteIdx);
    expect(ttDeleteIdx).toBeLessThan(saDeleteIdx);
    expect(saDeleteIdx).toBeLessThan(batchDeleteIdx);
    expect(queries.some(q => q.includes("DELETE FROM public.students"))).toBe(false);
  });

  it("deletes all student academic and psychologist child records before deleting the student", async () => {
    const queries: string[] = [];
    let released = false;

    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          queries.push(sql.replace(/\s+/g, " ").trim());
          if (sql.includes("FROM public.students WHERE id")) return { rows: [{ id: STU_ID }] };
          if (sql.includes("FROM public.psychology_assessments WHERE institution_id")) return { rows: [{ id: "psy-1" }] };
          return { rows: [], rowCount: 1 };
        },
        release: () => {
          released = true;
        },
      }),
    };

    await deleteStudentCascade(pool, { institutionId: INST_ID, studentId: STU_ID });

    expect(released).toBe(true);
    expect(queries[0]).toBe("BEGIN");
    expect(queries.at(-1)).toBe("COMMIT");

    const followupsIdx = queries.findIndex(q => q.includes("DELETE FROM public.psychology_followups"));
    const guidanceIdx = queries.findIndex(q => q.includes("DELETE FROM public.psychology_guidance_reports"));
    const stressIdx = queries.findIndex(q => q.includes("DELETE FROM public.student_stress_assessments"));
    const psychAssessIdx = queries.findIndex(q => q.includes("DELETE FROM public.psychology_assessments"));
    const enrollmentsIdx = queries.findIndex(q => q.includes("DELETE FROM public.student_enrollments"));
    const studentIdx = queries.findIndex(q => q.includes("DELETE FROM public.students"));

    expect(followupsIdx).toBeLessThan(guidanceIdx);
    expect(guidanceIdx).toBeLessThan(stressIdx);
    expect(guidanceIdx).toBeLessThan(psychAssessIdx);
    expect(psychAssessIdx).toBeLessThan(studentIdx);
    expect(enrollmentsIdx).toBeLessThan(studentIdx);
  });

  it("throws 404 RecordDeleteError and rolls back when batch or student is missing", async () => {
    const queries: string[] = [];
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          queries.push(sql.trim());
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    await expect(deleteBatchCascade(pool, { institutionId: INST_ID, batchId: BATCH_ID })).rejects.toMatchObject({
      status: 404,
    });
    await expect(deleteStudentCascade(pool, { institutionId: INST_ID, studentId: STU_ID })).rejects.toBeInstanceOf(
      RecordDeleteError,
    );
    expect(queries.filter(q => q === "ROLLBACK")).toHaveLength(2);
  });

  it("updates demo state cleanly when deleting batches or students", () => {
    const mockData: Data = {
      batches: [{ id: BATCH_ID, name: "A", class_id: CLASS_ID }],
      students: [{ id: STU_ID, name: "Aarav", batch_id: BATCH_ID }],
      student_enrollments: [{ id: "enr-1", student_id: STU_ID, batch_id: BATCH_ID }],
      staff_assignments: [{ id: "sa-1", batch_id: BATCH_ID, staff_id: "sf-1", subject_id: "sub-1" }],
      attendance_records: [{ id: "att-1", student_id: STU_ID, session_id: "sess-1" }],
      psychology_assessments: [{ id: "psy-1", student_id: STU_ID }],
    };

    const afterBatchDelete = applyDemo(mockData, { operation: "delete", module: "batches", id: BATCH_ID });
    expect(afterBatchDelete.batches).toHaveLength(0);
    expect(afterBatchDelete.staff_assignments).toHaveLength(0);
    expect(afterBatchDelete.student_enrollments).toHaveLength(0);
    expect(afterBatchDelete.students[0]?.batch_id).toBeNull();
    expect(afterBatchDelete.students[0]?.class_id).toBe(CLASS_ID);

    const afterStudentDelete = applyDemo(mockData, { operation: "delete", module: "students", id: STU_ID });
    expect(afterStudentDelete.students).toHaveLength(0);
    expect(afterStudentDelete.attendance_records).toHaveLength(0);
    expect(afterStudentDelete.psychology_assessments).toHaveLength(0);
  });
});
