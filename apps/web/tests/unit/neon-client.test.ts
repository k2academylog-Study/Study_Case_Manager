import { afterEach, expect, it, vi } from "vitest";
import { NeonDataClient } from "../../lib/neon-client";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("pg", async importOriginal => ({
  ...await importOriginal<typeof import("pg")>(),
  Pool: class {
    query = query;
  },
}));

afterEach(() => vi.unstubAllEnvs());

it("passes both populated and empty guidance share lists as JSONB", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/rpc_test");
  query.mockImplementation(async (sql: string) => {
    if (sql.includes("pg_catalog.pg_proc")) {
      return {
        rows: [{
          proretset: false,
          rettype: "void",
          arg_names: ["p_report", "p_shares"],
          arg_types: sql.includes("t.typname::text") ? ["jsonb", "jsonb"] : "{jsonb,jsonb}",
        }],
      };
    }
    return { rows: [{ result: null }], rowCount: 1 };
  });

  const client = new NeonDataClient({ asService: true });
  const report = { report_title: "Guidance report", approved_report_content: { guidance_summary: "Weekly review" } };
  const shares = [{ recipient_type: "admin", approved_fields: { guidance_content: true } }];
  for (const recipients of [shares, []]) {
    const result = await client.rpc("save_psychology_guidance", { p_report: report, p_shares: recipients });
    expect(result.error).toBeNull();
    expect(query).toHaveBeenLastCalledWith(
      'SELECT public."save_psychology_guidance"("p_report" => $1::jsonb, "p_shares" => $2::jsonb) AS result',
      [JSON.stringify(report), JSON.stringify(recipients)],
    );
  }
});
