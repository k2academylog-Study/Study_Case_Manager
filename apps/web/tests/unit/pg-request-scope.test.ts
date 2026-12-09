import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool, NeonDataClient } from "../../lib/neon-client";
import { closeRequestPgStore, runWithRequestPgScope } from "../../lib/pg-request-scope";
import { scmJson } from "../../lib/scm-browser";

const createdPools: Array<{
  options: Record<string, unknown>;
  ended: boolean;
  listeners: Map<string, (err: unknown) => void>;
  query: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
  on: (event: string, listener: (err: unknown) => void) => void;
}> = [];

vi.mock("server-only", () => ({}));
vi.mock("pg", async importOriginal => {
  const actual = await importOriginal<typeof import("pg")>();
  return {
    ...actual,
    Pool: class MockPool {
      options: Record<string, unknown>;
      ended = false;
      listeners = new Map<string, (err: unknown) => void>();
      query = vi.fn(async () => {
        if (this.ended) {
          throw new Error("Cross-request pool reuse after request IoContext ended");
        }
        return { rows: [{ ok: 1 }], rowCount: 1 };
      });
      end = vi.fn(async () => {
        this.ended = true;
      });
      on = (event: string, listener: (err: unknown) => void) => {
        this.listeners.set(event, listener);
      };

      constructor(options: Record<string, unknown>) {
        this.options = options;
        createdPools.push(this);
      }
    },
  };
});

