import Link from "next/link";
import { requireAdmin } from "@/lib/website-auth";
import { homeState } from "@/lib/home-store";
import { PageContentProvider } from "@/components/page-content";
import { renderPagePreview } from "@/lib/page-preview";
import { websitePages } from "@/lib/page-content";
import { Navigation } from "@/components/navigation";
import { WebsiteFooter } from "@/components/website-footer";
export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page = "/" } = await searchParams;
  await requireAdmin(); const state = await homeState();
  const selected = websitePages.find(item => item.id === page && item.id !== "shared");
  const body = await renderPagePreview(page, state.draft);
  return <PageContentProvider preview pages={state.draft.pages} pageId={page}><div className="wa-preview-bar"><strong>Private draft preview | {selected?.name} | Version {state.version}</strong><Link href={`/admin/dashboard?page=${encodeURIComponent(page)}`}>Back to editor</Link><Link href={page} target="_blank" rel="noreferrer">Open published page</Link></div><Navigation site={state.draft.site} /><main id="main" className="wa-preview-content">{body}</main><WebsiteFooter site={state.draft.site} /></PageContentProvider>;
}
