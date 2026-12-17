import { z } from "zod";
import { database } from "@/lib/db";
import { adminSession, fullyAuthenticated } from "@/lib/website-auth";
export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const admin = await adminSession();
  const isAuthedAdmin = fullyAuthenticated(admin);
  const path = `/api/website/media/${id}`;
  const { rows } = await database().query(`SELECT file_data FROM k2_website.media_assets WHERE id=$1 AND ($2::boolean OR EXISTS(
    SELECT 1 FROM k2_website.home_content WHERE id='home' AND jsonb_path_exists(published,'$.** ? (@ == $src)',jsonb_build_object('src',$3::text))))`, [id, isAuthedAdmin, path]);
  if (!rows[0]) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(rows[0].file_data), {
    headers: {
      "Content-Type": "image/webp",
      // Published website media assets are immutable per UUID; draft-only previews remain uncached.
      "Cache-Control": isAuthedAdmin ? "private, no-store" : "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
