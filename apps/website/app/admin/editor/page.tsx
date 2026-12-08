import { requireAdmin } from "@/lib/website-auth";
import { homeState } from "@/lib/home-store";
import { database } from "@/lib/db";
import { WebsiteEditor } from "@/components/website-editor";
export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page = "/" } = await searchParams;
  const admin = await requireAdmin();
  const [state, revisions, audit, enquiries, images] = await Promise.all([
    homeState(),
    database().query("SELECT id,version,created_at FROM k2_website.content_revisions ORDER BY created_at DESC LIMIT 15"),
    database().query("SELECT action,detail,created_at FROM k2_website.audit_logs ORDER BY created_at DESC LIMIT 8"),
    database().query("SELECT count(*)::int AS count FROM k2_website.enquiries"),
    database().query("SELECT id FROM k2_website.media_assets ORDER BY created_at DESC LIMIT 100"),
  ]);
  return <WebsiteEditor initialPage={page} initial={state} username={admin.username} enquiryCount={enquiries.rows[0].count} mediaImages={images.rows.map(row => `/api/website/media/${row.id}`)} revisions={revisions.rows.map(row => ({ ...row, created_at: new Date(row.created_at).toISOString() }))} audit={audit.rows.map(row => ({ ...row, created_at: new Date(row.created_at).toISOString() }))} />;
}
