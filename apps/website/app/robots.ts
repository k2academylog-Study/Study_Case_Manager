import type { MetadataRoute } from "next";
import { websiteOrigin } from "@/lib/website-origin";

export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/account", "/auth/", "/api/", "/scm"] },
    sitemap: new URL("/sitemap.xml", websiteOrigin()).href,
  };
}
