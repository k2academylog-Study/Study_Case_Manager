"use client";
import { PageText, usePagePreview, usePageValue } from "@/components/page-content";

import { useRef, useState, type FormEvent } from "react";
import { programmes } from "@/lib/programmes";
export function EnquiryForm({ programme = "" }: { programme?: string }) {
  const preview = usePagePreview();
  const value = usePageValue();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const requestId = useRef<string | null>(null);
  const inFlight = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    if (inFlight.current) return;
    inFlight.current = true;
    const form = event.currentTarget;
    setBusy(true); setMessage(""); setSuccess(false);
    try {
      requestId.current ??= crypto.randomUUID();
      const data = Object.fromEntries(new FormData(form));
      const response = await fetch("/api/website/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, consent: data.consent === "on", requestId: requestId.current }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Your enquiry could not be saved. Please try again.");
      setSuccess(true); setMessage(value("enquiry.success", "Your enquiry has been saved. This is an enquiry, not a confirmed admission."));
      form.reset(); requestId.current = null;
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <form className="enquiry-form" onSubmit={submit}>
    <label><PageText field="enquiry-form.EnquiryForm.14ny12i" fallback="Parent / guardian name" /><input name="parentName" required maxLength={120} autoComplete="name" /></label>
    <label><PageText field="enquiry-form.EnquiryForm.6y1a6m" fallback="Student name (optional)" /><input name="studentName" maxLength={120} autoComplete="off" /></label>
    <label><PageText field="enquiry-form.EnquiryForm.ve2mf8" fallback="Contact number" /><input name="phone" type="tel" required maxLength={25} autoComplete="tel" /></label>
    <label><PageText field="enquiry-form.EnquiryForm.1cdit03" fallback="Email address" /><input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
    <label><PageText field="enquiry-form.EnquiryForm.1hxy3u6" fallback="Current class" /><select name="currentClass" required defaultValue=""><option value="" disabled><PageText field="enquiry-form.EnquiryForm.zlht15" fallback="Select class" /></option>{[6, 7, 8, 9, 10, 11, 12].map(c => <option key={c} value={`Class ${c}`}><PageText field="enquiry-form.EnquiryForm.mgtyu7" fallback="Class" /> {c}</option>)}<option value="Other"><PageText field="enquiry-form.EnquiryForm.ukzedx" fallback="Other" /></option></select></label>
    <label><PageText field="enquiry-form.EnquiryForm.1dve83g" fallback="Interested programme" /><select name="programme" required defaultValue={programme}><option value="" disabled><PageText field="enquiry-form.EnquiryForm.1mmwe2j" fallback="Select programme" /></option>{programmes.map(p => <option value={p.slug} key={p.slug}><PageText scope="enquiry-form.EnquiryForm" fallback={p.name} /></option>)}<option value="general"><PageText field="enquiry-form.EnquiryForm.cvkeeu" fallback="General enquiry" /></option></select></label>
    <label className="full"><PageText field="enquiry-form.EnquiryForm.1asuvwb" fallback="Preferred contact method" /><select name="preferredContact" defaultValue="phone"><option value="phone"><PageText field="enquiry-form.EnquiryForm.kb2lhr" fallback="Phone" /></option><option value="email"><PageText field="enquiry-form.EnquiryForm.inbfc7" fallback="Email" /></option><option value="whatsapp"><PageText field="enquiry-form.EnquiryForm.1d5zzif" fallback="WhatsApp" /></option></select></label>
    <label className="full"><PageText field="enquiry-form.EnquiryForm.yydla1" fallback="How can we help?" /><textarea name="message" rows={4} required maxLength={2000} placeholder={value("enquiry.placeholder", "Tell us about your academic enquiry. Please do not include medical or psychological information.")} /></label>
    <label className="honey" aria-hidden="true"><PageText field="enquiry-form.EnquiryForm.dc7alm" fallback="Website" /><input name="website" tabIndex={-1} autoComplete="off" /></label>
    <label className="full consent"><input type="checkbox" name="consent" required /><span><PageText field="enquiry-form.EnquiryForm.10vz7lx" fallback="I agree that K2 Academy may store these details and contact me about this enquiry using my preferred method. This consent covers this enquiry and does not subscribe me to promotional messages." /></span></label>
    <button className="button red" disabled={busy || preview} type="submit"><PageText scope="enquiry-form.EnquiryForm" fallback={busy ? "Saving enquiry…" : "Submit enquiry"} /></button>
    {message && <p className={`full form-message ${success ? "" : "error"}`} role={success ? "status" : "alert"}>{message}</p>}
  </form>;
}
