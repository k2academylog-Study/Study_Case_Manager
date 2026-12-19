import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  AdminAccountError,
  adminAccountUpdateSchema,
  updateAdminCredentials,
} from "@/lib/admin-account";
import { isScmRequestOrigin } from "@/lib/app-origin";
import { signJwt } from "@/lib/auth-jwt";
import { actor, apiAllowed, appUrl, authSecret, hashPassword, verifyPassword } from "@/lib/db";
import { execWithContext, getPool } from "@/lib/neon-client";
import { portalCookieName } from "@/lib/portal";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  const user = await actor("admin");
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "admin") return fail("Administrator access is required.", 403);

  const { rows } = await execWithContext<{ email: string }>(
    { asService: true },
    "SELECT email FROM auth.users WHERE id = $1 LIMIT 1",
    [user.userId],
  );
  if (!rows[0]) return fail("Administrator account was not found.", 404);
  return NextResponse.json({ email: rows[0].email });
}

export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) return fail("Invalid request origin.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return fail("The request is too large.", 413);

  const user = await actor("admin");
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "admin") return fail("Administrator access is required.", 403);
  if (!(await apiAllowed(user.client, "admin_account"))) {
    return fail("Too many account update requests. Try again shortly.", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid JSON request.");
  }

  const parsed = adminAccountUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Check the submitted fields.", 400);
  }

  try {
    const result = await updateAdminCredentials({
      pool: getPool(),
      userId: user.userId,
      institutionId: user.institution_id,
      currentPassword: parsed.data.currentPassword,
      newEmail: parsed.data.newEmail,
      newPassword: parsed.data.newPassword,
      verifyPassword,
      hashPassword,
    });

    const secret = authSecret();
    if (secret) {
      const token = await signJwt(
        {
          sub: user.userId,
          email: result.email,
          role: "authenticated",
          user_metadata: result.userMetadata,
        },
        secret,
        SESSION_TTL_SECONDS,
      );
      const jar = await cookies();
      const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https://");
      const cookieName = portalCookieName("admin") ?? "scm-admin-auth";
      jar.set(cookieName, token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isSecure,
        maxAge: SESSION_TTL_SECONDS,
      });
    }

    return NextResponse.json({
      success: true,
      email: result.email,
      emailChanged: result.emailChanged,
      passwordChanged: result.passwordChanged,
    });
  } catch (error) {
    if (error instanceof AdminAccountError) {
      return fail(error.message, error.status);
    }
    console.error("[api/admin/account] Unexpected error:", error instanceof Error ? error.message : String(error));
    return fail("Could not update administrator credentials.", 500);
  }
}
