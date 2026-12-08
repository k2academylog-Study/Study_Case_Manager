import { PageBackground, BackgroundCredit } from "./page-content";
import Link from "next/link";
import { ArrowUpRight, BookOpen, HeartHandshake, Quote, TrendingUp } from "lucide-react";
import type { HomeSection } from "@/lib/home-content";
import "./academy-introduction.css";

const icons = [BookOpen, TrendingUp, HeartHandshake];

export function AcademyIntroduction({ section }: { section: HomeSection }) {
  const f = section.fields;
  return <section id="discover" className="academy-introduction section" aria-labelledby="academy-introduction-title">
    <PageBackground contentKey="home.introduction" className="academy-intro-backdrop" />
    <div className="academy-intro-orb" aria-hidden="true" />
    <div className="container">
      <div className="intro-grid academy-intro-heading">
        <div><p className="eyebrow"><span aria-hidden="true" />{f.eyebrow}</p><h2 id="academy-introduction-title">{f.title}<br /><em>{f.highlight}</em></h2><span className="academy-intro-heading-line" aria-hidden="true" /></div>
        <div className="academy-intro-message"><Quote size={32} strokeWidth={1.3} aria-hidden="true" /><p>{f.description}</p><Link className="academy-intro-link" href={f.linkHref}>{f.linkLabel}<span aria-hidden="true"><ArrowUpRight size={19} /></span></Link></div>
      </div>
      <div className="academy-intro-principles">{section.items.map((item, index) => {
        const Icon = icons[index % icons.length];
        return <article className={`intro-principle intro-principle-tone-${index % 3}`} key={index}>
          <div className="intro-principle-art" aria-hidden="true"><span className="intro-principle-icon"><Icon size={34} strokeWidth={1.4} /></span><svg className="intro-principle-path" viewBox="0 0 260 110" fill="none"><path d="M-15 93C35 93 35 36 85 36S140 99 190 59S235 17 275 17" /><circle cx="85" cy="36" r="4" /><circle cx="190" cy="59" r="4" /></svg><span className="intro-principle-ring" /></div>
          <div className="intro-principle-body"><h3>{item.title}</h3><p>{item.body}</p><span className="intro-principle-rule" aria-hidden="true" /></div>
        </article>;
      })}</div>
      <BackgroundCredit contentKey="home.introduction" className="academy-intro-credit" fallback="Background: sample photography | Unsplash" />
    </div>
  </section>;
}
