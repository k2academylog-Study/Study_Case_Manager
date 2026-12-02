import { NextResponse, type NextRequest } from "next/server";
import { actor, db, configured, type Portal } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!configured()) {
    return NextResponse.json({ authenticated: false, reason: "not_configured" });
  }

  const portalParam = request.nextUrl.searchParams.get("portal");
  const portal: Portal | undefined = portalParam === "admin" || portalParam === "staff" ? portalParam : undefined;

  try {
    const user = await actor(portal);
    if (!user) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    // Refresh and ensure active session with Supabase auth
    try {
      const client = await db(portal);
      await client.auth.getUser();
    } catch {}

    return NextResponse.json({
      authenticated: true,
      userId: user.userId,
      role: user.role,
      name: user.display_name,
    }, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    return NextResponse.json({ authenticated: false, error: (err as Error).message }, { status: 500 });
  }
}
