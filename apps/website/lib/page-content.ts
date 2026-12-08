import { z } from "zod";
import controls from "./page-fields.json";
import { aboutCopy, whyCopy, whyViewCopy } from "./academy-copy";
import { journey, programmes } from "./programmes";
import { programmeCopy } from "./programme-copy";
import { contentFieldId } from "./page-content-values";
export { contentFieldId, pageFieldValue, type PageValues } from "./page-content-values";

export type PageField = { id: string; label: string; type: string; value: string };
const groups: Record<string, PageField[]> = structuredClone(controls);
function texts(scope: string, values: unknown) {
  groups[scope] ??= [];
  if (typeof values === "string") {
    const id = contentFieldId(scope, values);
    if (!groups[scope].some(field => field.id === id)) groups[scope].push({ id, label: values.length > 100 ? `Paragraph · ${values.slice(0,65)}` : values, type: values.length > 100 ? "paragraph" : "text", value: values });
  } else if (Array.isArray(values)) values.forEach(value => texts(scope, value));
}
texts("copy.about", [aboutCopy.eyebrow, aboutCopy.text, aboutCopy.sections]);
texts("copy.why", [whyCopy.eyebrow, whyCopy.text, whyCopy.sections, whyViewCopy]);
texts("copy.journey", journey);
texts("programme.names", "Foundation");
texts("enquiry-form.EnquiryForm", programmes.map(programme => programme.name));
texts("enquiry-form.EnquiryForm", ["Saving enquiry…", "Submit enquiry"]);
groups["enquiry-form.EnquiryForm"].push({ id: "enquiry.success", label: "Successful enquiry message", type: "paragraph", value: "Your enquiry has been saved. This is an enquiry, not a confirmed admission." });
groups["achievements.TopScorers"].push({ id: "achievements.TopScorers.sample-label", label: "Sample result label", type: "text", value: "Sample result" });
groups["navigation.Navigation"].push({ id: "navigation.Navigation.mark-number", label: "Text logo numeral", type: "text", value: "2" }, { id: "navigation.Navigation.skip", label: "Skip navigation link", type: "text", value: "Skip to content" });
groups["enquiry-form.EnquiryForm"].push({ id: "enquiry.placeholder", label: "Message placeholder", type: "paragraph", value: "Tell us about your academic enquiry. Please do not include medical or psychological information." });
groups["catalogue.monitoring"].push(
  { id: "monitoring.overall", label: "Illustrative overall performance", type: "text", value: "86" },
  { id: "monitoring.change", label: "Illustrative performance change", type: "text", value: "↑ 7%" },
);
groups["catalogue.monitoring"].forEach(field => { if (/^\d+%$/.test(field.value)) field.type = "percentage"; });
texts("catalogue.results", ["VERIFIED ACHIEVEMENTS", "Verified student results and approved improvement stories will be published here.", ...["CBSE Class 10", "CBSE Class 12", "JEE", "NEET", "Academic improvement"].flatMap(category => [category.toUpperCase(), `Approved ${category} results will appear here when available.`])]);
groups["approach-page.ApproachPageContent"].push(
  { id: "approach.description", label: "Opening description", type: "paragraph", value: "A thoughtful cycle of understanding, teaching, practice and review helps make academic goals more manageable." },
  { id: "approach.eyebrow", label: "Opening label", type: "text", value: "THE K2 APPROACH" },
);
function image(scope: string, key: string, label: string, src: string, alt: string, credit = "Sample photography · Unsplash", position = "center") {
  groups[scope] ??= [];
  for (const [suffix, type, value] of [["src", "image", src], ["alt", "text", alt], ["credit", "caption", credit], ["position", "position", position]]) groups[scope].push({ id: `${key}.${suffix}`, label: `${label} · ${suffix === "src" ? "Image" : suffix === "alt" ? "Description" : suffix === "credit" ? "Credit" : "Position"}`, type, value });
}
image("about.brand", "about.watermark", "Logo watermark", "/images/k2-logo-watermark.png", "", "");
image("about.backgrounds", "about.philosophy", "Philosophy quote banner background", "/images/books.jpg", "", "");
image("home.backgrounds", "home.introduction", "Introduction background", "/images/classroom.jpg", "", "Background: sample photography | Unsplash", "center 42%");
image("home.backgrounds", "home.journey", "Learning journey background", "/images/books.jpg", "", "Background: sample photography | Unsplash");
image("admission.background", "admission.background", "Admission banner background", "/images/classroom.jpg", "", "", "center 45%");
for (const programme of programmes) {
  const scope = `course.${programme.slug}`;
  texts(scope, [programme.name, programme.category, programme.description, programme.subjects, programmeCopy[programme.slug].overview, programmeCopy[programme.slug].suitedFor, programmeCopy[programme.slug].focus]);
  image(scope, `${scope}.hero`, "Opening photograph", `/images/${programme.slug === "foundation" ? "learning" : programme.slug === "jee" ? "books" : "study"}.jpg`, `Sample educational photograph for ${programme.name}`);
  texts("programme.names", [programme.name, programme.category, programme.description]);
}
const directoryImages = ["learning.jpg", "classroom.jpg", "study.jpg", "books.jpg", "together.jpg", "academy-campus.png"];
programmes.forEach((p, index) => image("directory.images", `directory.${index}`, p.name, `/images/${directoryImages[index]}`, `${index === 5 ? "Illustrative campus image" : "Sample learning photograph"} for ${p.name}`, index === 5 ? "Illustrative image | AI-generated" : "Sample photography | Unsplash"));

