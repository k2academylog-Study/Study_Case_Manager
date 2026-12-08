"use client";
import { usePagePhoto } from "./page-content";
import Image from "next/image";
import type { CSSProperties } from "react";

export function Photo({ contentKey, name, src, credit = "Sample photography · Unsplash", alt, className = "", priority = false, position = "center" }: { contentKey?: string; name?: string; src?: string; credit?: string; alt: string; className?: string; priority?: boolean; position?: string }) {
  const photo = usePagePhoto(contentKey, { src: src ?? `/images/${name}.jpg`, alt, credit, position });
  const source = photo.src;
  return <figure className={`photo-frame ${className}`}>
    <Image src={source} alt={photo.alt} fill unoptimized={source.startsWith("/api/")} sizes="(max-width: 640px) 100vw, (max-width: 1100px) 60vw, 55vw" priority={priority} style={{ objectPosition: photo.position }} />
    {photo.credit && <figcaption>{photo.credit}</figcaption>}
  </figure>;
}

export function PhotoHero({ eyebrow, title, description, image = "classroom", variant = "", children }: { eyebrow: string; title: string; description: string; image?: string; variant?: string; children?: React.ReactNode }) {
  return <section className={`photo-hero ${variant}`} style={{ "--hero-image": `url('/images/${image}.jpg')` } as CSSProperties}>
    <div className="photo-hero-grain" /><div className="container"><p className="eyebrow light">{eyebrow}</p><h1>{title}</h1><p className="photo-hero-description">{description}</p>{children}</div>
    <span className="background-credit">Background: sample photography · Unsplash</span>
  </section>;
}
