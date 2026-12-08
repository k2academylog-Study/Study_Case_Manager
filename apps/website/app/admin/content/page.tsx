import Link from "next/link";
import { ArrowUpRight, FileText } from "lucide-react";
import { requireAdmin } from "@/lib/website-auth";
import { websitePages, pageFields } from "@/lib/page-content";
import { AdminShell } from "@/components/admin-shell";
import "@/components/admin-pages.css";

export default async function Page() {
  const admin = await requireAdmin();
  return <AdminShell section="content" username={admin.username}><div><header className="ad-page-header"><div><h1>Content Pages</h1><p>Choose a page to edit its text, photographs and captions.</p></div></header><div className="ad-content-grid">{websitePages.map(page => <Link className="ad-panel ad-content-card" key={page.id} href={`/admin/editor?page=${encodeURIComponent(page.id)}`}><span className="ad-content-icon"><FileText size={22} /></span><div><h2>{page.name}</h2><p>{page.id === "shared" ? "Shared website identity and navigation" : page.id}</p><small>{page.id === "/" ? "Home sections, images and top scorers" : `${pageFields(page.id).length} editable text and image fields`}</small></div><ArrowUpRight size={18} /></Link>)}</div></div></AdminShell>;
}
