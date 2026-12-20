import type { Metadata } from "next";
import { WebsiteFooter } from "@/components/website-footer";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./globals.css";
import { WebsiteFrame } from "@/components/website-frame";
import { publishedHome } from "@/lib/home-store";
import { websiteOrigin } from "@/lib/website-origin";
export const dynamic = "force-dynamic";

const baseMetadata: Metadata = {
  title: { default: "K2 Academy | Beyond Coaching. Towards Excellence.", template: "%s | K2 Academy" },
  description: "Academic coaching for CBSE Classes 6–12, JEE and NEET preparation. Discover structured teaching, purposeful practice and personalized guidance at K2 Academy.",
  icons: {
    icon: [{ url: "/icons/k2-icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: "/icons/k2-apple-touch-icon.png",
  },
};
export function generateMetadata(): Metadata {
  return { ...baseMetadata, metadataBase: new URL(websiteOrigin()) };
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { site, pages } = await publishedHome();
  return <html lang="en"><body><WebsiteFrame site={site} pages={pages} footer={<WebsiteFooter site={site} />}>{children}</WebsiteFrame>
  </body></html>;
}
