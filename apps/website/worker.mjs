import openNext from "./.open-next/worker.js";
import { isAiWebhookPath } from "../../packages/deployment/ai-webhooks.mjs";
import { closeRequestPgStore, runWithRequestPgScope } from "./lib/pg-request-scope.ts";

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
      try {
        return await env.SCM_SERVICE.fetch(new Request(request, { headers, redirect: "manual" }));
      } catch (err) {
        console.error("[website-worker] SCM_SERVICE proxy failed:", {
          method: request.method,
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err),
        });
        return new Response("SCM upstream service failed.", {
          status: 502,
          headers: { "Cache-Control": "no-store" },
        });
      }
    }

    const { store, promise } = runWithRequestPgScope(() => openNext.fetch(request, env, ctx));
    let response;
    try {
      response = await promise;
    } catch (err) {
      console.error("[website-worker] Request failed:", {
        method: request.method,
        path: url.pathname,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      ctx.waitUntil(closeRequestPgStore(store));
      throw err;
    }

    if (!store.pools.size) return response;
    if (!response.body) {
      ctx.waitUntil(closeRequestPgStore(store));
      return response;
    }

    // Keep request-scoped DB connections open until the streaming SSR/RSC response body finishes.
    const { readable, writable } = new TransformStream();
    ctx.waitUntil(
      response.body
        .pipeTo(writable)
        .catch(err => {
          console.warn("[website-worker] Streaming response interrupted:", {
            method: request.method,
            path: url.pathname,
            error: err instanceof Error ? err.message : String(err),
          });
        })
        .finally(() => closeRequestPgStore(store))
    );
    return new Response(readable, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  },
};
