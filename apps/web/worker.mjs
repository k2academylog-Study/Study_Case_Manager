import openNext from "./.open-next/worker.js";
import { isAiWebhookPath } from "../../packages/deployment/ai-webhooks.mjs";
import { configuredOrigin } from "./lib/deployment-origin.ts";
import { closeRequestPgStore, runWithRequestPgScope } from "./lib/pg-request-scope.ts";
import { serviceWorkerHeaders } from "./lib/pwa-headers.ts";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/scm/sw.js" && ["GET", "HEAD"].includes(request.method)) {
      const asset = await env.ASSETS.fetch(request);
      const response = new Response(asset.body, asset);
      for (const { key, value } of serviceWorkerHeaders) response.headers.set(key, value);
      return response;
    }

    if (isAiWebhookPath(url.pathname)) {
      const aiOrigin = configuredOrigin(env.AI_SERVICE_URL || env.AI_BACKEND_URL, "AI_SERVICE_URL");
      if (!aiOrigin || aiOrigin === url.origin || aiOrigin === configuredOrigin(env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL")) {
        return new Response("AI webhook service is unavailable.", { status: 503 });
      }

      const upstream = new URL(url.pathname + url.search, aiOrigin);
      const headers = new Headers();
      for (const name of ["content-type", "x-hub-signature-256", "svix-id", "svix-timestamp", "svix-signature"]) {
        const value = request.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      const response = await fetch(upstream, {
        method: request.method,
        body: request.body,
        headers,
        redirect: "manual",
      });
      if (response.status >= 300 && response.status < 400) {
        return new Response("Unexpected redirect from AI webhook service.", { status: 502 });
      }
      return response;
    }

    const { store, promise } = runWithRequestPgScope(() => openNext.fetch(request, env, ctx));
    let response;
    try {
      response = await promise;
    } catch (err) {
      console.error("[scm-worker] Request failed:", {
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

    // Wait for the streaming RSC/SSR response body to finish before closing this request's DB pools.
    const { readable, writable } = new TransformStream();
    ctx.waitUntil(
      response.body
        .pipeTo(writable)
        .catch(err => {
          console.warn("[scm-worker] Streaming response interrupted:", {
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
