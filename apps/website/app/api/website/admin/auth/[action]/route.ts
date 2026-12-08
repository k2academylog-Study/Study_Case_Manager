import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { database } from "@/lib/db";
import { cookieName, sameOrigin, tokenHash } from "@/lib/website-auth";

export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const { action } = await params;
  if (["login", "password", "mfa-start", "mfa-verify"].includes(action)) return json({ error: "Sign in with your Neon email and password." }, 410);
  if (action !== "logout") return json({ error: "Unknown action." }, 404);
  let client;
  try {
    const token = (await cookies()).get(cookieName)?.value;
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      client = await database().connect();
      await client.query("BEGIN");
      const { rows } = await client.query("DELETE FROM k2_website.admin_sessions WHERE token_hash=$1 RETURNING admin_id", [tokenHash(token)]);
      if (rows[0]) await client.query("INSERT INTO k2_website.audit_logs(admin_id,action) VALUES($1,'logout')", [rows[0].admin_id]);
      await client.query("COMMIT");
    }
    (await cookies()).set(cookieName, "", { path: "/", httpOnly: true, sameSite: "strict", maxAge: 0 });
    return json({ next: "/admin/login" });
  } catch {
    await client?.query("ROLLBACK").catch(() => {});
    return json({ error: "Website sign-out is temporarily unavailable." }, 503);
  } finally { client?.release(); }
}
