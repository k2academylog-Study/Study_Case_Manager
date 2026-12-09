import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "../../lib/db";
import { closeRequestPgStore, runWithRequestPgScope } from "../../lib/pg-request-scope";

const createdPools: Array<{
  options: Record<string, unknown>;
  ended: boolean;
  end: ReturnType<typeof vi.fn>;
  query: ReturnType<typeof vi.fn>;
}> = [];

vi.mock("server-only", () => ({}));
vi.mock("pg", async importOriginal => {
  const actual = await importOriginal<typeof import("pg")>();
  return {
    ...actual,
    Pool: class MockWebsitePool {
      options: Record<string, unknown>;
      ended = false;
      query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
      end = vi.fn(async () => {
        this.ended = true;
      });
      on = vi.fn();

      constructor(options: Record<string, unknown>) {
        this.options = options;
        createdPools.push(this);
      }
    },
  };
});

describe("Website Cloudflare Workers PostgreSQL request scoping", () => {
  beforeEach(() => {
    createdPools.length = 0;
    const g = globalThis as { k2WebsitePool?: unknown };
    delete g.k2WebsitePool;
    vi.stubEnv("DATABASE_URL", "postgresql://user:secret@ep-demo.us-east-2.aws.neon.tech/neondb");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("creates request-scoped TLS-verified pools in Workers runtime and closes them on request completion", async () => {
    vi.stubGlobal("WebSocketPair", function MockWebSocketPair() {});

    const req1 = runWithRequestPgScope(async () => {
      const a = database();
      const b = database();
      expect(a).toBe(b);
      return a;
    });
    const pool1 = await req1.promise;
    await closeRequestPgStore(req1.store);

    const req2 = runWithRequestPgScope(async () => database());
    const pool2 = await req2.promise;
    await closeRequestPgStore(req2.store);

    expect(createdPools).toHaveLength(2);
    expect(pool1).not.toBe(pool2);
    expect(String(createdPools[0].options.connectionString)).toContain("sslmode=verify-full");
    expect(createdPools[0].ended).toBe(true);
    expect(createdPools[1].ended).toBe(true);
  });
});
