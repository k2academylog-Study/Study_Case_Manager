import { notFound } from "next/navigation";
import EditorialPage from "@/app/[page]/page";
import ProgrammeDirectory from "@/app/programmes/page";
import ProgrammePage from "@/app/programmes/[slug]/page";
import { AchievementsContent } from "@/components/achievements-page";
import Faculty from "@/app/faculty/page";
import Results from "@/app/result/page";
import Gallery from "@/app/gallery/page";
import Admissions from "@/app/admissions/page";
import Contact from "@/app/contact/page";
import { LandingContent } from "@/components/landing-content";
import { websitePages } from "./page-content";
import type { HomeContent } from "./home-content";

export async function renderPagePreview(path: string, content: HomeContent) {
  if (!websitePages.some(page => page.id === path && path !== "shared")) notFound();
  if (path === "/") return <LandingContent content={content} />;
  if (["/about", "/why-choose-us", "/our-approach"].includes(path)) return EditorialPage({ params: Promise.resolve({ page: path.slice(1) }) });
  if (path === "/programmes") return <ProgrammeDirectory />;
  if (path.startsWith("/programmes/")) return ProgrammePage({ params: Promise.resolve({ slug: path.slice("/programmes/".length) }) });
  if (path === "/faculty") return <Faculty />;
  if (path === "/result") return <Results />;
  if (path === "/gallery") return <Gallery />;
  if (path === "/contact") return <Contact />;
  if (path === "/admissions") return Admissions({ searchParams: Promise.resolve({}) });
  if (path === "/achievements") return <AchievementsContent content={content} />;
  notFound();
}
