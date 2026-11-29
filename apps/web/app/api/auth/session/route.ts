import { NextResponse } from "next/server";
import { actor, db, configured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!configured()) {
    return NextResponse.json({ authenticated: false, reason: "not_configured" });
  }

  try {
    const user = await actor();
    if (!user) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    // Refresh and ensure active session with Supabase auth
    try {
      const client = await db();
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
