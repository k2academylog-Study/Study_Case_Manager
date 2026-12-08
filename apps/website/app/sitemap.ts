import type { MetadataRoute } from "next";
import { publicSitemap } from "@/lib/seo";

export const dynamic = "force-dynamic";
export default function sitemap(): MetadataRoute.Sitemap { return publicSitemap(); }
