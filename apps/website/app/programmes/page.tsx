import { PageText } from "@/components/page-content";
import "@/components/programmes-spacing.css";
import { websiteMetadata } from "@/lib/seo";
import { programmes } from "@/lib/programmes";
import { ProgrammeGuide } from "@/components/programme-guide";
import { ProgrammeCard } from "@/components/programme-card";
import { ProgrammeOpening } from "@/components/programme-opening";
export const metadata = websiteMetadata("/programmes", { title: "Programmes" });
export default function Page() {
  return <div className="programmes-page"><ProgrammeOpening /><section id="programme-directory" className="container section"><div className="section-heading"><div><p className="eyebrow"><PageText field="route-programmes.Page.1kb52u" fallback="CHOOSE YOUR NEXT STEP" /></p><h2><PageText field="route-programmes.Page.7kgef7" fallback="A foundation for today." /><br /><em><PageText field="route-programmes.Page.g9phht" fallback="A direction for tomorrow." /></em></h2></div><span className="small-note"><PageText field="route-programmes.Page.s08165" fallback="CBSE · ENTRANCE · FOUNDATION" /></span></div><div className="programme-grid">{programmes.map((p, index) => <ProgrammeCard key={p.slug} id={`programme-${p.slug}`} index={index} href={`/programmes/${p.slug}`} title={p.name} label={p.category} description={p.description} />)}</div></section><ProgrammeGuide /></div>;
}
