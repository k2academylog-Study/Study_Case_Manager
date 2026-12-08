import { PageText } from "@/components/page-content";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Atom, BookOpen, GraduationCap, HeartPulse, Lightbulb, Orbit, type LucideIcon } from "lucide-react";
import { Photo } from "./photography";
import "./programme-card.css";

const visuals: { src: string; Icon: LucideIcon; credit?: string }[] = [
  { src: "/images/learning.jpg", Icon: BookOpen }, { src: "/images/classroom.jpg", Icon: GraduationCap },
  { src: "/images/study.jpg", Icon: Atom }, { src: "/images/books.jpg", Icon: Orbit },
  { src: "/images/together.jpg", Icon: HeartPulse }, { src: "/images/academy-campus.png", Icon: Lightbulb, credit: "Illustrative image | AI-generated" },
];

export function ProgrammeCard({ title, label, description, href, index, id, photo, photoAlt, photoCredit, photoPosition }: {
  title: string; label: string; description: string; href: string; index: number; id?: string;
  photo?: string; photoAlt?: string; photoCredit?: string; photoPosition?: string;
}) {
  const visual = visuals[index % visuals.length];
  const Icon = visual.Icon;
  return <Link href={href} id={id} className={`programme programme-visual programme-tone-${index % 3}`}>
    <Photo contentKey={id ? `directory.${index}` : undefined} src={photo || visual.src} alt={photoAlt || `${visual.credit ? "Illustrative campus image" : "Sample learning photograph"} for ${title}`} credit={photoCredit ?? visual.credit ?? "Sample photography | Unsplash"} position={photoPosition || "center"} className="programme-visual-photo" />
    <span className="programme-visual-shade" aria-hidden="true" />
    <span className="programme-visual-orbit" aria-hidden="true" />
    <span className="programme-visual-sheen" aria-hidden="true" />
    <div className="programme-visual-content">
      <div className="programme-top"><span>{id ? <PageText scope="programme.names" fallback={label} /> : label}</span><span className="programme-arrow" aria-hidden="true"><ArrowUpRight size={20} /></span></div>
      <div className="programme-visual-symbol" aria-hidden="true"><Icon size={64} strokeWidth={.8} /></div>
      <div className="programme-visual-copy"><span className="programme-visual-rule" aria-hidden="true" /><h3>{id ? <PageText scope="programme.names" fallback={title} /> : title}</h3><p>{id ? <PageText scope="programme.names" fallback={description} /> : description}</p></div>
      <span className="programme-cta"><PageText field="programme-card.ProgrammeCard.11yh99y" fallback="Explore programme" /><ArrowRight size={18} /></span>
    </div>
  </Link>;
}
