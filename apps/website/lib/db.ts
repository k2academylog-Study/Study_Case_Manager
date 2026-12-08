import "server-only";
import { Pool } from "pg";

const cache = globalThis as typeof globalThis & { k2WebsitePool?: Pool };
export function database() {
  if (!process.env.DATABASE_URL) throw new Error("Website database is not configured.");
  if (!cache.k2WebsitePool) {
    const url = new URL(process.env.DATABASE_URL);
    // Keep certificate verification enabled, including in local development.
    url.searchParams.set("sslmode", "verify-full");
    cache.k2WebsitePool = new Pool({ connectionString: url.toString(), max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000, statement_timeout: 10000 });
  }
  return cache.k2WebsitePool;
}
