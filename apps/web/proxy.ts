import { NextResponse, type NextRequest } from "next/server";
import { signJwt, verifyJwt } from "@/lib/auth-jwt";
import { appOrigin } from "@/lib/app-origin";
import { portalCookieName, resolvePortalFromRequestParts } from "@/lib/portal";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export async function proxy(request: NextRequest) {
  const incoming = new URL(request.url);
  if (incoming.pathname === "/scm") {
    return NextResponse.redirect(new URL(`/scm/${incoming.search}`, appOrigin()), 308);
  }
  const secret = process.env.AUTH_SECRET;
  const portal = resolvePortalFromRequestParts({
    pathname: request.nextUrl.pathname,
    queryPortal: request.nextUrl.searchParams.get("portal"),
    headerPortal: request.headers.get("x-scm-portal"),
    referer: request.headers.get("referer"),
    origin: request.nextUrl.origin,
  });

  const requestHeaders = new Headers(request.headers);
  if (portal) {
    requestHeaders.set("x-scm-portal", portal);
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  if (!process.env.DATABASE_URL || !secret) return response;

  const cookieName = portalCookieName(portal);
  if (cookieName) {
    const token = request.cookies.get(cookieName)?.value;
    if (token) {
      const claims = await verifyJwt(token, secret);
      const now = Math.floor(Date.now() / 1000);
      // Sliding renewal when less than 24 hours remain on the 7-day session cookie
      if (claims && claims.exp - now < 60 * 60 * 24) {
        const refreshed = await signJwt(
          {
            sub: claims.sub,
            email: claims.email,
            role: claims.role,
            user_metadata: claims.user_metadata,
          },
          secret,
          SESSION_TTL_SECONDS
        );
        const isSecure = process.env.NODE_ENV === "production" || request.nextUrl.protocol === "https:";
        response.cookies.set(cookieName, refreshed, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: isSecure,
          maxAge: SESSION_TTL_SECONDS,
        });
      }
    }
  }

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/",
    "/admin",
    "/admin/:path*",
    "/staff",
    "/staff/:path*",
    "/auth/:path*",
    "/api/:path*",
  ],
};
