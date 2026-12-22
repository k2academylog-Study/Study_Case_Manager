import { z } from "zod";
import type { PinQueryPool } from "./guidance-pin";

export const guidanceReadReceiptItemSchema = z.object({
  reportId: z.uuid(),
  version: z.string().max(120),
});

export const guidanceReadReceiptSchema = z.array(guidanceReadReceiptItemSchema).min(1).max(500);

export type GuidanceReadReceiptInput = z.infer<typeof guidanceReadReceiptItemSchema>;

export function guidanceReportVersion(row: Record<string, unknown>): string {
  if (row.version != null && String(row.version) !== "") return String(row.version);
  if (row.updated_at != null && String(row.updated_at) !== "") return String(row.updated_at);
  if (row.shared_at != null && String(row.shared_at) !== "") return String(row.shared_at);
  return `${String(row.status ?? "")}:${String(row.report_date ?? "")}`;
}

export function guidanceReportToken(id: unknown, version: unknown): string {
  return `${String(id ?? "")}:${String(version ?? "")}`;
}

export function countUnreadGuidanceReports(
  inbox: Array<Record<string, unknown>>,
  readTokens: Set<string>,
): number {
  const unseen = new Set<string>();
  for (const row of inbox) {
    if (!row.id) continue;
    const token = guidanceReportToken(row.id, guidanceReportVersion(row));
    if (!readTokens.has(token)) unseen.add(String(row.id));
  }
  return unseen.size;
}

export async function ensureGuidanceReadReceiptsTable(pool: PinQueryPool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.guidance_report_read_receipts (
      institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
      user_id uuid NOT NULL,
      report_id uuid NOT NULL,
      seen_version text NOT NULL,
      read_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (institution_id, user_id, report_id)
    );
  `);
}

export async function readGuidanceReceiptTokens(
  pool: PinQueryPool,
  params: { institutionId: string; userId: string },
): Promise<Array<{ id: string; version: string }>> {
  await ensureGuidanceReadReceiptsTable(pool);
  const res = await pool.query<{ report_id: string; seen_version: string }>(
    `SELECT report_id::text AS report_id, seen_version
       FROM public.guidance_report_read_receipts
      WHERE institution_id = $1 AND user_id = $2`,
    [params.institutionId, params.userId],
  );
  return res.rows.map(row => ({
    id: String(row.report_id),
    version: String(row.seen_version ?? ""),
  }));
}

export async function markGuidanceReportsSeenInDb(
  pool: PinQueryPool,
  params: { institutionId: string; userId: string; items: GuidanceReadReceiptInput[] },
): Promise<string[]> {
  if (!params.items.length) return [];
  await ensureGuidanceReadReceiptsTable(pool);

  const deduped = new Map<string, string>();
  for (const item of params.items) {
    deduped.set(item.reportId, item.version);
  }
  const reportIds = [...deduped.keys()];
  const versions = reportIds.map(id => deduped.get(id) ?? "");

  await pool.query(
    `INSERT INTO public.guidance_report_read_receipts (institution_id, user_id, report_id, seen_version, read_at)
     SELECT $1, $2, r_id, r_ver, now()
       FROM unnest($3::uuid[], $4::text[]) AS t(r_id, r_ver)
     ON CONFLICT (institution_id, user_id, report_id) DO UPDATE
       SET seen_version = EXCLUDED.seen_version,
           read_at = now()`,
    [params.institutionId, params.userId, reportIds, versions],
  );

  return reportIds.map(id => guidanceReportToken(id, deduped.get(id) ?? ""));
}
