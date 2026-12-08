import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultHome, homeSchema } from "../../lib/home-content";
import { contentFieldId, pageFields, websitePages } from "../../lib/page-content";
import { editorGroups, filterEditorGroups, updateEditorField } from "../../lib/editor-content";

const audit = vi.hoisted(() => ({ fields: new Set<string>(), images: new Set<string>() }));
vi.mock("server-only", () => ({}));
vi.mock("../../components/page-content", async importOriginal => {
  const actual = await importOriginal<typeof import("../../components/page-content")>();
  return {
    ...actual,
    PageText: (props: Parameters<typeof actual.PageText>[0]) => {
      audit.fields.add(props.field ?? contentFieldId(props.scope!, props.fallback));
      return createElement(actual.PageText, props);
    },
    usePageValue: () => {
      const value = actual.usePageValue();
      return (field: string, fallback: string, shared = false) => { audit.fields.add(field); return value(field, fallback, shared); };
    },
    PageBackground: (props: Parameters<typeof actual.PageBackground>[0]) => { audit.images.add(props.contentKey); return createElement(actual.PageBackground, props); },
    ContentImage: (props: Parameters<typeof actual.ContentImage>[0]) => { audit.images.add(props.contentKey); return createElement(actual.ContentImage, props); },
  };
});
vi.mock("../../components/photography", async importOriginal => {
  const actual = await importOriginal<typeof import("../../components/photography")>();
  return { ...actual, Photo: (props: Parameters<typeof actual.Photo>[0]) => {
    if (props.contentKey) audit.images.add(props.contentKey);
    return createElement(actual.Photo, props);
  } };
});
import { PageContentProvider } from "../../components/page-content";
import { renderPagePreview } from "../../lib/page-preview";

describe("complete public-page editing", () => {
  for (const page of websitePages.filter(page => page.id !== "shared")) {
    it(`connects rendered text and photographs to editable fields on ${page.id}`, async () => {
      audit.fields.clear(); audit.images.clear();
      const node = await renderPagePreview(page.id, defaultHome);
      const html = renderToStaticMarkup(createElement(PageContentProvider, { pageId: page.id, pages: {}, preview: true, children: node }));
      expect(html.length).toBeGreaterThan(100);
      const registered = new Set([...pageFields(page.id), ...pageFields("shared")].map(field => field.id));
      for (const field of audit.fields) expect(registered.has(field), `${page.id}: ${field}`).toBe(true);
      for (const key of audit.images) {
        expect(registered.has(`${key}.src`), `${page.id}: ${key}.src`).toBe(true);
        expect(registered.has(`${key}.position`), `${page.id}: ${key}.position`).toBe(true);
      }
      const fields = pageFields(page.id);
      const text = fields.find(field => audit.fields.has(field.id) && ["text", "heading", "paragraph"].includes(field.type));
      const image = fields.find(field => audit.images.has(field.id.replace(/\.src$/, "")) && field.type === "image");
      const values = { ...(text ? { [text.id]: "Edited page text from admin" } : {}), ...(image ? { [image.id]: "/images/k2-logo-watermark.png", [image.id.replace(/\.src$/, ".alt")]: "Edited photograph from admin" } : {}) };
      const edited = renderToStaticMarkup(createElement(PageContentProvider, { pageId: page.id, pages: { [page.id]: values }, preview: true, children: node }));
      if (text) expect(edited).toContain("Edited page text from admin");
      if (image) expect(edited.includes("/images/k2-logo-watermark.png") || edited.includes(encodeURIComponent("/images/k2-logo-watermark.png"))).toBe(true);
    });
  }
  it("finds background images, shared branding, slideshow and top scorers from their pages", () => {
    expect(filterEditorGroups(editorGroups(defaultHome, "/about"), "philosophy", "images").flatMap(g => g.fields).some(f => f.id === "about.philosophy.src")).toBe(true);
    expect(filterEditorGroups(editorGroups(defaultHome, "/about"), "logo", "images").flatMap(g => g.fields).some(f => f.source === "site")).toBe(true);
    expect(editorGroups(defaultHome, "/").filter(g => g.id.startsWith("home.hero"))).toHaveLength(4);
    const fields = editorGroups(defaultHome, "/achievements").flatMap(g => g.fields);
    expect(fields.some(f => f.sectionId === "achievements" && f.key === "studentsValue")).toBe(true);
    expect(fields.some(f => f.sectionId === "achievements" && f.key === "photo" && f.itemIndex === 0)).toBe(true);
    expect(filterEditorGroups(editorGroups(defaultHome, "/gallery"), "", "images").flatMap(g => g.fields).filter(f => f.type === "image").length).toBeGreaterThanOrEqual(6);
  });
  it("saves indexed controls to their correct document locations and preserves other pages", () => {
    const content = structuredClone(defaultHome);
    const before = structuredClone(content);
    const about = editorGroups(content, "/about").flatMap(g => g.fields);
    const image = about.find(f => f.id === "about.philosophy.src")!;
    const logo = about.find(f => f.source === "site" && f.key === "logo")!;
    updateEditorField(content, image, "/images/study.jpg");
    updateEditorField(content, logo, "/images/k2-logo-watermark.png");
    const scorer = editorGroups(content, "/achievements").flatMap(g => g.fields).find(f => f.key === "name" && f.itemIndex === 0)!;
    updateEditorField(content, scorer, "Approved Student");
    expect(homeSchema.safeParse(content).success).toBe(true);
    expect(content.pages["/about"]["about.philosophy.src"]).toBe("/images/study.jpg");
    expect(content.site.logo).toBe("/images/k2-logo-watermark.png");
    expect(content.sections.find(s => s.id === "achievements")!.items[0].name).toBe("Approved Student");
    expect(content.sections.filter(s => s.id !== "achievements")).toEqual(before.sections.filter(s => s.id !== "achievements"));
  });
});
