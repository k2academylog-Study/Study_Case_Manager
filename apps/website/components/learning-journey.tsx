import { PageBackground, BackgroundCredit } from "./page-content";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight, BookOpen, ClipboardCheck, Compass, HeartHandshake, PenLine, Search, TrendingUp } from "lucide-react";
import type { HomeSection } from "@/lib/home-content";
import "./learning-journey.css";

const stepIcons = [Search, BookOpen, PenLine, ClipboardCheck, HeartHandshake, TrendingUp];

export function LearningJourney({ section }: { section: HomeSection }) {
  const f = section.fields;
  return <section id="learning-journey" className="learning-journey section" aria-labelledby="learning-journey-title">
    <PageBackground contentKey="home.journey" className="learning-journey-photo" />
    <div className="container">
      <div className="section-heading learning-journey-heading">
        <div><p className="eyebrow">{f.eyebrow}</p><h2 id="learning-journey-title">{f.title}<br /><em>{f.highlight}</em></h2></div>
        <div className="learning-journey-compass" aria-hidden="true"><span /><Compass size={68} strokeWidth={.9} /><i /><b /></div>
      </div>
      <ol className="learning-journey-steps" role="list">{section.items.map((item, index) => {
        const Icon = stepIcons[index % stepIcons.length];
        return <li className="learning-journey-step" key={index} style={{ "--journey-index": index } as CSSProperties}>
          <div className="learning-journey-node" aria-hidden="true"><Icon size={27} strokeWidth={1.45} /><i /></div>
          <h3>{item.title}</h3><p>{item.body}</p><span className="learning-journey-step-line" aria-hidden="true" />
        </li>;
      })}</ol>
      <div className="learning-journey-bottom"><Link className="learning-journey-link" href={f.linkHref}>{f.linkLabel}<span aria-hidden="true"><ArrowUpRight size={19} /></span></Link><BackgroundCredit contentKey="home.journey" className="learning-journey-credit" fallback="Background: sample photography | Unsplash" /></div>
    </div>
  </section>;
}
