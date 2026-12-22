import { describe, expect, it } from "vitest";
import {
  countUnreadGuidanceReports,
  guidanceReportToken,
  guidanceReportVersion,
  markGuidanceReportsSeenInDb,
  readGuidanceReceiptTokens,
} from "../../lib/guidance-inbox";
import type { PinQueryPool } from "../../lib/guidance-pin";

function createFakeReceiptPool(): PinQueryPool & { rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return {
    rows,
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      if (sql.includes("CREATE TABLE IF NOT EXISTS")) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (sql.includes("SELECT report_id::text")) {
        const prefix = `${params?.[0]}:${params?.[1]}:`;
        const matched = [...rows.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, seen_version]) => ({
            report_id: key.slice(prefix.length),
            seen_version,
          }));
        return { rows: matched as T[], rowCount: matched.length };
      }
      if (sql.includes("INSERT INTO public.guidance_report_read_receipts")) {
        const institutionId = String(params?.[0] ?? "");
        const userId = String(params?.[1] ?? "");
        const ids = (params?.[2] as string[]) ?? [];
        const versions = (params?.[3] as string[]) ?? [];
        ids.forEach((id, idx) => {
          rows.set(`${institutionId}:${userId}:${id}`, String(versions[idx] ?? ""));
        });
        return { rows: [] as T[], rowCount: ids.length };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

describe("guidance report inbox notifications", () => {
  it("counts newly shared and updated reports separately per user read state", () => {
    const inbox = [
      { id: "rep-1", updated_at: "2026-12-22T10:00:00Z", status: "published" },
      { id: "rep-2", updated_at: "2026-12-22T11:00:00Z", status: "published" },
    ];
    expect(countUnreadGuidanceReports(inbox, new Set())).toBe(2);

    const read = new Set([guidanceReportToken("rep-1", guidanceReportVersion(inbox[0]))]);
    expect(countUnreadGuidanceReports(inbox, read)).toBe(1);

    // Republishing/updating rep-1 bumps its version and makes it unread again
    const updatedInbox = [
      { id: "rep-1", updated_at: "2026-12-22T12:30:00Z", status: "updated" },
      inbox[1],
    ];
    expect(countUnreadGuidanceReports(updatedInbox, read)).toBe(2);
  });

  it("persists and reads user-scoped guidance read receipts", async () => {
    const pool = createFakeReceiptPool();
    const institutionId = "00000000-0000-4000-8000-000000000001";
    const adminUserId = "00000000-0000-4000-8000-000000000010";
    const staffUserId = "00000000-0000-4000-8000-000000000020";

    const tokens = await markGuidanceReportsSeenInDb(pool, {
      institutionId,
      userId: adminUserId,
      items: [{ reportId: "00000000-0000-4000-8000-000000000901", version: "v1" }],
    });
    expect(tokens).toEqual(["00000000-0000-4000-8000-000000000901:v1"]);

    expect(await readGuidanceReceiptTokens(pool, { institutionId, userId: adminUserId })).toEqual([
      { id: "00000000-0000-4000-8000-000000000901", version: "v1" },
    ]);
    // Staff member has independent unread tracking
    expect(await readGuidanceReceiptTokens(pool, { institutionId, userId: staffUserId })).toEqual([]);
  });
});
