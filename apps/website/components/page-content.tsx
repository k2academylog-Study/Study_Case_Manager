"use client";
import { createContext, useContext, type ReactNode, type ImgHTMLAttributes, type CSSProperties } from "react";
import { contentFieldId, pageFieldValue, type PageValues } from "@/lib/page-content-values";

const PageContext = createContext<{ pages: PageValues; pageId: string; preview: boolean }>({ pages: {}, pageId: "/", preview: false });
export function PageContentProvider({ pages, pageId, preview = false, children }: { pages: PageValues; pageId: string; preview?: boolean; children: ReactNode }) {
  return <PageContext.Provider value={{ pages, pageId, preview }}>{children}</PageContext.Provider>;
}
export function usePagePreview() { return useContext(PageContext).preview; }
export function usePageValue() {
  const { pages, pageId } = useContext(PageContext);
  return (field: string, fallback: string, shared = false) => pageFieldValue(pages, shared ? "shared" : pageId, field, fallback);
}
export function PageText({ field, scope, fallback }: { field?: string; scope?: string; fallback: string }) {
  const value = usePageValue();
  const id = field ?? contentFieldId(scope!, fallback);
  return <>{value(id, fallback, id.startsWith("navigation.") || id.startsWith("catalogue.navigation.") || id.startsWith("website-footer."))}</>;
}
export function usePagePhoto(key: string | undefined, defaults: { src: string; alt: string; credit: string; position: string }) {
  const value = usePageValue();
  if (!key) return defaults;
  return { src: value(`${key}.src`, defaults.src), alt: value(`${key}.alt`, defaults.alt), credit: value(`${key}.credit`, defaults.credit), position: value(`${key}.position`, defaults.position) };
}
export function ContentImage({ contentKey, src = "", alt = "", ...props }: ImgHTMLAttributes<HTMLImageElement> & { contentKey: string }) {
  const photo = usePagePhoto(contentKey, { src: String(src), alt, credit: "", position: "center" });
  return <img {...props} src={photo.src} alt={photo.alt} style={{ ...props.style, objectPosition: photo.position }} />;
}
export function PageBackground({ contentKey, className, gradient = "" }: { contentKey: string; className: string; gradient?: string }) {
  const value = usePageValue();
  const fallbacks: Record<string,string> = { "home.introduction": "/images/classroom.jpg", "home.journey": "/images/books.jpg", "admission.background": "/images/classroom.jpg", "about.philosophy": "/images/books.jpg" };
  const positions: Record<string,string> = { "home.introduction": "center 42%", "admission.background": "center 45%" };
  return <div className={className} aria-hidden="true" style={{ backgroundImage: `${gradient ? gradient + "," : ""}url('${value(contentKey + ".src", fallbacks[contentKey])}')`, backgroundPosition: value(contentKey + ".position", positions[contentKey] ?? "center") } as CSSProperties} />;
}
export function BackgroundCredit({ contentKey, className, fallback }: { contentKey: string; className: string; fallback: string }) {
  const value = usePageValue();
  return <span className={className}>{value(contentKey + ".credit", fallback)}</span>;
}
