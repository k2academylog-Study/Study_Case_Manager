import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseCommand } from "../../lib/command";
import { applyDemo } from "../../lib/demo-command";
import {
  parseChapterImportRows,
  parseSyllabusImportRows,
  readSpreadsheet,
} from "../../lib/spreadsheet";
import { importSyllabusHierarchy, SyllabusImportError } from "../../lib/syllabus-import";
import type { PgPoolLike } from "../../lib/academic-year-purge";
import type { Data } from "../../lib/catalog";

const INST_ID = "00000000-0000-4000-8000-000000000001";
const SYL_ID = "00000000-0000-4000-8000-000000000010";

describe("syllabus CSV template & hierarchical import", () => {
  it("imports the downloadable CSV twice without duplicating the hierarchy", async () => {
    const csv = await readFile(new URL("../../public/syllabus-template.csv", import.meta.url), "utf8");
    const rawRows = await readSpreadsheet(new File([csv], "syllabus-template.csv"));

    expect(Object.keys(rawRows[0])).toEqual(["chapter no", "chapter name", "topics", "subtopics"]);
    const parsed = parseSyllabusImportRows(rawRows, 8);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      chapterName: "Foundations",
      chapterPosition: 1,
      topicName: "Core Principles",
      topicDescription: null,
      estimatedMinutes: 45,
      weight: 1,
      subtopicName: "Basic Terminology",
      subtopicMinutes: 15,
    });
    expect(parsed[2].subtopicName).toBeNull();
    expect(parsed[3]).toMatchObject({ chapterPosition: 2, chapterName: "Advanced Concepts", topicName: "Laws & Formulas" });
    const command = { operation: "import-syllabus", syllabusId: SYL_ID, rows: parsed } as const;
    expect(parseCommand(command).success).toBe(true);
    const initial = { syllabi: [{ id: SYL_ID }] };
    const result = applyDemo(applyDemo(initial, command), command);
    expect(result.chapters).toHaveLength(2);
    expect(result.topics).toHaveLength(3);
    expect(result.subtopics).toHaveLength(2);
    expect(result.subtopics.every(row => row.topic_id === result.topics[0].id)).toBe(true);
  });

  it("parses legacy chapter-only rows", () => {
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

  it("allows importing more than 300 syllabus, chapter, and student rows", () => {
    const largeSyllabusRaw = Array.from({ length: 650 }, (_, idx) => ({
      "chapter no": String(Math.floor(idx / 5) + 1),
      "chapter name": `Chapter ${Math.floor(idx / 5) + 1}`,
      topics: `Topic ${(idx % 5) + 1}`,
      subtopics: `Subtopic ${idx + 1}`,
    }));
    const syllabusParsed = parseSyllabusImportRows(largeSyllabusRaw);
    expect(syllabusParsed).toHaveLength(650);

    const syllabusCmd = parseCommand({
      operation: "import-syllabus",
      syllabusId: SYL_ID,
      rows: syllabusParsed,
    });
    expect(syllabusCmd.success).toBe(true);

    const chapterRows = Array.from({ length: 450 }, (_, idx) => ({ name: `Chapter ${idx + 1}` }));
    expect(parseChapterImportRows(chapterRows)).toHaveLength(450);

    const studentRows = Array.from({ length: 500 }, (_, idx) => ({ name: `Student ${idx + 1}` }));
    const studentCmd = parseCommand({
      operation: "import",
      module: "students",
      rows: studentRows,
    });
    expect(studentCmd.success).toBe(true);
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
