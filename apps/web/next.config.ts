import type { NextConfig } from "next";
import { configuredOrigin, requiredOrigin } from "../../packages/deployment/origin";
const appOrigin = configuredOrigin(process.env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL");
if (process.env.VERCEL) requiredOrigin(process.env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL");
const allowedOrigins = appOrigin ? [new URL(appOrigin).host] : undefined;
const config: NextConfig = {
  ...(allowedOrigins ? { experimental: { serverActions: { allowedOrigins } } } : {}),
  basePath: "/scm",
  skipTrailingSlashRedirect: true,
  poweredByHeader: false,
  agentRules: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }, { source: "/sw.js", headers: [
      { key: "Content-Type", value: "application/javascript; charset=utf-8" },
      { key: "Service-Worker-Allowed", value: "/scm/" },
      { key: "Cache-Control", value: "no-store, max-age=0" },
      { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'self'" },
    ] }];
  },
};
export default config;

