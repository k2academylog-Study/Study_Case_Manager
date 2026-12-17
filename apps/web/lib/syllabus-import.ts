import crypto from "node:crypto";
import type { PgPoolLike } from "./academic-year-purge";
import type { SyllabusImportRow } from "./spreadsheet";

export class SyllabusImportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface ImportSyllabusParams {
  institutionId: string;
  syllabusId: string;
  rows: Array<{
    chapterName: string;
    chapterPosition: number;
    topicName?: string | null;
    topicDescription?: string | null;
    estimatedMinutes?: number;
    weight?: number;
    subtopicName?: string | null;
    subtopicMinutes?: number;
    subtopicDescription?: string | null;
  }>;
}

export interface ImportSyllabusResult {
  syllabusId: string;
  created: {
    chapters: number;
    topics: number;
    subtopics: number;
  };
}

export async function importSyllabusHierarchy(
  pool: PgPoolLike,
  { institutionId, syllabusId, rows }: ImportSyllabusParams,
): Promise<ImportSyllabusResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const sylRes = await client.query(
      `SELECT id FROM syllabi WHERE id = $1 AND institution_id = $2`,
      [syllabusId, institutionId],
    );
    if (!sylRes.rows[0]) {
      throw new SyllabusImportError("Selected curriculum was not found.", 404);
    }

    const existingChaptersRes = await client.query(
      `SELECT id, name FROM chapters WHERE institution_id = $1 AND syllabus_id = $2`,
      [institutionId, syllabusId],
    );
    const chapterMap = new Map<string, string>();
    const chapterIds: string[] = [];
    for (const row of existingChaptersRes.rows) {
      const id = String(row.id);
      const key = String(row.name ?? "").trim().toLowerCase();
      if (key && !chapterMap.has(key)) chapterMap.set(key, id);
      chapterIds.push(id);
    }

    const topicMap = new Map<string, string>();
    const topicIds: string[] = [];
    if (chapterIds.length > 0) {
      const existingTopicsRes = await client.query(
        `SELECT id, chapter_id, name FROM topics WHERE institution_id = $1 AND chapter_id = ANY($2::uuid[])`,
        [institutionId, chapterIds],
      );
      for (const row of existingTopicsRes.rows) {
        const id = String(row.id);
        const chapterId = String(row.chapter_id);
        const key = `${chapterId}:${String(row.name ?? "").trim().toLowerCase()}`;
        if (!topicMap.has(key)) topicMap.set(key, id);
        topicIds.push(id);
      }
    }

    const subtopicSet = new Set<string>();
    if (topicIds.length > 0) {
      const existingSubsRes = await client.query(
        `SELECT topic_id, name FROM subtopics WHERE institution_id = $1 AND topic_id = ANY($2::uuid[])`,
        [institutionId, topicIds],
      );
      for (const row of existingSubsRes.rows) {
        const key = `${String(row.topic_id)}:${String(row.name ?? "").trim().toLowerCase()}`;
        subtopicSet.add(key);
      }
    }

    let createdChapters = 0;
    let createdTopics = 0;
    let createdSubtopics = 0;

    for (const row of rows as SyllabusImportRow[]) {
      const cleanChapter = row.chapterName.trim();
      const chapterKey = cleanChapter.toLowerCase();
      let chapterId = chapterMap.get(chapterKey);
      if (!chapterId) {
        chapterId = crypto.randomUUID();
        await client.query(
          `INSERT INTO chapters (id, institution_id, syllabus_id, name, position)
           VALUES ($1, $2, $3, $4, $5)`,
          [chapterId, institutionId, syllabusId, cleanChapter, row.chapterPosition],
        );
        chapterMap.set(chapterKey, chapterId);
        createdChapters++;
      }

      const cleanTopic = row.topicName?.trim() || "";
      if (!cleanTopic) continue;

      const topicKey = `${chapterId}:${cleanTopic.toLowerCase()}`;
      let topicId = topicMap.get(topicKey);
      if (!topicId) {
        topicId = crypto.randomUUID();
        await client.query(
          `INSERT INTO topics (id, institution_id, chapter_id, name, description, estimated_minutes, weight)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            topicId,
            institutionId,
            chapterId,
            cleanTopic,
            row.topicDescription?.trim() || null,
            row.estimatedMinutes ?? 45,
            row.weight ?? 1,
          ],
        );
        topicMap.set(topicKey, topicId);
        createdTopics++;
      }

      const cleanSub = row.subtopicName?.trim() || "";
      if (!cleanSub) continue;

      const subKey = `${topicId}:${cleanSub.toLowerCase()}`;
      if (!subtopicSet.has(subKey)) {
        const subId = crypto.randomUUID();
        await client.query(
          `INSERT INTO subtopics (id, institution_id, topic_id, name, description, estimated_minutes, weight)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            subId,
            institutionId,
            topicId,
            cleanSub,
            row.subtopicDescription?.trim() || null,
            row.subtopicMinutes ?? 15,
            1,
          ],
        );
        subtopicSet.add(subKey);
        createdSubtopics++;
      }
    }

    await client.query("COMMIT");
    return {
      syllabusId,
      created: {
        chapters: createdChapters,
        topics: createdTopics,
        subtopics: createdSubtopics,
      },
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw error;
  } finally {
    client.release();
  }
}