const scopeNames: Record<string, string> = {
  "about-page.AboutPageContent": "Opening, story and philosophy", "copy.about": "Academy description and story",
  "about.brand": "Logo watermark", "about.backgrounds": "Philosophy quote banner background", "academy-story.AboutStory": "Purpose, values and families",
  "why-page.WhyPageContent": "Opening and listening section", "copy.why": "Academy description and six principles",
  "academy-story.WhyLearningSupport": "Learning support and guidance", "why-principles.WhyPrinciples": "Principles",
  "approach-page.ApproachPageContent": "Opening and learning journey", "copy.journey": "Learning steps",
  "programme-opening.ProgrammeOpening": "Opening and pathway links", "route-programmes.Page": "Programme directory heading",
  "programme.names": "Programme names and descriptions", "directory.images": "Programme card images",
  "programme-guide.ProgrammeGuide": "Choosing a programme and FAQs", "programme-guide.ProgrammeLearning": "Learning information",
  "route-programmes--slug-.Page": "Programme layout and enquiry text", "programme-card.ProgrammeCard": "Programme card link text",
  "achievements.AcademyBanner": "Opening banner", "achievements.MonitoringSupport": "Monitoring and psychologist support",
  "achievements.TopScorers": "Result notices", "route-achievements.Achievements": "Closing call to action",
  "route-faculty.Page": "Faculty introduction and teaching philosophy", "faculty-subjects.FacultySubjects": "Subject support",
  "route-gallery.Page": "Gallery introduction", "gallery.Gallery": "Photo collection and lightbox",
  "route-result.Page": "Results introduction and learning story", "results-directory.ResultsDirectory": "Results directory",
  "route-contact.Page": "Contact introduction and images", "route-admissions.Page": "Admissions introduction and next steps",
  "enquiry-form.EnquiryForm": "Enquiry form labels", "navigation.Navigation": "Navigation labels",
  "website-footer.WebsiteFooter": "Footer links and headings", "admission-callout.AdmissionCallout": "Closing admission banner",
  "admission.background": "Closing banner background", "home.backgrounds": "Section backgrounds",
  "achievements.ProgrammeRibbon": "Featured programmes", "catalogue.gallery": "Gallery photographs",
  "catalogue.faculty": "Subject descriptions", "catalogue.results": "Result categories and notices",
  "catalogue.programme-guide": "Programme guidance and FAQs", "catalogue.about": "Academy values",
  "catalogue.monitoring": "Monitoring illustration and support labels", "catalogue.navigation": "Menu links",
};
const closing = ["admission-callout.AdmissionCallout", "admission.background"];
export const websitePages = [
  { id: "/", name: "Home", scopes: ["achievements.ProgrammeRibbon", "achievements.TopScorers", "programme-card.ProgrammeCard", "home.backgrounds"] },
  { id: "/about", name: "About us", scopes: ["about-page.AboutPageContent", "copy.about", "about.brand", "about.backgrounds", "academy-story.AboutStory", "catalogue.about", ...closing] },
  { id: "/why-choose-us", name: "Why K2", scopes: ["why-page.WhyPageContent", "copy.why", "academy-story.WhyLearningSupport", ...closing] },
  { id: "/programmes", name: "Programmes", scopes: ["programme-opening.ProgrammeOpening", "route-programmes.Page", "programme.names", "directory.images", "programme-card.ProgrammeCard", "programme-guide.ProgrammeGuide", "catalogue.programme-guide"] },
  ...programmes.map(p => ({ id: `/programmes/${p.slug}`, name: p.name, scopes: [`course.${p.slug}`, "route-programmes--slug-.Page", "programme-guide.ProgrammeLearning", "catalogue.learning"] })),
  { id: "/our-approach", name: "Our approach", scopes: ["approach-page.ApproachPageContent", "copy.journey", ...closing] },
  { id: "/achievements", name: "Achievements", scopes: ["achievements.AcademyBanner", "achievements.MonitoringSupport", "catalogue.monitoring", "achievements.TopScorers", "route-achievements.Achievements"] },
  { id: "/faculty", name: "Faculty", scopes: ["route-faculty.Page", "faculty-subjects.FacultySubjects", "catalogue.faculty"] },
  { id: "/result", name: "Results", scopes: ["route-result.Page", "results-directory.ResultsDirectory", "catalogue.results"] },
  { id: "/gallery", name: "Gallery", scopes: ["route-gallery.Page", "gallery.Gallery", "catalogue.gallery"] },
  { id: "/admissions", name: "Admissions", scopes: ["route-admissions.Page", "enquiry-form.EnquiryForm"] },
  { id: "/contact", name: "Contact", scopes: ["route-contact.Page", "enquiry-form.EnquiryForm"] },
  { id: "shared", name: "Header, footer & branding", scopes: ["navigation.Navigation", "catalogue.navigation", "website-footer.WebsiteFooter"] },
];
export function pageGroups(pageId: string) {
  return (websitePages.find(page => page.id === pageId)?.scopes ?? []).map(scope => ({ id: scope, name: scopeNames[scope] ?? (scope.startsWith("course.") ? "Programme text and opening image" : "Page content"), fields: groups[scope] ?? [] })).filter(group => group.fields.length);
}
export function pageFields(pageId: string) { return pageGroups(pageId).flatMap(group => group.fields); }
export const pageValuesSchema = z.record(z.string(), z.record(z.string().max(160), z.string().max(4000))).superRefine((pages, ctx) => {
  for (const [pageId, values] of Object.entries(pages)) {
    if (!websitePages.some(page => page.id === pageId)) { ctx.addIssue({ code: "custom", path: [pageId], message: "Unknown website page." }); continue; }
    const allowed = new Map(pageFields(pageId).map(field => [field.id, field]));
    for (const [key, value] of Object.entries(values)) {
      const field = allowed.get(key);
      if (!field) { ctx.addIssue({ code: "custom", path: [pageId, key], message: "Unknown page content field." }); continue; }
      if (field.type === "image" && !(/^\/images\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(value) || /^\/api\/website\/media\/[0-9a-f-]{36}$/.test(value))) ctx.addIssue({ code: "custom", path: [pageId, key], message: "Choose an approved website image." });
      if (field.type === "position" && !/^(center|top|bottom|left|right|\d{1,3}%)( (center|top|bottom|left|right|\d{1,3}%))?$/.test(value)) ctx.addIssue({ code: "custom", path: [pageId, key], message: "Choose an image position." });
      if (field.type === "percentage" && !/^(?:100(?:\.0+)?|(?:[0-9]|[1-9][0-9])(?:\.\d{1,2})?)%$/.test(value)) ctx.addIssue({ code: "custom", path: [pageId, key], message: "Enter a percentage from 0% to 100%." });
    }
  }
});
