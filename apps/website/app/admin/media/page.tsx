import { requireAdmin } from "@/lib/website-auth";
import { database } from "@/lib/db";
import { AdminShell } from "@/components/admin-shell";
import { AdminMedia } from "@/components/admin-media";
export default async function Page() {
  const admin = await requireAdmin();
  const result = await database().query("SELECT id,created_at FROM k2_website.media_assets ORDER BY created_at DESC LIMIT 100");
  return <AdminShell section="media" username={admin.username}><AdminMedia images={result.rows.map(row => ({ id: row.id, created_at: new Date(row.created_at).toISOString() }))} /></AdminShell>;
}
