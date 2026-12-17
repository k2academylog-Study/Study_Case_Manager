import { describe, expect, it } from "vitest";
import { parseCommand } from "../../lib/command";
import { applyDemo } from "../../lib/demo-command";
import {
  parseSyllabusImportRows,
  syllabusImportTemplateColumns,
  syllabusImportTemplateRows,
} from "../../lib/spreadsheet";
import { importSyllabusHierarchy, SyllabusImportError } from "../../lib/syllabus-import";
import type { PgPoolLike } from "../../lib/academic-year-purge";
import type { Data } from "../../lib/catalog";

const INST_ID = "00000000-0000-4000-8000-000000000001";
const SYL_ID = "00000000-0000-4000-8000-000000000010";

describe("syllabus CSV template & hierarchical import", () => {
  it("parses the official CSV template rows and legacy chapter-only rows", () => {
    const rawRows = syllabusImportTemplateRows().map(row =>
      Object.fromEntries(syllabusImportTemplateColumns.map((col, idx) => [col, String(row[idx] ?? "")])),
    );

    const parsed = parseSyllabusImportRows(rawRows, 1);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      chapterName: "Chapter 1: Foundations",
      chapterPosition: 1,
      topicName: "Core Principles",
      estimatedMinutes: 45,
      weight: 1,
      subtopicName: "Basic Terminology",
      subtopicMinutes: 20,
    });
    expect(parsed[2].subtopicName).toBeNull();

    const legacy = parseSyllabusImportRows(
      [{ name: "Kinematics", position: "1" }, { name: "Dynamics", position: "" }],
      1,
    );
    expect(legacy).toHaveLength(2);
    expect(legacy[0]).toMatchObject({ chapterName: "Kinematics", chapterPosition: 1, topicName: null });
    expect(legacy[1]).toMatchObject({ chapterName: "Dynamics", chapterPosition: 2, topicName: null });
  });

  it("rejects subtopic rows missing a topic name", () => {
    expect(() =>
      parseSyllabusImportRows([{ chapter: "Optics", topic: "", subtopic: "Snell's Law" }]),
    ).toThrow(/Topic name is required/i);
  });

  it("validates import-syllabus command payload", () => {
    const parsed = parseCommand({
      operation: "import-syllabus",
      syllabusId: SYL_ID,
      rows: [
        {
          chapterName: "Chapter 1",
          chapterPosition: 1,
          topicName: "Topic A",
          estimatedMinutes: 45,
          weight: 1,
          subtopicName: "Subtopic 1",
          subtopicMinutes: 15,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("inserts deduplicated chapters, topics, and subtopics atomically inside importSyllabusHierarchy", async () => {
    const executedSql: string[] = [];
    const insertedTables: string[] = [];
    let released = false;

    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql.trim());
          const insertMatch = sql.match(/INSERT\s+INTO\s+([a-z_]+)/i);
          if (insertMatch) {
            insertedTables.push(insertMatch[1]);
            return { rows: [], rowCount: 1 };
          }
          if (sql.includes("FROM syllabi")) return { rows: [{ id: SYL_ID }] };
          return { rows: [] };
        },
        release: () => {
          released = true;
        },
      }),
    };

    const result = await importSyllabusHierarchy(pool, {
      institutionId: INST_ID,
      syllabusId: SYL_ID,
      rows: [
        {
          chapterName: "Chapter 1: Foundations",
          chapterPosition: 1,
          topicName: "Core Principles",
          estimatedMinutes: 45,
          weight: 1,
          subtopicName: "Basic Terminology",
          subtopicMinutes: 20,
        },
        {
          chapterName: "Chapter 1: Foundations",
          chapterPosition: 1,
          topicName: "Core Principles",
          estimatedMinutes: 45,
          weight: 1,
          subtopicName: "Worked Examples",
          subtopicMinutes: 25,
        },
      ],
    });

    expect(released).toBe(true);
    expect(executedSql[0]).toBe("BEGIN");
    expect(executedSql.at(-1)).toBe("COMMIT");
    expect(result.created).toEqual({ chapters: 1, topics: 1, subtopics: 2 });
    expect(insertedTables).toEqual(["chapters", "topics", "subtopics", "subtopics"]);
  });

  it("rolls back when curriculum is missing", async () => {
    const executedSql: string[] = [];
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql.trim());
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    await expect(
      importSyllabusHierarchy(pool, {
        institutionId: INST_ID,
        syllabusId: SYL_ID,
        rows: [{ chapterName: "Chapter 1", chapterPosition: 1 }],
      }),
    ).rejects.toThrow(SyllabusImportError);
    expect(executedSql).toContain("ROLLBACK");
  });

  it("imports chapters, topics, and subtopics without duplicates in applyDemo", () => {
    const mockData: Data = {
      syllabi: [{ id: SYL_ID, name: "Physics Curriculum" }],
      chapters: [{ id: "ch-existing", syllabus_id: SYL_ID, name: "Chapter 1: Foundations", position: 1 }],
      topics: [],
      subtopics: [],
    };

    const next = applyDemo(mockData, {
      operation: "import-syllabus",
      syllabusId: SYL_ID,
      rows: [
        {
          chapterName: "chapter 1: foundations",
          chapterPosition: 1,
          topicName: "Core Principles",
          estimatedMinutes: 45,
          weight: 1,
          subtopicName: "Basic Terminology",
          subtopicMinutes: 20,
        },
        {
          chapterName: "Chapter 1: Foundations",
          chapterPosition: 1,
          topicName: "core principles",
          estimatedMinutes: 45,
          weight: 1,
          subtopicName: "Worked Examples",
          subtopicMinutes: 25,
        },
      ],
    });

    expect(next.chapters).toHaveLength(1);
    expect(next.topics).toHaveLength(1);
    expect(next.subtopics).toHaveLength(2);
  });
});