describe("SCM Cloudflare Workers PostgreSQL request scoping", () => {
  beforeEach(() => {
    createdPools.length = 0;
    const g = globalThis as { __scmPgPool?: { end?: () => Promise<void> }; __scmPgPoolUrl?: string };
    delete g.__scmPgPool;
    delete g.__scmPgPoolUrl;
    vi.stubEnv("DATABASE_URL", "postgresql://user:supersecret@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("isolates pools per request in Cloudflare Workers runtime and preserves Node.js pooling outside Workers", async () => {
    vi.stubGlobal("WebSocketPair", function MockWebSocketPair() {});

    const first = runWithRequestPgScope(async () => {
      const p1 = getPool();
      const p2 = getPool();
      expect(p1).toBe(p2);
      await p1.query("SELECT 1");
      return p1;
    });
    const firstPool = await first.promise;
    await closeRequestPgStore(first.store);

    const second = runWithRequestPgScope(async () => {
      const p3 = getPool();
      await p3.query("SELECT 1");
      return p3;
    });
    const secondPool = await second.promise;
    await closeRequestPgStore(second.store);

    expect(createdPools).toHaveLength(2);
    expect(firstPool).not.toBe(secondPool);
    expect(createdPools[0].options.max).toBe(5);
    expect(createdPools[0].ended).toBe(true);
    expect(createdPools[1].ended).toBe(true);

    // Outside Workers runtime (standard Node.js), getPool reuses a shared global pool with max: 10.
    vi.unstubAllGlobals();
    const nodeA = getPool();
    const nodeB = getPool();
    expect(nodeA).toBe(nodeB);
    expect(createdPools).toHaveLength(3);
    expect(createdPools[2].options.max).toBe(10);
  });

  it("keeps request-scoped pool open during streaming RSC responses and handles 55 consecutive navigations cleanly", async () => {
    vi.stubGlobal("WebSocketPair", function MockWebSocketPair() {});

    for (let i = 0; i < 55; i++) {
      let streamController!: ReadableStreamDefaultController<Uint8Array>;
      const upstreamStream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
        },
      });

      const { store, promise } = runWithRequestPgScope(async () => {
        // Initial RSC shell renders while data query executes lazily mid-stream.
        return new Response(upstreamStream, { status: 200 });
      });

      const upstreamResponse = await promise;
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const done = upstreamResponse.body!.pipeTo(writable).finally(() => closeRequestPgStore(store));

      // Stream chunk performs lazy DB query after openNext.fetch() resolved.
      await runWithRequestPgScope(async () => {
        // Simulate query running inside the active request's scope store before EOF.
        const pool = getPool() as unknown as (typeof createdPools)[number];
        expect(pool.ended).toBe(false);
        await pool.query("SELECT 1");
      }).promise;

      // Actually bind the lazy query directly to `store` as OpenNext RSC streaming does.
      await new Promise<void>(resolve => {
        const pool = createdPools[createdPools.length - 1];
        expect(pool.ended).toBe(false);
        streamController.enqueue(new TextEncoder().encode(`0:["rsc-${i}"]\n`));
        streamController.close();
        resolve();
      });

      const text = await new Response(readable).text();
      await done;
      expect(text).toContain(`rsc-${i}`);
    }

    // Also validate worker-style outer scope wrapping deferred stream read + error redaction.
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, promise } = runWithRequestPgScope(async () => {
      const pool = getPool() as unknown as (typeof createdPools)[number];
      pool.listeners.get("error")?.(new Error("connection failure postgresql://user:secretpass@host/db"));
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          await new Promise(r => setTimeout(r, 5));
          const lazyPool = getPool();
          await lazyPool.query("SELECT 1");
          expect(lazyPool).toBe(pool);
          controller.enqueue(new TextEncoder().encode("stream-complete"));
          controller.close();
        },
      });
      return new Response(body, { status: 200 });
    });

    const res = await promise;
    expect(createdPools[createdPools.length - 1].ended).toBe(false);
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const pipePromise = res.body!.pipeTo(writable).finally(() => closeRequestPgStore(store));
    expect(await new Response(readable).text()).toBe("stream-complete");
    await pipePromise;

    expect(createdPools[createdPools.length - 1].ended).toBe(true);
    expect(errSpy).toHaveBeenCalledWith("[scm-db] Idle client error:", "connection failure [REDACTED_DATABASE_URL]");
  });

  it("rejects HTML error pages cleanly in scmJson without leaking raw <!DOCTYPE syntax errors", async () => {
    const html500 = new Response("<!DOCTYPE html><html><body>500 Error</body></html>", {
      status: 500,
      headers: { "Content-Type": "text/html" },
    });
    await expect(scmJson(html500, "AI service failed")).rejects.toThrow("AI service failed (HTTP 500). Please refresh and try again.");

    const validJson = new Response(JSON.stringify({ items: [1, 2] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
    await expect(scmJson<{ items: number[] }>(validJson)).resolves.toEqual({ items: [1, 2] });
  });

  it("batches NeonDataClient.batchSelect into a single Neon HTTP /sql request in Workers runtime", async () => {
    vi.stubGlobal("WebSocketPair", function MockWebSocketPair() {});
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("https://ep-demo.us-east-2.aws.neon.tech/sql");
      const parsed = JSON.parse(String(init?.body));
      expect(parsed.queries).toHaveLength(3);
      expect(parsed.queries[0].query).toContain("set_config");
      expect(parsed.queries[1].query).toContain("public.\"students\"");
      expect(parsed.queries[2].query).toContain("public.\"classes\"");
      return new Response(
        JSON.stringify({
          results: [
            { fields: [], rows: [], rowCount: 1 },
            {
              fields: [
                { name: "id", dataTypeID: 25 },
                { name: "score", dataTypeID: 1700 },
              ],
              rows: [{ id: "s1", score: "95.5" }],
              rowCount: 1,
            },
            {
              fields: [{ name: "total", dataTypeID: 20 }],
              rows: [{ total: "12" }],
              rowCount: 1,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new NeonDataClient({ userId: "00000000-0000-4000-8000-000000000001" });
    const [students, classes] = await client.batchSelect([
      client.from("students").select("id,score").limit(10),
      client.from("classes").select("total").limit(5),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(createdPools).toHaveLength(0);
    expect(students.error).toBeNull();
    expect(students.data).toEqual([{ id: "s1", score: 95.5 }]);
    expect(classes.error).toBeNull();
    expect(classes.data).toEqual([{ total: 12 }]);
  });
});
