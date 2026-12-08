import type { Metadata } from "next";
import { programmes } from "./programmes";
import { websiteOrigin } from "./website-origin";

export const publicWebsitePaths = [
  "/", "/about", "/our-approach", "/why-choose-us", "/programmes", "/faculty",
  "/result", "/achievements", "/gallery", "/admissions", "/contact",
  ...programmes.map(programme => `/programmes/${programme.slug}`),
];

export function websiteMetadata(path: string, fields: { title?: string; description?: string } = {}): Metadata {
  return {
    ...fields,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "K2 Academy", url: path, ...fields },
    twitter: { card: "summary_large_image", ...fields },
  };
}

export function publicSitemap() {
  return publicWebsitePaths.map(path => ({ url: new URL(path, websiteOrigin()).href }));
}
