import { scmPath } from "@/lib/scm-path";
import { NextRequest, NextResponse } from "next/server";
import { appUrl, configured, db } from "@/lib/db";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (!configured()) return NextResponse.redirect(new URL(scmPath("/forgot-password?invalid=1"), appUrl()));
  const client = await db();
  if (token && (type === "recovery" || type === "invite")) {
    const { error } = await client.auth.verifyOtp({ token_hash: token, type });
    if (!error) {
      const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https:");
      const response = NextResponse.redirect(new URL(scmPath("/reset-password"), appUrl()));
      response.cookies.set("scm-recovery", "approved", {
        httpOnly: true,
        sameSite: "lax",
        secure: isSecure,
        maxAge: 600,
        path: "/",
      });
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
  }
  return NextResponse.redirect(new URL(scmPath("/forgot-password?invalid=1"), appUrl()));
}
