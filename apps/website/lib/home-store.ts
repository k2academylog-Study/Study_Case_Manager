import "server-only";
import { cache } from "react";
import { database } from "./db";
import { homeSchema, type HomeContent } from "./home-content";
export type HomeState = { draft: HomeContent; version: number; published_version: number; updated_at: string; published_at: string };

const HOME_CACHE_KEY = "https://k2-cache.internal/website-home-published";
const HOME_TTL_MS = 5 * 60 * 1000;
const g = globalThis as typeof globalThis & { __k2PublishedHome?: { value: HomeContent; expiresAt: number } };

async function getEdgeCache(): Promise<Cache | null> {
  try {
    const store = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    return store ?? null;
  } catch {
    return null;
  }
}

export async function invalidatePublishedHomeCache(): Promise<void> {
  g.__k2PublishedHome = undefined;
  const edge = await getEdgeCache();
  if (edge) {
    await edge.delete(HOME_CACHE_KEY).catch(() => false);
  }
}

export const publishedHome = cache(async () => {
  const now = Date.now();
  if (g.__k2PublishedHome && g.__k2PublishedHome.expiresAt > now) {
    return g.__k2PublishedHome.value;
  }

  const edge = await getEdgeCache();
  if (edge) {
    try {
      const hit = await edge.match(HOME_CACHE_KEY);
      if (hit) {
        const parsed = homeSchema.parse(await hit.json());
        g.__k2PublishedHome = { value: parsed, expiresAt: now + HOME_TTL_MS };
        return parsed;
      }
    } catch {}
  }

  const { rows } = await database().query("SELECT published FROM k2_website.home_content WHERE id='home'");
  if (!rows[0]) throw new Error("Run the website database setup before opening the website.");
  const parsed = homeSchema.parse(rows[0].published);
  g.__k2PublishedHome = { value: parsed, expiresAt: now + HOME_TTL_MS };

  if (edge) {
    try {
      await edge.put(
        HOME_CACHE_KEY,
        new Response(JSON.stringify(parsed), {
          headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
        })
      );
    } catch {}
  }
  return parsed;
});

export async function homeState(): Promise<HomeState> {
  const { rows } = await database().query("SELECT draft,version,published_version,updated_at,published_at FROM k2_website.home_content WHERE id='home'");
  if (!rows[0]) throw new Error("Website content is not initialized.");
  return { ...rows[0], draft: homeSchema.parse(rows[0].draft), updated_at: new Date(rows[0].updated_at).toISOString(), published_at: new Date(rows[0].published_at).toISOString() };
}
