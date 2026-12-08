"use client";
import { useEffect, useRef, useState } from "react";
import { Mail, MessageSquare, Phone, X } from "lucide-react";
import { programmeName, shortEnquiryId, type EnquiryDetail } from "@/lib/dashboard-data";
import { EnquiryStatusBadge } from "./admin-dashboard";
import "./admin-pages.css";

const date = (value: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
export function AdminEnquiries({ rows }: { rows: EnquiryDetail[] }) {
  const [selected, setSelected] = useState<EnquiryDetail | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!selected) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [selected]);
  return <>{rows.length ? <div className="ad-table-scroll"><table className="ad-table ad-enquiries-table"><thead><tr><th scope="col">Enquiry</th><th scope="col">Student / Parent</th><th scope="col">Programme</th><th scope="col">Received</th><th scope="col">Status</th><th scope="col"><span className="ad-sr-only">Details</span></th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{shortEnquiryId(row.id)}</td><td><strong>{row.student_name || row.parent_name}</strong><small>{row.current_class}</small></td><td>{programmeName(row.programme)}</td><td>{date(row.created_at)}</td><td><EnquiryStatusBadge status={row.status} /></td><td><button className="ad-detail-button" onClick={() => setSelected(row)} aria-label={`View enquiry ${shortEnquiryId(row.id)}`}>View details</button></td></tr>)}</tbody></table></div> : <div className="ad-empty"><MessageSquare size={30} /><h3>No enquiries match these filters</h3><p>Try a different date range, status or student name.</p></div>}
  <dialog className="ad-enquiry-dialog" ref={dialog} onCancel={event => { event.preventDefault(); setSelected(null); }} onClick={event => { if (event.target === event.currentTarget) setSelected(null); }}>{selected && <><header><div><span>{shortEnquiryId(selected.id)}</span><h2>{selected.student_name || selected.parent_name}</h2></div><button onClick={() => setSelected(null)} aria-label="Close enquiry details"><X size={20} /></button></header><div className="ad-enquiry-detail"><EnquiryStatusBadge status={selected.status} /><dl><div><dt>Parent / guardian</dt><dd>{selected.parent_name}</dd></div><div><dt>Student</dt><dd>{selected.student_name || "Not provided"}</dd></div><div><dt>Programme</dt><dd>{programmeName(selected.programme)}</dd></div><div><dt>Current class</dt><dd>{selected.current_class}</dd></div><div><dt>Received</dt><dd>{date(selected.created_at)}</dd></div><div><dt>Preferred contact</dt><dd>{selected.preferred_contact === "whatsapp" ? "WhatsApp" : selected.preferred_contact === "email" ? "Email" : "Phone"}</dd></div></dl><div className="ad-contact-actions"><a href={`tel:${selected.phone.replace(/[^+\d]/g, "")}`}><Phone size={16} />{selected.phone}</a><a href={`mailto:${selected.email}`}><Mail size={16} />{selected.email}</a></div><section><h3>Enquiry message</h3><p>{selected.message}</p></section></div></>}</dialog></>;
}
