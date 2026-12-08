import { auth } from "@/lib/neon-auth/server";
import { NextResponse, type NextRequest } from "next/server";
import { websiteOrigin } from "@/lib/website-origin";

const websiteAuth = auth.middleware({
  loginUrl: "/auth/sign-in",
  publicRoutes: ["/scm", "/", "/about", "/our-approach", "/why-choose-us", "/programmes", "/faculty", "/result", "/results", "/achievements", "/gallery", "/admissions", "/contact", "/admin", "/api/website", "/images", "/robots.txt", "/sitemap.xml"],
});
export default function proxy(request: NextRequest) {
  const incoming = new URL(request.url);
  if (incoming.pathname === "/scm") {
    return NextResponse.redirect(new URL(`/scm/${incoming.search}`, websiteOrigin()), 308);
  }
  return websiteAuth(request);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
