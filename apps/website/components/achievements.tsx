import { MonitorSubject } from "./monitor-subject";
import { PageText } from "@/components/page-content";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Award, BookOpen, Brain, CalendarDays, Check, Compass, GraduationCap, Heart, LineChart, Target, Trophy, Users } from "lucide-react";
import type { HomeSection } from "@/lib/home-content";
import { Photo } from "./photography";
import "./academy-statistics.css";

export function ProgrammeRibbon() {
  const programmes = [
    { title: "CBSE", detail: "Classes 6–12", href: "/programmes/cbse-classes-9-10", Icon: GraduationCap },
    { title: "JEE", detail: "Main & Advanced", href: "/programmes/jee", Icon: Compass },
    { title: "NEET", detail: "Medical entrance", href: "/programmes/neet", Icon: Heart },
    { title: "Foundation", detail: "A confident head start", href: "/programmes/foundation", Icon: BookOpen },
  ];
  return <nav className="programme-ribbon container" aria-label="Featured programmes">{programmes.map(({ title, detail, href, Icon }) => <Link href={href} key={title}><Icon size={27} strokeWidth={1.6} /><div><strong><PageText scope="achievements.ProgrammeRibbon" fallback={title} /></strong><span><PageText scope="achievements.ProgrammeRibbon" fallback={detail} /></span></div><ArrowUpRight size={16} className="ribbon-arrow" /></Link>)}</nav>;
}

function AcademyStatistics({ fields }: { fields: HomeSection["fields"] }) {
  const statistics = [
    { key: "students", Icon: Users },
    { key: "staff", Icon: Award },
    { key: "experience", Icon: CalendarDays },
  ];
  return <section className="academy-statistics container" aria-label="K2 Academy at a glance">
    <div className="academy-statistics-grid">{statistics.map(({ key, Icon }) => {
      const value = fields[`${key}Value`];
      const hasPlus = value.endsWith("+");
      return <article className="academy-statistic" key={key}>
        <span className="academy-statistic-icon" aria-hidden="true"><Icon size={23} strokeWidth={1.5} /></span>
        <p className="academy-statistic-value">{hasPlus ? value.slice(0, -1) : value}{hasPlus && <span>+</span>}</p>
        <h2>{fields[`${key}Label`]}</h2>
        <p className="academy-statistic-detail">{fields[`${key}Detail`]}</p>
      </article>;
    })}</div>
  </section>;
}

export function TopScorers({ section, expanded = false }: { section: HomeSection; expanded?: boolean }) {
  const f = section.fields;
  return <><AcademyStatistics fields={f} /><section id="top-scorers" className={`top-scorers ${expanded ? "top-scorers-expanded" : ""}`}><div className="container"><div className="topper-intro"><p className="eyebrow">{f.eyebrow}</p><h2>{f.title} <em>{f.highlight}</em></h2><p>{f.description}</p>{!expanded && <Link href={f.linkHref} className="topper-link">{f.linkLabel}<ArrowRight size={19} /></Link>}</div><div className="topper-cards">{section.items.map((item, index) => <article className={`topper-card ${item.status === "Sample" ? "sample-result" : ""}`} key={index}>
    <div className="topper-portrait">{item.photo ? <Photo src={item.photo} alt={item.photoAlt} credit={item.photoCredit} position={item.photoPosition || "center"} /> : <div className={`topper-monogram monogram-${index % 3}`} aria-hidden="true"><GraduationCap size={42} strokeWidth={1.15} /><strong>{item.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("")}</strong><span><PageText field="achievements.TopScorers.1oyjsuq" fallback="K2 ACADEMY" /></span></div>}</div>
    <div className="topper-score"><span className="exam-badge">{item.title}</span><strong>{item.score}</strong><span className="score-detail">{item.detail}</span><h3>{item.name}</h3><span className="topper-year">{item.year}{item.status === "Sample" && <> / <PageText field="achievements.TopScorers.sample-label" fallback="Sample result" /></>}</span></div><Award className="topper-award" size={27} strokeWidth={1.3} />
  </article>)}</div>{section.items.some(item => item.status === "Sample") && <p className="sample-results-note"><PageText field="achievements.TopScorers.1pyce50" fallback="Sample names and scores shown for layout preview. These are not published K2 Academy results." /></p>}</div></section></>;
}

export function AcademyBanner() {
  return <section className="academy-banner"><Photo contentKey="achievements.AcademyBanner.image-1" src="/images/academy-campus.png" alt="Illustrative academy campus scene with a student" credit="" position="center 18%" className="academy-banner-photo" priority /><div className="academy-banner-shade" /><span className="academy-banner-credit"><PageText field="achievements.AcademyBanner.csm4y8" fallback="Illustrative image | AI-generated" /></span><div className="container"><p className="eyebrow light"><PageText field="achievements.AcademyBanner.1peka4d" fallback="K2 ACADEMY · ACHIEVEMENTS" /></p><h1><PageText field="achievements.AcademyBanner.8dtur9" fallback="We understand the student." /><br /><em><PageText field="achievements.AcademyBanner.q3fgc9" fallback="Not just the score." /></em></h1><p><PageText field="achievements.AcademyBanner.gf3bel" fallback="Clear concepts, thoughtful monitoring and personalized guidance. A stronger foundation for every achievement." /></p><a className="button red" href="#top-scorers"><PageText field="achievements.AcademyBanner.1jvlf0y" fallback="Meet our top scorers" /> <ArrowRight size={17} /></a></div></section>;
}

