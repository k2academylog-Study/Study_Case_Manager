import "@/components/why-view.css";
import "@/components/why-spacing.css";
import "@/components/about-watermark.css";
import "@/components/about-spacing.css";
import { notFound } from "next/navigation";
import { aboutCopy, whyCopy } from "@/lib/academy-copy";
import { websiteMetadata } from "@/lib/seo";
import { journey } from "@/lib/programmes";
const pages: Record<string, { title: string; eyebrow: string; text: string; sections: [string, string][] }> = {
  about: aboutCopy,
  "our-approach": { title: "A structured approach to every student’s learning.", eyebrow: "THE K2 APPROACH", text: "A thoughtful cycle of understanding, teaching, practice and review helps make academic goals more manageable.", sections: journey as [string, string][] },
  "why-choose-us": whyCopy,
};
export async function generateMetadata({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  if (!pages[page]) return { title: "Page not found", robots: { index: false, follow: false } };
  return websiteMetadata(`/${page}`, { title: pages[page].eyebrow, description: pages[page].text });
}
import { AboutPageContent } from "@/components/about-page";
import { WhyPageContent } from "@/components/why-page";
import { ApproachPageContent } from "@/components/approach-page";
export default async function Page({ params }: { params: Promise<{ page: string }> }) {
const {page}=await params;
if(page==="about")return <AboutPageContent />;
if(page==="why-choose-us")return <WhyPageContent />;
if(page==="our-approach")return <ApproachPageContent />;
notFound();
}
