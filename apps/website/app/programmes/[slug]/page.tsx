import { PageText } from "@/components/page-content";
import "@/components/course-spacing.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { programmeCopy } from "@/lib/programme-copy";
import { ProgrammeLearning } from "@/components/programme-guide";
import { programmes } from "@/lib/programmes";
import { websiteMetadata } from "@/lib/seo";
import { Photo } from "@/components/photography";
import { ArrowUpRight, BookOpen, Compass, ClipboardCheck } from "lucide-react";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const programme = programmes.find(p => p.slug === slug);
  if (!programme) return { title: "Programme not found", robots: { index: false, follow: false } };
  return websiteMetadata(`/programmes/${programme.slug}`, { title: programme.name, description: programme.description });
}
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const programme = programmes.find(p => p.slug === slug);
  if (!programme) notFound();
  const detail = programmeCopy[slug];
  return <div className="course-page"><section className="course-opening"><div className="container"><div><Link href="/programmes" className="course-back"><PageText field="route-programmes--slug-.Page.1qnb31j" fallback="All programmes" /></Link><p className="eyebrow"><PageText scope={"course." + slug} fallback={programme.category} /></p><h1><PageText scope={"course." + slug} fallback={programme.name} /></h1><p className="course-description"><PageText scope={"course." + slug} fallback={programme.description} /></p><Link href={`/admissions?programme=${programme.slug}`} className="button red"><PageText field="route-programmes--slug-.Page.atdkn7" fallback="Enquire about this programme" /> <ArrowUpRight size={18} /></Link></div><div className="course-visual"><Photo contentKey={`course.${slug}.hero`} name={slug === "foundation" ? "learning" : slug === "jee" ? "books" : "study"} alt={`Sample educational photograph for ${programme.name}`} priority /><div className="course-subject-ticket"><BookOpen size={20} /><span><PageText scope={"course." + slug} fallback={programme.subjects} /></span></div></div></div></section><section className="container section detail-layout"><div className="editorial-copy"><p className="eyebrow"><PageText field="route-programmes--slug-.Page.r83upy" fallback="MAKE UNDERSTANDING YOUR STARTING POINT" /></p><h2><PageText field="route-programmes--slug-.Page.1n79dtg" fallback="A clear direction" /><br /><em><PageText field="route-programmes--slug-.Page.b1qe4" fallback="for learning." /></em></h2><p><PageText scope={"course." + slug} fallback={detail.overview} /></p><div className="learning-pillars">{[[BookOpen, "Conceptual learning"], [Compass, "Guided practice"], [ClipboardCheck, "Regular review"]].map(([Icon, title]) => { const Glyph = Icon as typeof BookOpen; return <div key={String(title)}><Glyph size={23} /><span><PageText scope="catalogue.learning" fallback={String(title)} /></span></div>; })}</div><ProgrammeLearning slug={slug} content={detail} /><Photo contentKey="route-programmes--slug-.Page.image-1" name="classroom" alt="Sample photograph showing a classroom lesson" className="detail-photo" /></div><aside className="programme-sidebar"><p className="eyebrow"><PageText field="route-programmes--slug-.Page.14putnu" fallback="YOUR PROGRAMME AT A GLANCE" /></p><h3><PageText field="route-programmes--slug-.Page.ld587f" fallback="Subject focus" /></h3><p><PageText scope={"course." + slug} fallback={programme.subjects} /></p><hr /><h3><PageText field="route-programmes--slug-.Page.1jlzdng" fallback="Plan your next step" /></h3><p><PageText field="route-programmes--slug-.Page.t81sc" fallback="Contact the academy to confirm eligibility, current batches, timings, materials and fees." /></p><Link href={`/admissions?programme=${programme.slug}`} className="button red"><PageText field="route-programmes--slug-.Page.n3ds7n" fallback="Start an enquiry" /> <ArrowUpRight size={18} /></Link><Link href="/programmes" className="text-link"><PageText field="route-programmes--slug-.Page.b8n4bl" fallback="Explore other programmes" /></Link></aside></section></div>;
}
