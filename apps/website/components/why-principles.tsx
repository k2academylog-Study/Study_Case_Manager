import { PageText } from "@/components/page-content";
import { BookOpen, Target, ChartNoAxesCombined, Compass, HeartHandshake, Users } from "lucide-react";
import "./why-principles.css";

const icons = [BookOpen, Target, ChartNoAxesCombined, Compass, HeartHandshake, Users];

export function WhyPrinciples({ sections }: { sections: [string, string][] }) {
  return <div id="why-principles" className="why-principles">
    {sections.map(([heading, body], index) => {
      const Icon = icons[index % icons.length];
      return <article className="story-row why-principle-card" key={heading}>
        <Icon className="why-principle-watermark" size={112} strokeWidth={1} aria-hidden="true" />
        <div className="why-principle-heading">
          <span className="why-principle-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.6} /></span>
          <h2><PageText scope="copy.why" fallback={heading} /></h2>
        </div>
        <p><PageText scope="copy.why" fallback={body} /></p>
        <div className="why-principle-accent" aria-hidden="true" />
      </article>;
    })}
  </div>;
}
