import { getAuth } from "@/lib/neon-auth/server";
import { NextResponse, type NextRequest } from "next/server";
import { websiteOrigin } from "@/lib/website-origin";

type ProxyMiddleware = ReturnType<ReturnType<typeof getAuth>["middleware"]>;
let cachedWebsiteAuth: ProxyMiddleware | undefined;

function getWebsiteAuth(): ProxyMiddleware {
  if (!cachedWebsiteAuth) {
    cachedWebsiteAuth = getAuth().middleware({
      loginUrl: "/auth/sign-in",
      publicRoutes: ["/", "/about", "/our-approach", "/why-choose-us", "/programmes", "/faculty", "/result", "/results", "/achievements", "/gallery", "/admissions", "/contact", "/admin", "/api/website", "/images", "/robots.txt", "/sitemap.xml"],
    });
  }
  return cachedWebsiteAuth;
}

export default async function proxy(request: NextRequest) {
  const incoming = new URL(request.url);
  if (incoming.pathname === "/scm") {
    return NextResponse.redirect(new URL(`/scm/${incoming.search}`, websiteOrigin()), 308);
  }
  if (incoming.pathname.startsWith("/scm/")) return NextResponse.next();
  return getWebsiteAuth()(request);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
