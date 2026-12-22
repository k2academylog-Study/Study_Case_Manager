import { NextResponse } from "next/server";
import { isScmRequestOrigin } from "@/lib/app-origin";
import { actor } from "@/lib/db";
import { guidanceReadReceiptSchema, markGuidanceReportsSeenInDb } from "@/lib/guidance-inbox";
import { getPool } from "@/lib/neon-client";

export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 40_000) {
    return NextResponse.json({ error: "The request is too large." }, { status: 413 });
  }

  const portalParam = new URL(request.url).searchParams.get("portal");
  const portal = portalParam === "admin" || portalParam === "staff" ? portalParam : undefined;
  const user = await actor(portal);
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  if (user.role !== "admin" && user.role !== "staff") {
    return NextResponse.json({ error: "Administrator or staff access is required." }, { status: 403 });
  }

  const parsed = guidanceReadReceiptSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the selected guidance reports." }, { status: 400 });
  }

  try {
    const readTokens = await markGuidanceReportsSeenInDb(getPool(), {
      institutionId: user.institution_id,
      userId: user.userId,
      items: parsed.data,
    });
    return NextResponse.json(
      { readTokens },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Could not mark guidance reports as seen." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
