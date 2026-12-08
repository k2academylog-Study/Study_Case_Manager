"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpRight, BookOpen, Check, Eye, Globe, Image, Plus, Save, Search, ShieldCheck, Trash2 } from "lucide-react";
import { defaultHome, fieldNames, homeSchema, sectionNames, type HomeContent } from "@/lib/home-content";
import { pageGroups, websitePages, type PageField } from "@/lib/page-content";
import { editorGroups, filterEditorGroups, updateEditorField, type ContentFilter, type EditorField } from "@/lib/editor-content";
import type { HomeState } from "@/lib/home-store";
import { ImageField } from "./image-field";
import { AdminShell, editorSection } from "./admin-shell";
import "./website-editor.css";

type Props = { initial: HomeState; initialPage: string; username: string; enquiryCount: number; mediaImages?: string[]; revisions: { id: string; version: number; created_at: string }[]; audit: { action: string; detail: string; created_at: string }[] };
export function WebsiteEditor({ initial, initialPage, username, enquiryCount, mediaImages = [], revisions, audit }: Props) {
  const router = useRouter();
  const [content, setContent] = useState<HomeContent>(initial.draft), [version, setVersion] = useState(initial.version);
  const [publishedVersion, setPublishedVersion] = useState(initial.published_version);
  const [pageId, setPageId] = useState(websitePages.some(page => page.id === initialPage) ? initialPage : "/");
  const [active, setActive] = useState("all"), [dirty, setDirty] = useState(false);
  const [contentFilter, setContentFilter] = useState<ContentFilter>("all");
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState(""), [error, setError] = useState(false), [search, setSearch] = useState("");
  const [revisionId, setRevisionId] = useState("");
  useEffect(() => { if (!dirty) { setContent(initial.draft); setVersion(initial.version); setPublishedVersion(initial.published_version); } }, [initial]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function change(update: (draft: HomeContent) => void) {
    setContent(previous => { const next = structuredClone(previous); update(next); return next; }); setDirty(true); setMessage("");
  }
  function selectPage(id: string, section?: string) {
    setPageId(id); setActive(section ?? "all"); setSearch(""); setContentFilter("all");
    window.history.replaceState(null, "", `/admin/editor?page=${encodeURIComponent(id)}`);
  }
  async function action(name: "save" | "publish" | "discard" | "restore") {
    if (busy || uploading) return;
    if (name === "save") {
      const parsed = homeSchema.safeParse(content);
      if (!parsed.success) { setError(true); setMessage(`${parsed.error.issues[0].path.join(" → ")}: ${parsed.error.issues[0].message}`); return; }
    }
    if (name === "publish" && !window.confirm("Publish all saved website changes? This includes drafts saved on other pages.")) return;
    if (name === "discard" && !window.confirm("Replace all website drafts and unsaved edits with the published website content?")) return;
    if (name === "restore" && !window.confirm("Restore this website revision as a draft? Review it before publishing.")) return;
    setBusy(true); setMessage(""); setError(false);
    try {
      const response = await fetch("/api/website/admin/content", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: name, version, ...(name === "save" ? { content } : {}), ...(name === "restore" ? { revisionId } : {}) }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      setVersion(result.version); setPublishedVersion(result.published_version); setDirty(false);
      setMessage(name === "publish" ? "Website published. All saved page changes are now live." : name === "save" ? "Website draft saved. Preview your pages before publishing." : "Website draft updated. Review the affected pages before publishing.");
      router.refresh();
    } catch (e) { setError(true); setMessage(e instanceof Error ? e.message : "Please try again."); }
    finally { setBusy(false); }
  }
  const page = websitePages.find(page => page.id === pageId)!;
  const groups = pageGroups(pageId);
  const sectionIndex = pageId === "/" ? content.sections.findIndex(section => section.id === active) : -1;
  const section = content.sections[sectionIndex];
  const branding = pageId === "shared" && active === "branding";
  const group = groups.find(group => group.id === active);
  const title = branding ? "Branding and academy identity" : section ? sectionNames[active] : group?.name ?? "Page content";
  const positions = ["center", "center top", "center bottom", "10% center", "50% center", "90% center", "center 18%", "center 42%"];
  function homeField(key: string, value: string, update: (value: string) => void, prefix: string) {
    const label = prefix.startsWith("achievements-") && key === "name" ? "Student name" : prefix.startsWith("achievements-") && key === "title" ? "Examination" : prefix === "hero" && key === "photo" ? "Slideshow photograph 1" : fieldNames[key] ?? key;
    if (["photo", "background", "logo"].includes(key)) return <ImageField images={mediaImages} key={prefix + key} value={value} label={label} onChange={update} onUploading={setUploading} allowEmpty={key === "logo" || prefix.startsWith("achievements-")} emptyLabel={prefix.startsWith("achievements-") ? "Use student initials" : undefined} />;
    if (key === "photoPosition" || key === "status") return <label key={prefix + key}>{label}<select value={value} onChange={event => update(event.target.value)}>{(key === "status" ? ["Sample", "Verified"] : [...new Set([...positions, value])]).map(option => <option key={option}>{option}</option>)}</select>{key === "status" && <small>Use Sample for demonstration results; publish verified results with permission.</small>}</label>;
    const multiline = ["description", "body", "note", "footerIntro"].includes(key);
    return <label key={prefix + key} className={multiline ? "wa-wide" : ""}>{label}{multiline ? <textarea rows={4} value={value} maxLength={4000} onChange={event => update(event.target.value)} /> : <input value={value} maxLength={key === "name" ? 80 : key === "strapline" ? 120 : ["topline", "tagline"].includes(key) ? 200 : 4000} onChange={event => update(event.target.value)} />}{(key.endsWith("Href") || key === "href") && <small>Use a website path such as /admissions.</small>}</label>;
  }
  function pageField(field: PageField, targetPage = pageId) {
    const value = content.pages[targetPage]?.[field.id] ?? field.value;
    const update = (value: string) => change(draft => { draft.pages[targetPage] ??= {}; draft.pages[targetPage][field.id] = value; });
    if (field.type === "image") return <ImageField images={mediaImages} key={field.id} value={value} label={field.label} onChange={update} onUploading={setUploading} />;
    return <label key={field.id} className={field.type === "paragraph" ? "wa-wide" : ""}>{field.label}{field.type === "paragraph" ? <textarea value={value} rows={5} maxLength={4000} onChange={event => update(event.target.value)} /> : field.type === "position" ? <select value={value} onChange={event => update(event.target.value)}>{[...new Set([...positions, value])].map(position => <option key={position}>{position}</option>)}</select> : <input value={value} maxLength={4000} onChange={event => update(event.target.value)} />}</label>;
  }
  const catalogue = editorGroups(content, pageId);
  const visibleGroups = filterEditorGroups(catalogue, search, contentFilter);
  function catalogueField(field: EditorField) {
    if (field.source === "page") return pageField(field, field.pageId);
    return homeField(field.key, field.value, value => change(draft => updateEditorField(draft, field, value)), field.sectionId ? `${field.sectionId}${field.itemIndex === undefined ? "" : `-${field.itemIndex}`}` : "site");
  }
  const matchingFields = (group?.fields ?? []).filter(field => !search || `${field.label} ${content.pages[pageId]?.[field.id] ?? field.value}`.toLowerCase().includes(search.toLowerCase()));
  function pageControls() {
    const included = new Set<string>();
    return matchingFields.map(field => {
      if (included.has(field.id)) return null;
      if (field.type !== "image") return pageField(field);
      const prefix = field.id.slice(0, -4);
      const details = group!.fields.filter(other => other.id !== field.id && other.id.startsWith(prefix + "."));
      details.forEach(detail => included.add(detail.id));
      return <div className="wa-media-settings wa-wide" key={field.id}>{pageField(field)}<div className="wa-media-copy">{details.map(field => pageField(field))}</div></div>;
    });
  }
  return <AdminShell section={editorSection(pageId)} username={username} onNavigate={(event, href) => {
    if (href.startsWith("/admin/editor?")) {
      event.preventDefault(); selectPage(new URL(href, window.location.origin).searchParams.get("page") ?? "/");
    } else if (dirty && !window.confirm("You have unsaved website edits. Leave this editor?")) event.preventDefault();
  }}><div className="wa-workspace wa-page-studio">
    <div className="wa-main"><header className="wa-header"><div><span className="wa-kicker">K2 ACADEMY / WEBSITE ADMIN</span><h1>{page.name}</h1><p className="wa-page-path">{pageId === "shared" ? "Used across the website" : pageId}</p></div><div className="wa-page-actions"><Link className="wa-button wa-ghost" href="/admin/password">Change password</Link><Link className="wa-button wa-ghost" href={pageId === "shared" ? "/" : pageId} target="_blank" rel="noreferrer">View page<ArrowUpRight size={16} /></Link></div></header>
      <div className="wa-edit-selectors"><label>Choose a page<select aria-label="Choose a page" value={pageId} onChange={event => selectPage(event.target.value)}>{websitePages.map(page => <option key={page.id} value={page.id}>{page.name}</option>)}</select></label><label>Edit section<select aria-label="Edit section" value={active} onChange={event => { setActive(event.target.value); setSearch(""); }}><option value="all">All text &amp; images on this page</option>{pageId === "shared" && <option value="branding">Branding and academy identity</option>}{pageId === "/" && content.sections.map(section => <option key={section.id} value={section.id}>{sectionNames[section.id]}{!section.enabled ? " (hidden)" : ""}</option>)}{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>{pageId === "/achievements" && <button className="wa-button wa-ghost" onClick={() => selectPage("/", "achievements")}>Edit shared top scorers</button>}</div>
      <div className="wa-overview"><div><small>EDITING PAGE</small><strong className="wa-page-name">{page.name}</strong></div><div><small>DRAFT VERSION</small><strong>{version}</strong></div><div><small>PUBLISHED VERSION</small><strong>{publishedVersion}</strong></div><div><small>WEBSITE ENQUIRIES</small><strong>{enquiryCount}</strong></div></div>
      <div className="wa-toolbar"><span className={`wa-status ${dirty ? "unsaved" : ""}`}>{dirty ? "Unsaved edits" : version !== publishedVersion ? "Saved draft · Not published" : "Published version"}</span><div><button className="wa-button wa-ghost" disabled={!dirty || busy || uploading} onClick={() => action("save")}><Save size={16} />Save draft</button><Link className="wa-button wa-ghost" aria-disabled={dirty || uploading} onClick={event => { if (dirty || uploading) event.preventDefault(); }} href={`/admin/preview?page=${encodeURIComponent(pageId === "shared" ? "/" : pageId)}`} target="_blank" rel="noreferrer"><Eye size={16} />Preview this page</Link><button className="wa-button" disabled={dirty || busy || uploading || version === publishedVersion} onClick={() => action("publish")}><Check size={16} />Publish website</button></div></div>
      <p className="wa-publish-note">Move between pages to edit their content. Save draft keeps changes private; Publish website makes all saved page changes live.</p>
      {message && <p className={`wa-message ${error ? "wa-error" : ""}`} role={error ? "alert" : "status"}>{message}</p>}
      <div className="wa-content-finder"><label><Search size={18} /><span className="wa-sr-only">Search all text and images on this page</span><input type="search" aria-label="Search all text and images on this page" placeholder="Search any heading, paragraph, image or section..." value={search} onChange={event => { setSearch(event.target.value); setActive("all"); }} /></label><div role="group" aria-label="Content type">{(["all", "text", "images"] as const).map(filter => <button key={filter} aria-pressed={contentFilter === filter && active === "all"} onClick={() => { setContentFilter(filter); setActive("all"); }}>{filter === "all" ? "All content" : filter === "text" ? "Text" : "Images"}</button>)}</div></div>
      {active === "all" ? <section className="wa-catalogue" aria-label="Page content catalogue"><div className="wa-catalogue-heading"><h2>{contentFilter === "images" ? "Images & backgrounds" : "All page content"}</h2><p>{visibleGroups.reduce((sum, group) => sum + group.fields.length, 0)} editable fields. Open a section to edit it. Shared content is labelled.</p></div>{!visibleGroups.length && <p role="status">No matching content. Try another word or choose another page.</p>}{visibleGroups.map(entry => <details className="wa-content-group" key={`${pageId}:${entry.id}:${search}:${contentFilter}`} open={Boolean(search) || contentFilter !== "all" || undefined}><summary><span>{entry.name}</span><span className="wa-group-count">{entry.shared ? "Shared / " : ""}{entry.fields.length} fields</span></summary>{entry.shared && <p className="wa-shared-note">Changes here also appear on {entry.id.startsWith("home.") ? "Home and Achievements" : "every page using this header or footer"}.</p>}<fieldset disabled={busy || uploading} className="wa-fieldset"><div className="wa-field-grid">{entry.fields.map(field => <div className={field.type === "paragraph" ? "wa-wide" : "wa-catalogue-field"} key={field.id}>{catalogueField(field)}</div>)}</div></fieldset></details>)}</section> : <section className="wa-editor"><div className="wa-editor-title"><div><p className="wa-kicker">{page.name} / CONTENT</p><h2>{title}</h2></div>{section ? <label className="wa-toggle"><input type="checkbox" checked={section.enabled} disabled={busy || uploading} onChange={event => change(draft => { draft.sections[sectionIndex].enabled = event.target.checked; })} />Show section</label> : group && <label className="wa-field-search"><Search size={15} /><input type="search" aria-label="Find text or image on this section" placeholder="Find text or image…" value={search} onChange={event => setSearch(event.target.value)} /></label>}</div>
      <fieldset disabled={busy || uploading} className="wa-fieldset"><div className="wa-field-grid">
        {branding ? Object.keys(defaultHome.site).map(key => homeField(key, content.site[key as keyof HomeContent["site"]], value => change(draft => { draft.site[key as keyof HomeContent["site"]] = value; }), "site")) : section ? Object.keys(defaultHome.sections.find(row => row.id === section.id)!.fields).map(key => homeField(key, section.fields[key], value => change(draft => { draft.sections[sectionIndex].fields[key] = value; }), section.id)) : pageControls()}
      </div>{group && !matchingFields.length && <p className="wa-muted">No matching fields in this section.</p>}
      {section && <><div className="wa-order"><strong>Section position</strong><button className="wa-button wa-ghost" disabled={sectionIndex === 0} onClick={() => change(draft => { [draft.sections[sectionIndex - 1], draft.sections[sectionIndex]] = [draft.sections[sectionIndex], draft.sections[sectionIndex - 1]]; })}><ArrowUp size={15} />Move up</button><button className="wa-button wa-ghost" disabled={sectionIndex === content.sections.length - 1} onClick={() => change(draft => { [draft.sections[sectionIndex + 1], draft.sections[sectionIndex]] = [draft.sections[sectionIndex], draft.sections[sectionIndex + 1]]; })}><ArrowDown size={15} />Move down</button></div>
      {section.items.length > 0 && <div className="wa-items"><div className="wa-items-head"><h3>{section.id === "hero" ? "Slideshow photographs 2 to 4" : section.id === "achievements" ? "Top scorers · shared with Achievements" : "Section items"}</h3><button className="wa-button wa-ghost" disabled={section.id === "hero" || section.items.length >= 12} onClick={() => change(draft => { const template = draft.sections[sectionIndex].items[0]; draft.sections[sectionIndex].items.push(Object.fromEntries(Object.entries(template).map(([key, value]) => [key, key === "title" ? "New item" : key === "href" ? "/admissions" : key.startsWith("photo") ? value : key === "status" ? "Sample" : key === "name" ? "New student" : key === "year" ? String(new Date().getFullYear()) : key === "score" ? "0" : key === "detail" ? "Score" : ""]))); })}><Plus size={15} />Add item</button></div>
      {section.items.map((item, index) => <div className="wa-item" key={`${active}-${index}`}><div className="wa-item-head"><strong>{index + 1}. {item.title}</strong><div><button aria-label={`Move item ${index + 1} up`} disabled={index === 0} onClick={() => change(draft => { const list = draft.sections[sectionIndex].items; [list[index - 1], list[index]] = [list[index], list[index - 1]]; })}><ArrowUp size={16} /></button><button aria-label={`Move item ${index + 1} down`} disabled={index === section.items.length - 1} onClick={() => change(draft => { const list = draft.sections[sectionIndex].items; [list[index + 1], list[index]] = [list[index], list[index + 1]]; })}><ArrowDown size={16} /></button><button aria-label={`Remove item ${index + 1}`} disabled={section.id === "hero" || section.items.length === 1} onClick={() => change(draft => { draft.sections[sectionIndex].items.splice(index, 1); })}><Trash2 size={16} /></button></div></div><div className="wa-field-grid">{Object.entries(item).map(([key, value]) => homeField(key, value, next => change(draft => { draft.sections[sectionIndex].items[index][key] = next; }), `${active}-${index}`))}</div></div>)}</div>}</>}
      </fieldset></section>}
      <section className="wa-history"><div><p className="wa-kicker">WEBSITE HISTORY</p><h2>Restore a saved draft</h2><p>Revisions include the website’s pages, branding and Home sections. Preview before publishing a restored revision.</p><div className="wa-restore"><select aria-label="Revision to restore" value={revisionId} onChange={event => setRevisionId(event.target.value)}><option value="">Choose a revision</option>{revisions.map(revision => <option key={revision.id} value={revision.id}>Version {revision.version} · {new Date(revision.created_at).toLocaleString()}</option>)}</select><button className="wa-button wa-ghost" disabled={!revisionId || busy || uploading} onClick={() => action("restore")}>Restore draft</button></div><button className="wa-text-button" disabled={busy || uploading} onClick={() => action("discard")}>Replace all drafts with published content</button></div><div><p className="wa-kicker">RECENT ACTIVITY</p><h2>Website audit log</h2><ul>{audit.map((event, index) => <li key={index}><strong>{event.action.replaceAll("_", " ")}</strong><small>{event.detail} · {new Date(event.created_at).toLocaleString()}</small></li>)}</ul></div></section>
    </div>
  </div></AdminShell>;
}
