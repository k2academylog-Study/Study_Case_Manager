import type { NextConfig } from "next";
import { configuredOrigin, requiredOrigin } from "./lib/deployment-origin";
// Standalone Next.js development/preview uses a local SCM server. Workers use SCM_SERVICE.
const scmOrigin = process.env.WORKERS_CI ? undefined : configuredOrigin(process.env.SCM_ORIGIN, "SCM_ORIGIN");
if (process.env.WORKERS_CI) {
  requiredOrigin(process.env.WEBSITE_URL, "WEBSITE_URL");
}
if (scmOrigin) {
  const publicOrigin = configuredOrigin(process.env.WEBSITE_URL, "WEBSITE_URL");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(scmOrigin).hostname) || scmOrigin === publicOrigin) {
    throw new Error("SCM_ORIGIN must point to a separate loopback server for local development.");
  }
}

const config: NextConfig = {
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return scmOrigin ? [
      { source: "/scm/", destination: `${scmOrigin}/scm/` },
      { source: "/scm/:path*", destination: `${scmOrigin}/scm/:path*` },
    ] : [];
  },
  poweredByHeader: false,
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
