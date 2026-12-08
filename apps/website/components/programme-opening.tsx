import { PageText } from "@/components/page-content";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Atom, BookOpen, Compass, GraduationCap, HeartPulse, Lightbulb, Orbit } from "lucide-react";
import { programmes } from "@/lib/programmes";
import { Photo } from "./photography";
import "./programme-opening.css";

const pathwayIcons = [BookOpen, GraduationCap, Atom, Orbit, HeartPulse, Lightbulb];

export function ProgrammeOpening() {
  return <section className="programme-opening" aria-labelledby="programme-opening-title">
    <div className="container">
      <div className="programme-opening-grid">
        <div className="programme-opening-copy"><p className="eyebrow"><span aria-hidden="true" /><PageText field="programme-opening.ProgrammeOpening.tjgbut" fallback="ACADEMIC PROGRAMMES" /></p><h1 id="programme-opening-title"><PageText field="programme-opening.ProgrammeOpening.1ybgcue" fallback="Different ambitions." /><br /><em><PageText field="programme-opening.ProgrammeOpening.16mj0ef" fallback="Your next step." /></em></h1><p className="programme-opening-description"><PageText field="programme-opening.ProgrammeOpening.f10ics" fallback="From strong foundations to focused entrance preparation. Explore your options and discuss the right starting point with the academy." /></p><div className="programme-opening-actions"><a className="button red" href="#programme-directory"><PageText field="programme-opening.ProgrammeOpening.18h75pb" fallback="Explore programmes" /><ArrowDown size={17} /></a><Link className="text-link" href="/admissions"><PageText field="programme-opening.ProgrammeOpening.1stt0sg" fallback="Discuss your goals" /><ArrowUpRight size={17} /></Link></div></div>
        <div className="programme-opening-visual"><span className="programme-opening-halo" aria-hidden="true" /><Photo contentKey="programme-opening.ProgrammeOpening.image-1" name="study" alt="Sample photograph of study notes and learning materials" credit="Sample photography | Unsplash" className="programme-opening-photo" priority /><Photo contentKey="programme-opening.ProgrammeOpening.image-2" name="classroom" alt="Sample photograph of classroom learning" credit="" className="programme-opening-inset" /><div className="programme-opening-ticket"><Compass size={24} strokeWidth={1.4} /><div><span><PageText field="programme-opening.ProgrammeOpening.y9nih0" fallback="FIND YOUR DIRECTION" /></span><strong><PageText field="programme-opening.ProgrammeOpening.1rt42tp" fallback="Learn with purpose." /></strong></div></div><span className="programme-opening-photo-accent" aria-hidden="true" /></div>
      </div>
      <nav className="programme-pathways" aria-label="Choose a programme"><div className="programme-pathways-heading"><strong><PageText field="programme-opening.ProgrammeOpening.15rte81" fallback="Choose your pathway" /></strong><span><PageText field="programme-opening.ProgrammeOpening.6lshzc" fallback="SCHOOL · ENTRANCE · FOUNDATION" /></span></div><div className="programme-pathway-links">{programmes.map((programme, index) => {
        const Icon = pathwayIcons[index];
        return <a href={`#programme-${programme.slug}`} key={programme.slug}><span className="programme-pathway-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.5} /></span><span><PageText scope="programme.names" fallback={programme.slug === "foundation" ? "Foundation" : programme.name} /></span><ArrowUpRight size={14} aria-hidden="true" /></a>;
      })}</div></nav>
    </div>
  </section>;
}
