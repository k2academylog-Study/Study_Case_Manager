import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

let inFlightRefresh: Promise<unknown> | null = null;

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });
  if (!url || !key) return response;

  const isSecure = process.env.NODE_ENV === "production" || request.nextUrl.protocol === "https:";

  const client = createServerClient(url, key, {
    cookieOptions: {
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
            headers: request.headers,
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
  // Deduplicate in-flight refreshes to prevent concurrent refresh token revocation.
  try {
    const { data: claims } = await client.auth.getClaims();
    const exp = claims?.claims?.exp;
    const now = Math.floor(Date.now() / 1000);
    if (!exp || exp - now < 300) {
      if (!inFlightRefresh) {
        inFlightRefresh = client.auth.getUser().finally(() => {
          inFlightRefresh = null;
        });
      }
      await inFlightRefresh;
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
