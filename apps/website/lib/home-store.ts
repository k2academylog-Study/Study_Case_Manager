import "server-only";
import { cache } from "react";
import { database } from "./db";
import { homeSchema, type HomeContent } from "./home-content";
export type HomeState = { draft: HomeContent; version: number; published_version: number; updated_at: string; published_at: string };
export const publishedHome = cache(async () => {
  const { rows } = await database().query("SELECT published FROM k2_website.home_content WHERE id='home'");
  if (!rows[0]) throw new Error("Run the website database setup before opening the website.");
  return homeSchema.parse(rows[0].published);
});
export async function homeState(): Promise<HomeState> {
  const { rows } = await database().query("SELECT draft,version,published_version,updated_at,published_at FROM k2_website.home_content WHERE id='home'");
  if (!rows[0]) throw new Error("Website content is not initialized.");
  return { ...rows[0], draft: homeSchema.parse(rows[0].draft), updated_at: new Date(rows[0].updated_at).toISOString(), published_at: new Date(rows[0].published_at).toISOString() };
}