export function MonitoringSupport() {
  return <section className="container achievement-support"><div className="monitoring-row"><div className="monitor-device"><div className="monitor-camera" /><div className="monitor-screen"><aside aria-hidden="true"><strong><PageText field="achievements.MonitoringSupport.5t2zzc" fallback="K2" /></strong><LineChart /><BookOpen /><Users /><Target /><Award /></aside><div className="monitor-content"><div className="monitor-screen-title"><strong><PageText field="achievements.MonitoringSupport.8i7w0b" fallback="K2 Student Monitoring" /></strong><span><PageText field="achievements.MonitoringSupport.1pyaqfy" fallback="Illustrative overview" /></span></div><div className="monitor-widgets"><div className="monitor-performance"><span><PageText field="achievements.MonitoringSupport.1f4h48" fallback="Overall performance" /></span><strong><PageText field="monitoring.overall" fallback="86" /><small>%</small><i><PageText field="monitoring.change" fallback="↑ 7%" /></i></strong><svg viewBox="0 0 200 95" role="img" aria-label="Illustrative upward academic progress trend"><defs><linearGradient id="progressFill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#169ecc" stopOpacity=".25" /><stop offset="1" stopColor="#169ecc" stopOpacity="0" /></linearGradient></defs><path d="M0 90L0 73L25 58L48 66L76 36L100 47L125 22L151 35L178 15L200 6L200 95Z" fill="url(#progressFill)" /><path d="M0 73L25 58L48 66L76 36L100 47L125 22L151 35L178 15L200 6" fill="none" stroke="#159dca" strokeWidth="4" strokeLinejoin="round" /></svg><small><PageText field="achievements.MonitoringSupport.7ckqbz" fallback="Practice. Review. Progress." /></small></div><div className="monitor-subjects"><strong><PageText field="achievements.MonitoringSupport.1numojh" fallback="Subject performance" /></strong>{[["Mathematics", "90%"], ["Physics", "84%"], ["Chemistry", "86%"], ["Biology", "92%"]].map(([subject, score], index) => <MonitorSubject key={subject} subject={subject} score={score} index={index} />)}</div></div><div className="monitor-bottom"><span><span className="status-dot" /><PageText field="achievements.MonitoringSupport.13ktdai" fallback="Learning, with direction" /></span><span><PageText field="achievements.MonitoringSupport.pughhh" fallback="Sample data" /></span></div></div></div><div className="monitor-base" /></div><div className="achievement-copy"><p className="eyebrow"><PageText field="achievements.MonitoringSupport.t91jks" fallback="A CLEARER PICTURE" /></p><h2><em><PageText field="achievements.MonitoringSupport.1we3acg" fallback="AI-assisted" /></em><br /><PageText field="achievements.MonitoringSupport.mjlrdo" fallback="student monitoring." /></h2><p><PageText field="achievements.MonitoringSupport.1y3vu42" fallback="Bring academic patterns into focus, so teachers can plan a more meaningful next step." /></p><ul className="achievement-checks">{["Track academic progress", "Spot concepts that need more attention", "Review subject-wise performance", "Follow attendance and assignments", "Shape personalized academic guidance"].map(text => <li key={text}><Check size={18} /><PageText scope="catalogue.monitoring" fallback={text} /></li>)}</ul><small className="monitor-note"><PageText field="achievements.MonitoringSupport.1yewr7j" fallback="Illustrative overview. AI-assisted insights support teacher review." /></small></div></div>
    <div className="psychologist-row"><Photo contentKey="achievements.MonitoringSupport.image-2" src="/images/academy-guidance.png" alt="Illustrative conversation between a student and an academic counsellor" credit="Illustrative image · AI-generated" className="guidance-photo" /><div className="achievement-copy"><p className="eyebrow"><PageText field="achievements.MonitoringSupport.1udyxuf" fallback="THE PERSON BEHIND THE PROGRESS" /></p><h2><PageText field="achievements.MonitoringSupport.14bg4nm" fallback="Specialized" /><br /><em><PageText field="achievements.MonitoringSupport.pblduu" fallback="psychologist support." /></em></h2><p><PageText field="achievements.MonitoringSupport.dq7dyz" fallback="Space to listen, understand and guide. Support that considers confidence, motivation and the habits behind learning." /></p><div className="support-focus">{[{ Icon: Brain, title: "Examination stress" }, { Icon: Target, title: "Motivation & focus" }, { Icon: BookOpen, title: "Study habits" }, { Icon: Heart, title: "Emotional wellbeing" }].map(({ Icon, title }) => <div key={title}><Icon size={25} strokeWidth={1.5} /><span><PageText scope="catalogue.monitoring" fallback={title} /></span></div>)}</div><Link className="text-link" href="/contact"><PageText field="achievements.MonitoringSupport.16gwbzx" fallback="Talk to the academy" /> <ArrowUpRight size={17} /></Link></div></div>
  </section>;
}
