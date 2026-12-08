"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowUpRight, Award, BookOpen, FileText, Home, Images, LayoutDashboard, Menu, MessageSquare, ShieldCheck, Users, X } from "lucide-react";
import { AdminLogout } from "./admin-auth";
import "./admin-shell.css";

const items = [
  { id: "dashboard", label: "Dashboard", href: "/admin/dashboard", Icon: LayoutDashboard },
  { id: "homepage", label: "Homepage", href: "/admin/editor?page=%2F", Icon: Home },
  { id: "programmes", label: "Programmes", href: "/admin/editor?page=%2Fprogrammes", Icon: BookOpen },
  { id: "achievements", label: "Achievements", href: "/admin/editor?page=%2Fachievements", Icon: Award },
  { id: "gallery", label: "Gallery", href: "/admin/editor?page=%2Fgallery", Icon: Images },
  { id: "enquiries", label: "Enquiries", href: "/admin/enquiries", Icon: MessageSquare },
  { id: "faculty", label: "Faculty & Team", href: "/admin/editor?page=%2Ffaculty", Icon: Users },
  { id: "content", label: "Content Pages", href: "/admin/content", Icon: FileText },
  { id: "media", label: "Media Library", href: "/admin/media", Icon: Images },
  { id: "users", label: "Users & Roles", href: "/admin/users", Icon: ShieldCheck },
];
export function editorSection(page: string) { return page === "/" ? "homepage" : page.startsWith("/programmes") ? "programmes" : page === "/achievements" ? "achievements" : page === "/gallery" ? "gallery" : page === "/faculty" ? "faculty" : "content"; }
export function AdminShell({ section, username, children, onNavigate }: { section: string; username: string; children: ReactNode; onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; trigger.current?.focus(); };
  }, [open]);
  const brand = <Link className="ad-brand" href="/admin/dashboard" onClick={event => { onNavigate?.(event, "/admin/dashboard"); setOpen(false); }}><span className="ad-brand-mark">K2</span><span>Academy<small>Admin Portal</small></span></Link>;
  const navigation = <nav className="ad-navigation" aria-label="Website administration">{items.map(({ id, label, href, Icon }) => <Link key={id} href={href} className={section === id ? "active" : ""} aria-current={section === id ? "page" : undefined} onClick={event => { onNavigate?.(event, href); setOpen(false); }}><Icon size={19} strokeWidth={1.7} /><span>{label}</span></Link>)}</nav>;
  const foot = <div className="ad-sidebar-bottom"><Link className="ad-view-site" href="/" target="_blank" rel="noreferrer">View website<ArrowUpRight size={15} /></Link><div className="ad-account"><span className="ad-account-avatar">{username.slice(0, 1).toUpperCase()}</span><div><strong>Website administrator</strong><span title={username}>{username}</span></div></div><AdminLogout /></div>;
  return <div className="ad-shell"><aside className="ad-sidebar">{brand}{navigation}{foot}</aside><header className="ad-mobile-header">{brand}<button ref={trigger} onClick={() => setOpen(true)} aria-label="Open admin menu" aria-expanded={open}><Menu size={22} /></button></header><dialog ref={dialog} className="ad-mobile-dialog" onCancel={event => { event.preventDefault(); setOpen(false); }}><div className="ad-dialog-top">{brand}<button onClick={() => setOpen(false)} aria-label="Close admin menu"><X size={21} /></button></div>{navigation}{foot}</dialog><main id="admin-content" className="ad-content">{children}</main></div>;
}
