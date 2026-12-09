import openNext from "./.open-next/worker.js";
import { isAiWebhookPath } from "../../packages/deployment/ai-webhooks.mjs";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/scm") {
      url.pathname = "/scm/";
      return Response.redirect(url, 308);
    }

    if (url.pathname.startsWith("/scm/") || isAiWebhookPath(url.pathname)) {
      if (!env.SCM_SERVICE) {
        return new Response("SCM service is unavailable.", {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        });
      }

      const headers = new Headers(request.headers);
      // Next.js uses forwarded host/protocol for same-origin checks and redirects.
      headers.delete("forwarded");
      headers.set("host", url.host);
      headers.set("x-forwarded-host", url.host);
      headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
      headers.set("x-forwarded-port", url.port || (url.protocol === "https:" ? "443" : "80"));
      return env.SCM_SERVICE.fetch(new Request(request, { headers, redirect: "manual" }));
    }

    return openNext.fetch(request, env, ctx);
  },
};
