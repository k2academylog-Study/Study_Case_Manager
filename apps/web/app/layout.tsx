import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./globals.css";
import type { Viewport } from "next";
import { ScmPwa } from "@/components/scm-pwa";

export const metadata: Metadata = {
  title: { default: "Study Case Manager | Academic management, connected", template: "%s | Study Case Manager" },
  description: "A connected academic workspace for schools and tuition centres. Manage attendance, teaching, assessments, reporting, and AI assistance.",
  manifest: "/scm/manifest.webmanifest",
  icons: { icon: "/scm/mark.svg", apple: "/scm/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "SCM", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#0047AB" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><div id="scm-app-content">{children}</div><ScmPwa /></body></html>;
}

