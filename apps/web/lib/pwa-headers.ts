export const serviceWorkerHeaders = [
  { key: "Content-Type", value: "application/javascript; charset=utf-8" },
  { key: "Service-Worker-Allowed", value: "/scm/" },
  { key: "Cache-Control", value: "no-store, max-age=0" },
  { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];
