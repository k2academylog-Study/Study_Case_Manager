"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { HomeContent } from "@/lib/home-content";
import { PageContentProvider } from "./page-content";
import { Navigation } from "./navigation";
import { MotionEffects } from "./motion-effects";
export function WebsiteFrame({ site, pages, children, footer }: { site: HomeContent["site"]; pages: HomeContent["pages"]; children: ReactNode; footer: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return <>{children}</>;
  return <PageContentProvider pages={pages} pageId={pathname}><a className="skip-link" href="#main">Skip to content</a><Navigation site={site} /><MotionEffects /><main id="main">{children}</main>{footer}</PageContentProvider>;
}
