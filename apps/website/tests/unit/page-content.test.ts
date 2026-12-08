import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultHome, homeSchema } from "../../lib/home-content";
import { contentFieldId, pageFields, pageGroups, pageValuesSchema, websitePages } from "../../lib/page-content";
import { ContentImage, PageContentProvider, PageText } from "../../components/page-content";
import { MonitorSubject } from "../../components/monitor-subject";

describe("page-specific website content", () => {
  it("opens old saved documents without replacing existing Home edits", () => {
    const legacy: Record<string, unknown> = structuredClone(defaultHome);
    delete legacy.pages;
    const home = legacy.sections as typeof defaultHome.sections;
    home[0].fields.title = "An existing approved heading";
    const parsed = homeSchema.parse(legacy);
    expect(parsed.pages).toEqual({});
    expect(parsed.sections[0].fields.title).toBe("An existing approved heading");
  });
  it("separates page overrides and keeps a shared footer consistent", () => {
    const field = "admission-callout.AdmissionCallout.epkiq4";
    const footer = pageFields("shared").find(field => field.id.startsWith("website-footer."))!;
    const pages = pageValuesSchema.parse({ "/about": { [field]: "Our About invitation" }, "/why-choose-us": { [field]: "Our Why K2 invitation" }, shared: { [footer.id]: "Shared footer text" } });
    const render = (pageId: string) => renderToStaticMarkup(createElement(PageContentProvider, { pages, pageId, children: [createElement(PageText, { key: "page", field, fallback: "Default invitation" }), createElement(PageText, { key: "footer", field: footer.id, fallback: footer.value })] }));
    expect(render("/about")).toBe("Our About invitationShared footer text");
    expect(render("/why-choose-us")).toBe("Our Why K2 invitationShared footer text");
    expect(render("/contact")).toBe("Default invitationShared footer text");
  });
  it("provides content controls for every public page and all six programmes", () => {
    for (const page of websitePages) {
      const fields = pageFields(page.id);
      expect(fields.length, page.id).toBeGreaterThan(0);
      expect(new Set(fields.map(field => field.id)).size, page.id).toBe(fields.length);
    }
    expect(websitePages.filter(page => page.id.startsWith("/programmes/"))).toHaveLength(6);
    expect(pageGroups("/about").some(group => group.fields.some(field => field.type === "image"))).toBe(true);
  });
  it("rejects unknown pages, fields from another page and unsafe image paths", () => {
    const image = pageFields("/about").find(field => field.type === "image")!;
    for (const input of [{ "/scm": {} }, { "/about": { "not-a-real-control": "text" } }, { "/contact": { [image.id]: image.value } }, ...["https://example.com/photo.jpg", "//example.com/image.jpg", "javascript:alert(1)", "/images/../.env.local"].map(value => ({ "/about": { [image.id]: value } }))]) expect(pageValuesSchema.safeParse(input).success).toBe(false);
    expect(pageValuesSchema.safeParse({ "/about": { [image.id]: "/api/website/media/11111111-1111-4111-8111-111111111111" } }).success).toBe(true);
  });
  it("renders saved text safely and substitutes image and accessibility text together", () => {
    const text = "<script>alert('x')</script>";
    const pages = { "/about": { "copy.about.custom": text, "about.watermark.src": "/images/study.jpg", "about.watermark.alt": "Our approved logo" } };
    const html = renderToStaticMarkup(createElement(PageContentProvider, { pages, pageId: "/about", children: [createElement(PageText, { key: "text", field: "copy.about.custom", fallback: "Original" }), createElement(ContentImage, { key: "image", contentKey: "about.watermark", src: "/images/k2-logo-watermark.png", alt: "" })] }));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('src="/images/study.jpg"');
    expect(html).toContain('alt="Our approved logo"');
    expect(contentFieldId("copy.about", "Example")).toBe(contentFieldId("copy.about", "Example"));
  });
  it("keeps an edited monitoring percentage consistent with its illustration bar", () => {
    const id = contentFieldId("catalogue.monitoring", "90%");
    const pages = pageValuesSchema.parse({ "/achievements": { [id]: "72%" } });
    const html = renderToStaticMarkup(createElement(PageContentProvider, { pages, pageId: "/achievements", children: createElement(MonitorSubject, { subject: "Mathematics", score: "90%", index: 0 }) }));
    expect(html).toContain("width:72%");
    expect(html).toContain("<small>72%</small>");
    expect(pageValuesSchema.safeParse({ "/achievements": { [id]: "101%" } }).success).toBe(false);
  });
});
