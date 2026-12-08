import { NextResponse } from "next/server";
import sharp from "sharp";
import { database } from "@/lib/db";
import { adminSession, fullyAuthenticated, sameOrigin } from "@/lib/website-auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const result = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!sameOrigin(request)) return result({ error: "Invalid request origin." }, 403);
  try {
    const admin = await adminSession();
    if (!fullyAuthenticated(admin)) return result({ error: "Website administrator access is required." }, 401);
    if (Number(request.headers.get("content-length") ?? 0) > 5200000) return result({ error: "Use an image below 5 MB." }, 413);
    const form = await request.formData(), file = form.get("image");
    if (!(file instanceof File) || file.size > 5000000 || file.size < 12) return result({ error: "Choose a JPEG, PNG or WebP image below 5 MB." }, 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const image = sharp(bytes, { limitInputPixels: 40000000, animated: false });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) return result({ error: "Only still JPEG, PNG and WebP images are supported." }, 400);
    const output = await image.rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
    const { rows } = await database().query("INSERT INTO k2_website.media_assets(file_data,uploaded_by) VALUES($1,$2) RETURNING id", [output, admin.id]);
    await database().query("INSERT INTO k2_website.audit_logs(admin_id,action,detail) VALUES($1,'image_uploaded',$2)", [admin.id, rows[0].id]);
    return result({ src: `/api/website/media/${rows[0].id}` }, 201);
  } catch { return result({ error: "This image could not be processed. Choose a valid JPEG, PNG or WebP." }, 400); }
}
