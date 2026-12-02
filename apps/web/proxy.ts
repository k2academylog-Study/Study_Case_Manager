import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { portalCookieName, resolvePortalFromRequestParts } from "@/lib/portal";

const inFlightRefresh = new Map<string, Promise<unknown>>();

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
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
  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  if (!url || !key) return response;

  const isSecure = process.env.NODE_ENV === "production" || request.nextUrl.protocol === "https:";
  const cookieName = portalCookieName(portal);

  const client = createServerClient(url, key, {
    cookieOptions: {
      ...(cookieName ? { name: cookieName } : {}),
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
    },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items) {
        items.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        });
        items.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, {
            ...options,
            path: "/",
            sameSite: "lax",
            httpOnly: true,
            secure: isSecure,
          })
        );
      },
    },
  });

  // Check token status and refresh when missing, expired, or expiring within 5 minutes (300s).
  // Deduplicate in-flight refreshes per portal to prevent concurrent refresh token revocation.
  try {
    const { data: claims } = await client.auth.getClaims();
    const exp = claims?.claims?.exp;
    const now = Math.floor(Date.now() / 1000);
    if (!exp || exp - now < 300) {
      const refreshKey = cookieName ?? "default";
      let pending = inFlightRefresh.get(refreshKey);
      if (!pending) {
        pending = client.auth.getUser().finally(() => {
          inFlightRefresh.delete(refreshKey);
        });
        inFlightRefresh.set(refreshKey, pending);
      }
      await pending;
    }
  } catch {}

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/staff",
    "/staff/:path*",
    "/auth/:path*",
    "/api/:path*",
  ],
};
