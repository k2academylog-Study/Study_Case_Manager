import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { scmAbsoluteUrl, scmPath, stripScmPath } from "../../lib/scm-path";
import { portalFromPath } from "../../lib/portal";

describe("SCM path and service-worker boundaries", () => {
  it("keeps raw APIs, recovery URLs and portal resolution within SCM without double-prefixing", () => {
    expect(scmPath("/api/files?id=42")).toBe("/scm/api/files?id=42");
    expect(scmPath("/scm/api/files")).toBe("/scm/api/files");
    expect(scmPath("https://example.com/report")).toBe("https://example.com/report");
    expect(stripScmPath("/scm/staff/psychology/dashboard")).toBe("/staff/psychology/dashboard");
    expect(portalFromPath("/scm/staff/psychology/dashboard")).toBe("staff");
    expect(portalFromPath("/scm/admin/dashboard")).toBe("admin");
    expect(portalFromPath("/scm-other/admin")).toBeUndefined();
    expect(scmAbsoluteUrl("/auth/confirm", "https://academy.example/scm/")).toBe("https://academy.example/scm/auth/confirm");
  });
  it("provides correctly sized and independently scoped install assets", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect(manifest).toMatchObject({ id: "/scm/", start_url: "/scm/", scope: "/scm/", display: "standalone", theme_color: "#0047AB" });
    for (const icon of manifest.icons) {
      const image = readFileSync("public/" + icon.src.replace("/scm/", ""));
      expect(image.subarray(1, 4).toString()).toBe("PNG");
      expect(`${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });
  it("caches only explicit static assets and leaves public-site requests untouched", async () => {
    const handlers: Record<string, (event: any) => void> = {};
    const stores = new Map<string, Map<string, Response>>();
    const network: { url: string; cache?: string; credentials?: string }[] = [];
    let skipped = 0;
    const self = { location: { origin: "https://academy.example" }, clients: { claim: async () => {} }, skipWaiting: async () => { skipped++; }, addEventListener: (type: string, handler: (event: any) => void) => { handlers[type] = handler; } };
    const caches = {
      open: async (name: string) => { const data = stores.get(name) || new Map(); stores.set(name, data); return { put: async (key: string, value: Response) => { data.set(key, value); }, match: async (key: string) => data.get(key) }; },
      keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name),
    };
    class WorkerRequest extends Request { constructor(url: string, options?: RequestInit) { super(new URL(url, self.location.origin), options); } }
    const fetch = async (request: Request, options?: RequestInit) => { network.push({ url: request.url, cache: options?.cache || request.cache, credentials: request.credentials }); return new Response("NON-SENSITIVE STATIC OR NETWORK-ONLY CONTENT"); };
    vm.runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, URL, Request: WorkerRequest, Response, fetch, Set });
    let installed: Promise<unknown> = Promise.resolve(); handlers.install({ waitUntil: (promise: Promise<unknown>) => { installed = promise; } }); await installed;
    const cache = [...stores.values()][0];
    expect([...cache.keys()]).toHaveLength(5);
    expect([...cache.keys()].every(key => key === "/scm/offline.html" || key.startsWith("/scm/icons/"))).toBe(true);
    expect(network.every(request => request.credentials === "omit" && request.cache === "no-store")).toBe(true);
    for (const path of ["/", "/admin", "/api/website/admin/content", "/gallery", "/scm-other/private"]) {
      let intercepted = false; handlers.fetch({ request: { url: self.location.origin + path, method: "GET", mode: "navigate" }, respondWith: () => { intercepted = true; } }); expect(intercepted).toBe(false);
    }
    for (const path of ["/scm/api/academic", "/scm/api/reports?id=private", "/scm/api/files?type=student&id=1", "/scm/_next/server-actions"]) {
      let result: Promise<Response> = Promise.resolve(new Response()); handlers.fetch({ request: new WorkerRequest(path, { method: "POST" }), respondWith: (response: Promise<Response>) => { result = response; } }); await result;
    }
    expect([...cache.keys()]).toHaveLength(5);
    expect(network.slice(5).every(request => request.cache === "no-store")).toBe(true);
    stores.set("public-website-cache", new Map()); stores.set("scm-pwa-static-obsolete", new Map());
    handlers.activate({ waitUntil: (promise: Promise<unknown>) => { installed = promise; } }); await installed;
    expect(stores.has("public-website-cache")).toBe(true); expect(stores.has("scm-pwa-static-obsolete")).toBe(false);
    handlers.message({ data: { type: "SCM_SKIP_WAITING" }, origin: "https://evil.example", waitUntil: () => {} });
    handlers.message({ data: { type: "SCM_SKIP_WAITING" }, source: { url: "https://academy.example/about" }, waitUntil: () => {} });
    expect(skipped).toBe(0);
    handlers.message({ data: { type: "SCM_SKIP_WAITING" }, source: { url: "https://academy.example/scm/staff/attendance" }, waitUntil: () => {} });
    handlers.message({ data: { type: "SCM_SKIP_WAITING" }, origin: "https://academy.example", waitUntil: () => {} });
    expect(skipped).toBe(2);
  });
});
