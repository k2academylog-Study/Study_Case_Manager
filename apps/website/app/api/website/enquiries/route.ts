import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "@/lib/db";
import { programmes } from "@/lib/programmes";
import { isWebsiteRequestOrigin } from "@/lib/website-origin";

export const runtime = "nodejs";
const schema = z.object({
  requestId: z.uuid(), parentName: z.string().trim().min(2).max(120),
  studentName: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().min(8).max(25).regex(/^\+?[\d\s()-]+$/).refine(value => value.replace(/\D/g, "").length >= 8 && value.replace(/\D/g, "").length <= 15),
  email: z.email().max(254).transform(value => value.toLowerCase()),
  currentClass: z.enum(["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12", "Other"]),
  programme: z.string().refine(value => value === "general" || programmes.some(p => p.slug === value)),
  preferredContact: z.enum(["phone", "email", "whatsapp"]),
  message: z.string().trim().min(5).max(2000), consent: z.literal(true),
  website: z.string().max(300).optional().default(""),
}).strict();
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request) {
  if (!isWebsiteRequestOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Use a JSON request." }, 415);
  const body = await request.text();
  if (body.length > 12000) return json({ error: "Your enquiry is too long." }, 413);
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { return json({ error: "Check your enquiry details." }, 400); }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return json({ error: "Check all required fields, your phone number, email address and consent." }, 400);
  const entry = parsed.data;
  if (entry.website) return json({ ok: true });
  const fingerprint = createHash("sha256").update(entry.email).digest("hex");
  let client;
  try {
    client = await database().connect();
    await client.query("BEGIN");
    // Serialize requests by email so concurrent submissions cannot bypass the limit.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [fingerprint]);
    const existing = await client.query("SELECT id FROM k2_website.enquiries WHERE request_id=$1", [entry.requestId]);
    if (existing.rowCount) { await client.query("COMMIT"); return json({ ok: true }); }
    const recent = await client.query("SELECT count(*)::int AS count FROM k2_website.enquiries WHERE email_fingerprint=$1 AND created_at > now() - interval '1 hour'", [fingerprint]);
    if (recent.rows[0].count >= 3) { await client.query("ROLLBACK"); return json({ error: "You have sent several enquiries. Please try again later." }, 429); }
    await client.query(`INSERT INTO k2_website.enquiries
      (request_id,parent_name,student_name,phone,email,current_class,programme,preferred_contact,message,consent,consent_version,email_fingerprint)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,'enquiry-v1',$10)`,
      [entry.requestId, entry.parentName, entry.studentName || null, entry.phone, entry.email, entry.currentClass, entry.programme, entry.preferredContact, entry.message, fingerprint]);
    await client.query("COMMIT");
    return json({ ok: true }, 201);
  } catch {
    await client?.query("ROLLBACK").catch(() => {});
    return json({ error: "Enquiries are temporarily unavailable. Please try again shortly." }, 503);
  } finally { client?.release(); }
}
