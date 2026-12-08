export type PageValues = Record<string, Record<string, string>>;

export function contentFieldId(scope: string, text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return `${scope}.${(hash >>> 0).toString(36)}`;
}

export function pageFieldValue(pages: PageValues, pageId: string, field: string, fallback: string) {
  return pages[pageId]?.[field] ?? fallback;
}
