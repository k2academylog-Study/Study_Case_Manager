import { fieldNames, sectionNames, type HomeContent } from "./home-content";
import { pageGroups, type PageField } from "./page-content";

export type EditorField = PageField & { source: "page" | "site" | "home"; pageId: string; key: string; sectionId?: string; itemIndex?: number };
export type EditorGroup = { id: string; name: string; shared: boolean; fields: EditorField[] };
export type ContentFilter = "all" | "text" | "images";

/** One catalogue for discovery, including content shared with other pages. */
export function editorGroups(content: HomeContent, pageId: string): EditorGroup[] {
  const result: EditorGroup[] = [];
  function homeFields(record: Record<string, string>, sectionId?: string, itemIndex?: number): EditorField[] {
    return Object.entries(record).map(([key, value]) => ({
      id: `${sectionId ?? "site"}.${itemIndex ?? "fields"}.${key}`, key, value,
      label: sectionId === "achievements" && key === "name" ? "Student name" : fieldNames[key] ?? key,
      type: ["photo", "background", "logo"].includes(key) ? "image" : key.startsWith("photo") || key === "backgroundCredit" ? "image-detail" : "text",
      source: sectionId ? "home" : "site", pageId: sectionId ? "/" : "shared", sectionId, itemIndex,
    }));
  }
  if (pageId === "/" || pageId === "/achievements") {
    for (const section of content.sections.filter(section => pageId === "/" || section.id === "achievements")) {
      const shared = section.id === "achievements";
      const name = `${sectionNames[section.id]}${shared ? " · Home & Achievements" : ""}${!section.enabled ? " (hidden on Home)" : ""}`;
      result.push({ id: `home.${section.id}`, name, shared, fields: homeFields(section.fields, section.id) });
      section.items.forEach((item, index) => result.push({ id: `home.${section.id}.${index}`, name: `${sectionNames[section.id]} / ${section.id === "hero" ? `Slideshow photograph ${index + 2}` : item.name || item.title || `Item ${index + 1}`}`, shared, fields: homeFields(item, section.id, index) }));
    }
  }
  function addPage(id: string) {
    pageGroups(id).forEach(group => result.push({ ...group, id: `${id}:${group.id}`, shared: id === "shared", fields: group.fields.map(field => ({ ...field, value: content.pages[id]?.[field.id] ?? field.value, source: "page", pageId: id, key: field.id })) }));
  }
  addPage(pageId);
  result.push({ id: "site", name: "Header, footer & academy identity · All pages", shared: true, fields: homeFields(content.site) });
  if (pageId !== "shared") addPage("shared");
  return result;
}

export function filterEditorGroups(groups: EditorGroup[], query: string, filter: ContentFilter): EditorGroup[] {
  const term = query.trim().toLocaleLowerCase();
  return groups.map(group => {
    const images = group.fields.filter(field => field.type === "image");
    const isImage = (field: EditorField) => field.type === "image" || field.type === "image-detail" || images.some(image => field.id.startsWith(image.id.replace(/\.src$/, "") + "."));
    const groupMatches = group.name.toLocaleLowerCase().includes(term);
    const matches = (field: EditorField) => `${field.label} ${field.value}`.toLocaleLowerCase().includes(term);
    const matchingImages = images.filter(image => group.fields.some(field => matches(field) && (field.id === image.id || (image.source === "page" ? field.id.startsWith(image.id.replace(/\.src$/, "") + ".") : field.type === "image-detail"))));
    const fields = group.fields.filter(field => {
      if (filter === "images" && !isImage(field)) return false;
      if (filter === "text" && field.type === "image") return false;
      return !term || groupMatches || matches(field) || matchingImages.some(image => field.id === image.id || (image.source === "page" ? field.id.startsWith(image.id.replace(/\.src$/, "") + ".") : field.type === "image-detail"));
    });
    return { ...group, fields };
  }).filter(group => group.fields.length > 0);
}

export function updateEditorField(content: HomeContent, field: EditorField, value: string) {
  if (field.source === "site") content.site[field.key as keyof HomeContent["site"]] = value;
  else if (field.source === "page") { content.pages[field.pageId] ??= {}; content.pages[field.pageId][field.key] = value; }
  else {
    const section = content.sections.find(section => section.id === field.sectionId)!;
    (field.itemIndex === undefined ? section.fields : section.items[field.itemIndex])[field.key] = value;
  }
}
