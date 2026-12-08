"use client";
import { PageText, usePageValue } from "@/components/page-content";

import Image from "next/image";
import { contentFieldId } from "@/lib/page-content-values";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from "lucide-react";

const photos = [
  { image: "classroom", title: "The joy of understanding", category: "Classroom", alt: "Sample classroom scene with students listening to a teacher" },
  { image: "study", title: "One focused step at a time", category: "Study", alt: "Sample close-up of a learner writing study notes" },
  { image: "together", title: "Better questions, together", category: "Collaboration", alt: "Sample photograph of learners sharing ideas in a library" },
  { image: "books", title: "A world waiting to be explored", category: "Study", alt: "Sample photograph of library shelves filled with books" },
  { image: "learning", title: "A foundation for what comes next", category: "Classroom", alt: "Sample still life of books, pencils and an apple" },
];
const categories = ["All photographs", "Classroom", "Study", "Collaboration"];
export function Gallery() {
  const value = usePageValue();
  const editedPhotos = photos.map(item => ({ ...item, src: value(`gallery.${item.image}.src`, `/images/${item.image}.jpg`), alt: value(`gallery.${item.image}.alt`, item.alt), credit: value(`gallery.${item.image}.credit`, "Sample photography from Unsplash. Not a photograph of K2 Academy."), position: value(`gallery.${item.image}.position`, "center") }));
  const [category, setCategory] = useState(categories[0]);
  const [active, setActive] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const touchStart = useRef<number | null>(null);
  const visible = editedPhotos.filter(p => category === categories[0] || p.category === category);
  const open = active !== null;
  const photo = active === null ? null : visible[active];
  const move = (step: number) => setActive(value => value === null ? null : (value + step + visible.length) % visible.length);
  useEffect(() => {
    if (!open) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [open]);
  return <>
    <div className="directory-tools"><div className="filter-chips" role="group" aria-label="Filter gallery">{categories.map(value => <button key={value} aria-pressed={category === value} onClick={() => { setCategory(value); setActive(null); }}><PageText scope="catalogue.gallery" fallback={value} /></button>)}</div><p aria-live="polite">{visible.length} <PageText field="gallery.Gallery.4kaw4m" fallback="photographs" /></p></div>
    <div className="gallery-grid">{visible.map((item, index) => <button key={item.image} className={`gallery-tile gallery-${item.image}`} onClick={() => setActive(index)} aria-label={`View ${value(contentFieldId("catalogue.gallery", item.title), item.title)}`}><div className="gallery-image"><Image src={item.src} unoptimized={item.src.startsWith("/api/")} style={{ objectPosition: item.position }} alt={item.alt} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 40vw" /><span className="gallery-expand"><ArrowUpRight size={23} /></span><span className="gallery-sample"><PageText field="gallery.Gallery.khbf7c" fallback="SAMPLE PHOTOGRAPHY" /></span></div><div className="gallery-caption"><div><small><PageText scope="catalogue.gallery" fallback={item.category} /></small><h3><PageText scope="catalogue.gallery" fallback={item.title} /></h3></div><span>0{index + 1}</span></div></button>)}</div>
    <dialog className="gallery-lightbox" ref={dialog} aria-label="Gallery image preview" onCancel={e => { e.preventDefault(); setActive(null); }} onClick={e => { if (e.target === e.currentTarget) setActive(null); }} onKeyDown={e => { if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); } if (e.key === "ArrowRight") { e.preventDefault(); move(1); } }}>
      {photo && <div className="lightbox-shell"><div className="lightbox-head"><span><PageText field="gallery.Gallery.1wwoad4" fallback="GALLERY /" /> {String((active ?? 0) + 1).padStart(2, "0")} <PageText field="gallery.Gallery.11ze2ug" fallback="OF" /> {visible.length}</span><button onClick={() => setActive(null)} aria-label="Close image preview"><X /></button></div><div className="lightbox-image" onTouchStart={e => { touchStart.current = e.changedTouches[0].clientX; }} onTouchEnd={e => { if (touchStart.current !== null) { const distance = e.changedTouches[0].clientX - touchStart.current; if (Math.abs(distance) > 45) move(distance < 0 ? 1 : -1); touchStart.current = null; } }}><Image key={photo.image} src={photo.src} unoptimized={photo.src.startsWith("/api/")} alt={photo.alt} fill sizes="90vw" style={{ objectFit: "contain" }} /></div><div className="lightbox-bottom"><div aria-live="polite"><h3><PageText scope="catalogue.gallery" fallback={photo.title} /></h3><p>{photo.credit}</p></div><div className="lightbox-arrows"><button aria-label="Previous photograph" onClick={() => move(-1)}><ChevronLeft /></button><button aria-label="Next photograph" onClick={() => move(1)}><ChevronRight /></button></div></div></div>}
    </dialog>
  </>;
}
