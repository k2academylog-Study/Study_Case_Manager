"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Image, Upload } from "lucide-react";
import { imageOptions } from "@/lib/home-content";
import "./admin-pages.css";

export function AdminMedia({ images }: { images: { id: string; created_at: string }[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState(false);
  const [tab, setTab] = useState<"uploads" | "included">("uploads");
  const photos = tab === "uploads" ? images.map(image => ({ id: image.id, src: `/api/website/media/${image.id}`, name: `Website image ${image.id.slice(0,8)}`, date: new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(image.created_at)) })) : imageOptions.map(src => ({ id: src, src, name: src.split('/').pop()!.replace(/\.(png|jpg|webp)$/, "").replaceAll("-", " "), date: "Included website image" }));
  return <div><header className="ad-page-header"><div><h1>Media Library</h1><p>Upload approved photographs and choose them in any page editor.</p></div><button className="wa-button ad-primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />{busy ? "Uploading…" : "Upload image"}</button><input ref={input} className="ad-sr-only" tabIndex={-1} type="file" accept="image/jpeg,image/png,image/webp" onChange={async event => {
    const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
    setBusy(true); setError(false); setMessage("");
    try {
      if (file.size > 5000000) throw new Error("Choose an image below 5 MB.");
      const body = new FormData(); body.set("image", file);
      const response = await fetch("/api/website/admin/media", { method: "POST", body }); const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Image upload failed.");
      setMessage("Image uploaded. It is now available in your page editors."); setTab("uploads"); router.refresh();
    } catch (error) { setError(true); setMessage(error instanceof Error ? error.message : "Image upload failed."); }
    finally { setBusy(false); }
  }} /></header><div className="ad-library-tabs" role="group" aria-label="Media collection"><button aria-pressed={tab === "uploads"} onClick={() => setTab("uploads")}>Uploads <span>{images.length}</span></button><button aria-pressed={tab === "included"} onClick={() => setTab("included")}>Included images</button></div>{message && <p className={`wa-message ${error ? "wa-error" : ""}`} role={error ? "alert" : "status"}>{message}</p>}{photos.length ? <div className="ad-media-grid">{photos.map(photo => <article className="ad-panel ad-media-card" key={photo.id}><a href={photo.src} target="_blank" rel="noreferrer" aria-label={`Open ${photo.name}`}><img src={photo.src} alt={photo.name} loading="lazy" /></a><div><h2>{photo.name}</h2><p>{photo.date}</p><button className="ad-detail-button" onClick={async () => { try { await navigator.clipboard.writeText(photo.src); setError(false); setMessage("Image link copied."); } catch { setError(true); setMessage("Could not copy the link. Open the image to copy its address."); } }}><Copy size={13} />Copy image link</button></div></article>)}</div> : <section className="ad-panel ad-empty"><Image size={32} /><h3>Your image library starts here</h3><p>Upload a JPEG, PNG or WebP image, up to 5 MB.</p></section>}</div>;
}
