"use client";
import { useState } from "react";
import { Upload } from "lucide-react";
import { imageOptions } from "@/lib/home-content";
export function ImageField({ value, label, onChange, onUploading, images = [], allowEmpty = false, emptyLabel = "Use the K2 text mark" }: { value: string; label: string; onChange: (value: string) => void; onUploading: (value: boolean) => void; images?: string[]; allowEmpty?: boolean; emptyLabel?: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <div className="wa-image-field"><label>{label}<select value={value} onChange={event => onChange(event.target.value)}>{allowEmpty && <option value="">{emptyLabel}</option>}{[...new Set([...imageOptions, ...images])].map(path => <option key={path} value={path}>{path.startsWith('/api/') ? `Uploaded image ${path.slice(-8)}` : path.split('/').pop()?.replace(/\.(jpg|png|webp)$/, '')} · library</option>)}{value && !imageOptions.includes(value) && !images.includes(value) && <option value={value}>Uploaded website image</option>}</select></label>{value && <img src={value} alt={`${label} preview`} />}<label className="wa-upload"><Upload size={16} />{busy ? "Processing image…" : "Upload an approved image"}<input disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={async event => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    setError(""); setBusy(true); onUploading(true);
    try {
      if (file.size > 5000000) throw new Error("Choose an image below 5 MB.");
      const data = new FormData(); data.set("image", file);
      const response = await fetch("/api/website/admin/media", { method: "POST", body: data });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      onChange(result.src);
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed."); }
    finally { setBusy(false); onUploading(false); }
  }} /></label><small>JPEG, PNG or WebP, up to 5 MB. Only upload images you have permission to publish. Add an image description and review its credit.</small>{error && <p className="wa-message wa-error" role="alert">{error}</p>}</div>;
}
