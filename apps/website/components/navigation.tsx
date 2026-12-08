"use client";
import { PageText } from "@/components/page-content";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, X, ArrowUpRight } from "lucide-react";

import type { HomeContent } from "@/lib/home-content";

const links = [["/", "Home"], ["/about", "About us"], ["/programmes", "Programmes"], ["/why-choose-us", "Why K2"], ["/achievements", "Achievements"], ["/gallery", "Gallery"], ["/contact", "Contact"]];
const academics = [["/faculty", "Faculty"], ["/our-approach", "Our approach"], ["/result", "Results"]];
export function Navigation({ site }: { site: HomeContent["site"] }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [academicsOpen, setAcademicsOpen] = useState(false);
  useEffect(() => { setOpen(false); setAcademicsOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; trigger.current?.focus(); };
  }, [open]);
  return <>
    <div className="topline"><div className="container"><span>{site.topline}</span><span>{site.name}</span></div></div>
    <header className="site-header"><div className="container nav-row">
      <Link className="brand" href="/" aria-label="K2 Academy home"><span className="brand-mark">{site.logo ? <img src={site.logo} alt="" className="brand-logo" /> : <><PageText field="navigation.Navigation.1l658y2" fallback="K" /><span><PageText field="navigation.Navigation.mark-number" fallback="2" /></span><i /></>}</span><span>{site.name}<small>{site.strapline}</small></span></Link>
      <nav className="desktop-nav" aria-label="Main navigation">{links.map(([href, title]) => <Link href={href} key={href} aria-current={pathname === href || (href !== "/" && pathname.startsWith(href + "/")) ? "page" : undefined}><PageText scope="catalogue.navigation" fallback={title} /></Link>)}<div className={`nav-academics ${academicsOpen ? "is-open" : ""}`} onMouseEnter={() => setAcademicsOpen(true)} onMouseLeave={() => setAcademicsOpen(false)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setAcademicsOpen(false); }} onKeyDown={event => { if (event.key === "Escape") setAcademicsOpen(false); }}><button className="nav-dropdown-trigger" aria-expanded={academicsOpen} aria-controls="academics-dropdown" onClick={() => setAcademicsOpen(value => !value)}><PageText field="navigation.Navigation.1kwswqz" fallback="Academics" /> <span aria-hidden="true">⌄</span></button><div className="nav-dropdown" id="academics-dropdown">{academics.map(([href, title]) => <Link href={href} key={href} onClick={() => setAcademicsOpen(false)}><PageText scope="catalogue.navigation" fallback={title} /></Link>)}</div></div></nav>
      <Link className="button red nav-enquire" href="/admissions"><PageText field="navigation.Navigation.5ih76q" fallback="Enquire now" /> <ArrowUpRight size={16} /></Link>
      <button className="menu-trigger" ref={trigger} aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(true)}><Menu /></button>
    </div></header>
    <dialog className="mobile-menu" ref={dialog} onCancel={event => { event.preventDefault(); setOpen(false); }}>
      <div className="mobile-menu-head"><strong>{site.name}</strong><button aria-label="Close navigation" onClick={() => setOpen(false)}><X /></button></div>
      <nav aria-label="Mobile navigation">{[...links, ...academics].map(([href, title]) => <Link onClick={() => setOpen(false)} href={href} key={href}><PageText scope="catalogue.navigation" fallback={title} /><ArrowUpRight size={18} /></Link>)}</nav>
      <Link className="button red" href="/admissions" onClick={() => setOpen(false)}><PageText field="navigation.Navigation.5ih76q" fallback="Enquire now" /> <ArrowUpRight size={17} /></Link>
    </dialog>
  </>;
}
