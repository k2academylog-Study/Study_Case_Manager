"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";

export function HomeSlideshow({ fields, extraSlides, tagline }: { fields: Record<string, string>; extraSlides: Record<string, string>[]; tagline: string }) {
  const slides = [{ photo: fields.photo, photoAlt: fields.photoAlt, photoCredit: fields.photoCredit, label: fields.photoLabel, title: fields.photoTitle }, ...extraSlides];
  const [active, setActive] = useState(0);
  const [reduced, setReduced] = useState(true), [hidden, setHidden] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(preference.matches);
    const visibility = () => setHidden(document.hidden);
    update(); visibility(); preference.addEventListener("change", update); document.addEventListener("visibilitychange", visibility);
    return () => { preference.removeEventListener("change", update); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  const playing = !reduced && !hidden;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setActive(value => (value + 1) % slides.length), 4000);
    return () => clearTimeout(timer);
  }, [playing, active, slides.length]);
  return <section className="home-cinema" aria-roledescription="carousel" aria-label="K2 Academy learning photographs">
    <div className="cinema-images">{slides.map((slide, index) => <div key={index} className={`cinema-slide ${index === active ? "active" : ""}`} aria-hidden={index !== active} data-slide={index + 1}><Image src={slide.photo} alt={slide.photoAlt} fill priority={index === 0} unoptimized={slide.photo.startsWith("/api/")} sizes="100vw" />{slide.photoCredit && <span className="cinema-credit">{slide.photoCredit}</span>}</div>)}</div>
    <div className="cinema-shade" /><div className="container cinema-body"><div className="cinema-copy"><p className="eyebrow light">{fields.eyebrow}</p><h1>{fields.title}<br /><em>{fields.highlight}</em></h1><p>{fields.description}</p><div className="actions"><Link className="button red" href={fields.primaryHref}>{fields.primaryLabel}<ArrowUpRight size={18} /></Link><Link className="text-link" href={fields.secondaryHref}>{fields.secondaryLabel}<ArrowRight size={17} /></Link></div><span className="cinema-subjects">{fields.subjects}</span></div><div className="cinema-side-note" aria-live="off"><span>{slides[active].label}</span><p>{slides[active].title}</p></div></div>
    <div className="container cinema-bottom"><span className="cinema-tagline">{tagline}</span></div>
  </section>;
}
