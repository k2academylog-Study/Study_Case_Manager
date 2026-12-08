import type { NextConfig } from "next";
import { configuredOrigin, requiredOrigin } from "../../packages/deployment/origin";
const scmOrigin = configuredOrigin(process.env.SCM_ORIGIN, "SCM_ORIGIN");
const publicOrigin = configuredOrigin(process.env.WEBSITE_URL, "WEBSITE_URL");
if (scmOrigin && publicOrigin === scmOrigin) throw new Error("SCM_ORIGIN must point to the separate SCM deployment, not the website itself.");
if (process.env.VERCEL) {
  requiredOrigin(process.env.WEBSITE_URL, "WEBSITE_URL");
  requiredOrigin(process.env.SCM_ORIGIN, "SCM_ORIGIN");
}
import { fileURLToPath } from "node:url";

const config: NextConfig = {
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return scmOrigin ? [
      { source: "/scm/", destination: `${new URL(scmOrigin).origin}/scm/` },
      { source: "/scm/:path*", destination: `${new URL(scmOrigin).origin}/scm/:path*` },
    ] : [];
  },
  poweredByHeader: false,
  turbopack: { root: fileURLToPath(new URL("../../", import.meta.url)) },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }, { source: "/admin/:path*", headers: [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }];
  },
};
export default config;
