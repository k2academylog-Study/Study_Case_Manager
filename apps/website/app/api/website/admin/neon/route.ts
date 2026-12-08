import { auth } from "@/lib/neon-auth/server";
import { isNeonAdmin } from "@/lib/neon-auth/authorization";
import { database } from "@/lib/db";
import { cookieName, issueSession, sameOrigin, setSessionCookie, tokenHash } from "@/lib/website-auth";
import { cookies } from "next/headers";
export const runtime = "nodejs";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const { data, error } = await auth.getSession();
  if (error) return json({ error: "Account sign-in is temporarily unavailable." }, 503);
  if (!data?.user) return json({ error: "Sign in to your account first." }, 401);
  if (!isNeonAdmin(data.user)) return json({ error: "This account is not authorized for website administration." }, 403);
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`INSERT INTO k2_website.admins(username,password_hash,must_change_password,neon_user_id)
      VALUES($1,'!neon-managed!',false,$2) ON CONFLICT(neon_user_id) DO UPDATE SET must_change_password=false
      RETURNING id,active`, [`neon-${tokenHash(data.user.id).slice(0, 32)}`, data.user.id]);
    if (!rows[0].active) { await client.query("ROLLBACK"); return json({ error: "This website administrator account is disabled." }, 403); }
    const previous = (await cookies()).get(cookieName)?.value;
    if (previous) await client.query("DELETE FROM k2_website.admin_sessions WHERE token_hash=$1", [tokenHash(previous)]);
    const token = await issueSession(client, rows[0].id);
    await client.query("INSERT INTO k2_website.audit_logs(admin_id,action) VALUES($1,'neon_login')", [rows[0].id]);
    await client.query("COMMIT");
    await setSessionCookie(token, request);
    return json({ next: "/admin/dashboard" });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return json({ error: "Website sign-in is temporarily unavailable." }, 503);
  } finally { client.release(); }
}
