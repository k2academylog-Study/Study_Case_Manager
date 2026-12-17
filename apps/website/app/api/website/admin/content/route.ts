import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "@/lib/db";
import { adminSession, fullyAuthenticated, sameOrigin } from "@/lib/website-auth";
import { homeSchema } from "@/lib/home-content";
import { invalidatePublishedHomeCache } from "@/lib/home-store";
export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const inputSchema = z.object({ action: z.enum(["save", "publish", "discard", "restore"]), version: z.number().int().positive(), content: homeSchema.optional(), revisionId: z.uuid().optional() }).strict();
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  let client;
  try {
    const admin = await adminSession();
    if (!fullyAuthenticated(admin)) return json({ error: "Website administrator sign-in is required." }, 401);
    const text = await request.text();
    if (text.length > 1000000) return json({ error: "Content is too large." }, 413);
    const parsed = inputSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Check the content." }, 400);
    const input = parsed.data;
    if (input.action === "save" && !input.content) return json({ error: "Draft content is required." }, 400);
    client = await database().connect(); await client.query("BEGIN");
    const { rows } = await client.query("SELECT * FROM k2_website.home_content WHERE id='home' FOR UPDATE");
    const current = rows[0];
    if (!current || current.version !== input.version) { await client.query("ROLLBACK"); return json({ error: "The draft changed in another tab. Reload before editing to avoid overwriting those changes." }, 409); }
    if (input.action === "save") {
      await client.query("INSERT INTO k2_website.content_revisions(content,version,admin_id) VALUES($1,$2,$3)", [JSON.stringify(current.draft), current.version, admin.id]);
      await client.query("UPDATE k2_website.home_content SET draft=$1,version=version+1,updated_at=now() WHERE id='home'", [JSON.stringify(input.content),]);
    } else if (input.action === "publish") {
      const validated = homeSchema.parse(current.draft);
      await client.query("UPDATE k2_website.home_content SET published=$1,published_version=version,published_at=now() WHERE id='home'", [JSON.stringify(validated)]);
    } else if (input.action === "discard") {
      await client.query("INSERT INTO k2_website.content_revisions(content,version,admin_id) VALUES($1,$2,$3)", [JSON.stringify(current.draft), current.version, admin.id]);
      await client.query("UPDATE k2_website.home_content SET draft=published,version=version+1,updated_at=now() WHERE id='home'");
    } else {
      if (!input.revisionId) { await client.query("ROLLBACK"); return json({ error: "Choose a saved revision." }, 400); }
      const revision = await client.query("SELECT content FROM k2_website.content_revisions WHERE id=$1", [input.revisionId]);
      if (!revision.rows[0]) { await client.query("ROLLBACK"); return json({ error: "Revision not found." }, 404); }
      const content = homeSchema.parse(revision.rows[0].content);
      await client.query("INSERT INTO k2_website.content_revisions(content,version,admin_id) VALUES($1,$2,$3)", [JSON.stringify(current.draft), current.version, admin.id]);
      await client.query("UPDATE k2_website.home_content SET draft=$1,version=version+1,updated_at=now() WHERE id='home'", [JSON.stringify(content)]);
    }
    await client.query("INSERT INTO k2_website.audit_logs(admin_id,action,detail) VALUES($1,$2,$3)", [admin.id, `content_${input.action}`, `Website version ${input.version}`]);
    const state = await client.query("SELECT version,published_version,updated_at,published_at FROM k2_website.home_content WHERE id='home'");
    await client.query("COMMIT");
    if (input.action === "publish") {
      await invalidatePublishedHomeCache();
    }
    return json({ ...state.rows[0], ok: true });
  } catch {
    await client?.query("ROLLBACK").catch(() => {});
    return json({ error: "Content could not be saved. Check the submitted values and try again." }, 400);
  } finally { client?.release(); }
}
