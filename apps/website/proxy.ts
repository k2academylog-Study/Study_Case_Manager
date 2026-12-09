import { getAuth } from "@/lib/neon-auth/server";
import { NextResponse, type NextRequest } from "next/server";
import { websiteOrigin } from "@/lib/website-origin";

type ProxyMiddleware = ReturnType<ReturnType<typeof getAuth>["middleware"]>;
let cachedWebsiteAuth: ProxyMiddleware | undefined;

function getWebsiteAuth(): ProxyMiddleware {
  if (!cachedWebsiteAuth) {
    cachedWebsiteAuth = getAuth().middleware({
      loginUrl: "/auth/sign-in",
      publicRoutes: ["/scm", "/", "/about", "/our-approach", "/why-choose-us", "/programmes", "/faculty", "/result", "/results", "/achievements", "/gallery", "/admissions", "/contact", "/admin", "/api/website", "/images", "/robots.txt", "/sitemap.xml"],
    });
  }
  return cachedWebsiteAuth;
}

type ScmFetcher = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };

async function resolveScmService(): Promise<ScmFetcher | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    return (env as unknown as { SCM_SERVICE?: ScmFetcher }).SCM_SERVICE ?? null;
  } catch {
    return null;
  }
}

export default async function proxy(request: NextRequest) {
  const incoming = new URL(request.url);
  if (incoming.pathname === "/scm") {
    return NextResponse.redirect(new URL(`/scm/${incoming.search}`, websiteOrigin()), 308);
  }
  if (incoming.pathname.startsWith("/scm/")) {
    const scmService = await resolveScmService();
    if (scmService) {
      const upstreamUrl = new URL(incoming.pathname + incoming.search, request.url);
      const init: RequestInit & { duplex?: "half" } = {
        method: request.method,
        headers: new Headers(request.headers),
        redirect: "manual",
      };
      if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
        init.body = request.body;
        init.duplex = "half";
      }
      return scmService.fetch(new Request(upstreamUrl, init));
    }
  }
  return getWebsiteAuth()(request);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
