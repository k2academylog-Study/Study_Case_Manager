import { z } from "zod";
import defaults from "./home-defaults.json";
import { pageValuesSchema } from "./page-content";

export const statisticFieldNames: Record<string, string> = {
  studentsValue: "Student count", studentsLabel: "Student statistic heading", studentsDetail: "Student statistic supporting line",
  staffValue: "Experienced staff count", staffLabel: "Staff statistic heading", staffDetail: "Staff statistic supporting line",
  experienceValue: "Years of experience", experienceLabel: "Experience statistic heading", experienceDetail: "Experience statistic supporting line",
};

export const sectionIds = ["hero", "achievements", "introduction", "editorial", "programmes", "technology", "journey", "discover", "cta"] as const;
export const sectionNames: Record<string, string> = { hero: "Hero and first impression", achievements: "Achievements and top scorers", introduction: "Academy introduction", editorial: "Classroom story", programmes: "Programme highlights", technology: "Student support", journey: "Learning journey", discover: "Faculty, results and gallery links", cta: "Admission call to action" };
export const fieldNames: Record<string, string> = { ...statisticFieldNames, photoPosition: "Portrait position", score: "Score / percentile", detail: "Score description", year: "Examination year", status: "Result status", logo: "Academy logo", eyebrow: "Section label", title: "Heading", highlight: "Highlighted heading", description: "Description", primaryLabel: "Primary button text", primaryHref: "Primary button link", secondaryLabel: "Secondary link text", secondaryHref: "Secondary link", photo: "Photograph", photoAlt: "Image description", photoCredit: "Image caption / credit", photoLabel: "Photo panel label", photoTitle: "Photo panel heading", background: "Background image", backgroundCredit: "Background caption / credit", subjects: "Subject line", linkLabel: "Link text", linkHref: "Link destination", panelLabel: "Support panel heading", note: "Supporting note", body: "Description", href: "Destination", label: "Category / label", name: "Academy name", strapline: "Brand strapline", topline: "Top information bar", tagline: "Academy tagline", footerIntro: "Footer introduction" };
export const imageOptions = ["/images/classroom.jpg", "/images/study.jpg", "/images/together.jpg", "/images/books.jpg", "/images/learning.jpg", "/images/academy-campus.png", "/images/academy-guidance.png", "/images/sample-scorers.png", "/images/k2-logo-watermark.png"];
export const isImagePath = (value: string) => imageOptions.includes(value) || /^\/api\/website\/media\/[0-9a-f-]{36}$/.test(value);
export const isWebsiteLink = (value: string) => /^\/(?!\/)[a-zA-Z0-9/_?&#=.%+-]*$/.test(value) && !/^\/(?:api|admin|_next)(?:\/|$)/.test(value) && !/%(?:2f|5c)/i.test(value);
const fields = z.record(z.string().max(40), z.string().max(4000));
const section = z.object({ id: z.enum(sectionIds), enabled: z.boolean(), fields, items: z.array(fields).max(12) }).strict();
const contentSchema = z.object({ pages: pageValuesSchema.default({}), site: z.object({ logo: z.string().refine(value => value === "" || isImagePath(value), "Choose a website image.").default(""), name: z.string().trim().min(2).max(80), strapline: z.string().max(120), topline: z.string().max(200), tagline: z.string().max(200), footerIntro: z.string().max(500) }).strict(), sections: z.array(section).length(sectionIds.length) }).strict().superRefine((value, ctx) => {
  if (new Set(value.sections.map(s => s.id)).size !== sectionIds.length) ctx.addIssue({ code: "custom", message: "Each landing section must appear exactly once." });
  value.sections.forEach((s, i) => {
    const original = defaults.sections.find(row => row.id === s.id)!;
    const check = (record: Record<string, string>, allowed: string[], path: (string | number)[]) => {
      if (Object.keys(record).length !== allowed.length || allowed.some(key => !Object.hasOwn(record, key))) ctx.addIssue({ code: "custom", message: "Unsupported or missing content fields.", path });
      Object.entries(record).forEach(([key, text]) => {
        if ((key === "photo" || key === "background") && !(s.id === "achievements" && key === "photo" && text === "") && !isImagePath(text)) ctx.addIssue({ code: "custom", message: "Choose a website image.", path: [...path, key] });
        if (s.id === "achievements" && key === "status" && !["Sample", "Verified"].includes(text)) ctx.addIssue({ code: "custom", message: "Choose Sample or Verified.", path: [...path, key] });
        if (s.id === "achievements" && ["name", "score", "detail", "year"].includes(key) && !text.trim()) ctx.addIssue({ code: "custom", message: "This field is required.", path: [...path, key] });
        if (s.id === "achievements" && Object.hasOwn(statisticFieldNames, key) && (!text.trim() || text.length > (key.endsWith("Value") ? 24 : 120))) ctx.addIssue({ code: "custom", message: "Add a concise statistic value or description.", path: [...path, key] });
        if ((key.endsWith("Href") || key === "href") && !isWebsiteLink(text)) ctx.addIssue({ code: "custom", message: "Use a local website page link.", path: [...path, key] });
        if (["title", "highlight", "photoAlt", "linkLabel", "primaryLabel"].includes(key) && !text.trim()) ctx.addIssue({ code: "custom", message: "This field is required.", path: [...path, key] });
      });
    };
    check(s.fields, Object.keys(original.fields), ["sections", i, "fields"]);
    if (s.id === "hero" && s.items.length !== 3) ctx.addIssue({ code: "custom", message: "The homepage slideshow needs exactly three additional photographs (four in total)." });
    if (original.items.length === 0 && s.items.length) ctx.addIssue({ code: "custom", message: "This section has no list items." });
    if (original.items.length && s.items.length === 0) ctx.addIssue({ code: "custom", message: "Keep at least one item or hide this section." });
    s.items.forEach((item, j) => check(item, Object.keys(original.items[0]), ["sections", i, "items", j]));
  });
  if (!value.sections.some(s => s.enabled)) ctx.addIssue({ code: "custom", message: "Keep at least one section visible." });
});
// Upgrade earlier saved home documents without overwriting their text or primary photo.
export const homeSchema = z.preprocess(input => {
  if (!input || typeof input !== "object" || !("sections" in input) || !Array.isArray(input.sections)) return input;
  let sections = input.sections;
  const legacyIds = sectionIds.filter(id => id !== "achievements");
  if (sections.length === legacyIds.length && legacyIds.every(id => sections.filter(s => s?.id === id).length === 1)) {
    sections = [...sections];
    sections.splice(sections.findIndex(s => s.id === "hero") + 1, 0, structuredClone(defaults.sections.find(s => s.id === "achievements")!));
  }
  return { ...input, sections: sections.map(section => {
    if (section?.id === "programmes" && Array.isArray(section.items)) {
      const current = defaults.sections.find(s => s.id === "programmes")!.items;
      return { ...section, items: section.items.map((item: unknown, index: number) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return item;
        const visual = current.find(row => "href" in row && "href" in item && row.href === item.href) ?? current[index % current.length];
        const images = Object.fromEntries(Object.entries(visual).filter(([key]) => key.startsWith("photo")));
        return { ...images, ...item };
      }) };
    }
    if (section?.id === "achievements" && section.fields && typeof section.fields === "object" && !Array.isArray(section.fields)) {
      const current = defaults.sections.find(s => s.id === "achievements")!.fields;
      const statistics = Object.fromEntries(Object.entries(current).filter(([key]) => Object.hasOwn(statisticFieldNames, key)));
      return { ...section, fields: { ...statistics, ...section.fields } };
    }
    if (!section || section.id !== "hero" || !section.fields || !Array.isArray(section.items)) return section;
    const { background, backgroundCredit, ...fields } = section.fields;
    if (fields.photo === "/images/together.jpg" && fields.photoAlt === "Sample photograph of learners discussing their work in a library") {
      const current = defaults.sections.find(s => s.id === "hero")!.fields;
      fields.photo = current.photo; fields.photoAlt = current.photoAlt; fields.photoCredit = current.photoCredit;
    }
    if (section.items.length) return { ...section, fields };
    const items = structuredClone(defaults.sections.find(s => s.id === "hero")!.items) as Record<string, string>[];
    if (background) { items[0].photo = background; items[0].photoCredit = backgroundCredit ?? ""; }
    return { ...section, fields, items };
  }) };
}, contentSchema);
export type HomeContent = z.infer<typeof homeSchema>;
export type HomeSection = HomeContent["sections"][number];
export const defaultHome: HomeContent = homeSchema.parse(defaults);
