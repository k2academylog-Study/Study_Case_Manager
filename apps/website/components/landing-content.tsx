import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Compass, Sparkles } from "lucide-react";
import type { HomeContent } from "@/lib/home-content";
import { Photo } from "./photography";
import { HomeSlideshow } from "./home-slideshow";
import { ProgrammeRibbon, TopScorers } from "./achievements";
import { ProgrammeCard } from "./programme-card";
import { AcademyIntroduction } from "./academy-introduction";
import { LearningJourney } from "./learning-journey";
import "./home-spacing.css";
function Heading({ fields }: { fields: Record<string, string> }) { return <h2>{fields.title}<br /><em>{fields.highlight}</em></h2>; }
function SectionLink({ fields, button = false }: { fields: Record<string, string>; button?: boolean }) { return <Link className={button ? "button red" : "text-link"} href={fields.linkHref}>{fields.linkLabel}<ArrowUpRight size={18} /></Link>; }
export function LandingContent({ content }: { content: HomeContent }) {
  return <div className="home-page">{content.sections.filter(s => s.enabled).map(section => {
    const f = section.fields, items = section.items;
    switch (section.id) {
      case "hero": return <div key={section.id}><HomeSlideshow fields={f} extraSlides={items} tagline={content.site.tagline} /><ProgrammeRibbon /></div>;
      case "achievements": return <TopScorers key={section.id} section={section} />;
      case "introduction": return <AcademyIntroduction key={section.id} section={section} />;
      case "editorial": return <section className="editorial-band" key={section.id}><div className="container editorial-split"><Photo src={f.photo} alt={f.photoAlt} credit={f.photoCredit} className="editorial-photo" /><div className="editorial-copy"><p className="eyebrow">{f.eyebrow}</p><Heading fields={f} /><p>{f.description}</p><SectionLink fields={f} /></div></div></section>;
      case "programmes": return <section className="programmes-section section" key={section.id}><div className="container"><div className="section-heading"><div><p className="eyebrow">{f.eyebrow}</p><Heading fields={f} /></div><SectionLink fields={f} /></div><div className="programme-grid">{items.map((item, i) => <ProgrammeCard key={i} index={i} href={item.href} title={item.title} label={item.label} description={item.body} photo={item.photo} photoAlt={item.photoAlt} photoCredit={item.photoCredit} photoPosition={item.photoPosition} />)}</div></div></section>;
      case "technology": return <section className="technology section" key={section.id}><div className="container tech-grid"><div><p className="eyebrow light"><Sparkles size={15} />{f.eyebrow}</p><Heading fields={f} /><p>{f.description}</p><Link className="button white" href={f.linkHref}>{f.linkLabel}<ArrowUpRight size={18} /></Link></div><div className="support-model"><div className="support-centre"><strong>{f.panelLabel}</strong></div>{items.map((item, i) => <div className="support-row" key={i}><span>{String(i + 1).padStart(2, "0")}</span><div><h3>{item.title}</h3><p>{item.body}</p></div><Check size={18} /></div>)}<small>{f.note}</small></div></div></section>;
      case "journey": return <LearningJourney key={section.id} section={section} />;
      case "discover": return <section className="container section discover-pages" key={section.id}><div className="section-heading"><div><p className="eyebrow">{f.eyebrow}</p><Heading fields={f} /></div></div><div className="discovery-grid">{items.map((item, i) => <Link href={item.href} className="discovery-card" key={i}><Photo src={item.photo} alt={item.photoAlt} credit={item.photoCredit} /><div><span>{item.label}</span><h3>{item.title}</h3><ArrowUpRight size={25} /></div></Link>)}</div></section>;
      case "cta": return <section className="admission-banner" key={section.id} style={{ backgroundImage: `linear-gradient(90deg,#0047abf5,#00245ecf),url('${f.background}')` } as CSSProperties}><div className="container"><div><p className="eyebrow light">{f.eyebrow}</p><Heading fields={f} /></div><SectionLink fields={f} button /></div>{f.backgroundCredit && <span className="background-credit">{f.backgroundCredit}</span>}</section>;
    }
  })}</div>;
}
