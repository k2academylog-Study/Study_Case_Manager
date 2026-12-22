import { NextResponse } from "next/server";
import { isScmRequestOrigin } from "@/lib/app-origin";
import { actor, apiAllowed, hashPassword, verifyPassword } from "@/lib/db";
import {
  changeGuidancePin,
  GuidancePinError,
  guidancePinRequestSchema,
  verifyGuidancePin,
} from "@/lib/guidance-pin";
import { getPool } from "@/lib/neon-client";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) return fail("Invalid request origin.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > 10_000) {
    return fail("The request is too large.", 413);
  }

  const user = await actor("admin");
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "admin") return fail("Administrator access is required.", 403);
  if (!(await apiAllowed(user.client, "academic"))) {
    return fail("Too many PIN attempts. Please try again shortly.", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid JSON request.");
  }

  const parsed = guidancePinRequestSchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Enter a valid numeric PIN.", 400);
  }

  try {
    if (parsed.data.action === "verify") {
      const ok = await verifyGuidancePin({
        pool: getPool(),
        institutionId: user.institution_id,
        pin: parsed.data.pin,
        verifyPassword,
      });
      if (!ok) return fail("Incorrect Guidance Report PIN.", 401);
      return NextResponse.json({ unlocked: true }, { headers: { "Cache-Control": "no-store" } });
    }

    await changeGuidancePin({
      pool: getPool(),
      institutionId: user.institution_id,
      userId: user.userId,
      currentPin: parsed.data.currentPin,
      newPin: parsed.data.newPin,
      confirmPin: parsed.data.confirmPin,
      verifyPassword,
      hashPassword,
    });

    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GuidancePinError) {
      return fail(error.message, error.status);
    }
    return fail("Could not process Guidance Report PIN request.", 500);
  }
}
