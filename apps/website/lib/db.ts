import "server-only";
import { Pool } from "pg";
import { getRequestPgStore, isCloudflareWorkersRuntime } from "./pg-request-scope";

const cache = globalThis as typeof globalThis & { k2WebsitePool?: Pool };

function sanitizeDbLog(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_DATABASE_URL]").slice(0, 500);
}

function createWebsitePool(connectionString: string, max: number, idleTimeoutMillis: number): Pool {
  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis,
    statement_timeout: 10000,
    allowExitOnIdle: true,
  });
  pool.on?.("error", err => {
    const safeMsg = sanitizeDbLog(err);
    if ((pool as Pool & { __closing?: boolean }).__closing && safeMsg.includes("socket has been closed")) return;
    console.error("[website-db] Idle client error:", safeMsg);
  });
  return pool;
}

export function database() {
  if (!process.env.DATABASE_URL) throw new Error("Website database is not configured.");
  const url = new URL(process.env.DATABASE_URL);
  // Keep certificate verification enabled, including in local development.
  url.searchParams.set("sslmode", "verify-full");
  const connectionString = url.toString();

  // Cloudflare Workers binds cloudflare:sockets TCP/TLS handles to the active request's IoContext;
  // reusing a globalThis Pool across requests causes workerd to cancel hung requests on warm isolates.
  if (isCloudflareWorkersRuntime()) {
    const store = getRequestPgStore();
    if (store) {
      let pool = store.pools.get(connectionString) as Pool | undefined;
      if (!pool) {
        pool = createWebsitePool(connectionString, 3, 10000);
        store.pools.set(connectionString, pool);
      }
      return pool;
    }
    return createWebsitePool(connectionString, 2, 100);
  }

  if (!cache.k2WebsitePool) {
    cache.k2WebsitePool = createWebsitePool(connectionString, 3, 10000);
  }
  return cache.k2WebsitePool;
}
