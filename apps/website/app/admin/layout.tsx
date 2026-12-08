import type { Metadata } from "next";
import "./admin.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website administration", robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return <div className="website-admin">{children}</div>; }
