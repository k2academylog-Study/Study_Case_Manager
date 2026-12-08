import "./admission-callout.css";
import { PageText, PageBackground, BackgroundCredit } from "@/components/page-content";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
export function AdmissionCallout(){return <section className="admission-banner admission-editable"><PageBackground contentKey="admission.background" className="admission-editable-background" gradient="linear-gradient(90deg,#0047abf5,#00245ecf)" /><div className="container"><h2><PageText field="admission-callout.AdmissionCallout.epkiq4" fallback="Let’s shape the" /><br /><PageText field="admission-callout.AdmissionCallout.j4lkjr" fallback="next chapter, together." /></h2><Link className="button red" href="/admissions"><PageText field="admission-callout.AdmissionCallout.ie1exa" fallback="Discuss your learning journey" /> <ArrowUpRight size={18} /></Link></div><BackgroundCredit contentKey="admission.background" className="background-credit" fallback="" /></section>;}
