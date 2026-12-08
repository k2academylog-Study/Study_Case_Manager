import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { database } from "./db";
import type { PoolClient } from "pg";
import { auth } from "./neon-auth/server";
import { isNeonAdmin } from "./neon-auth/authorization";
import { isWebsiteRequestOrigin, websiteOrigin } from "./website-origin";

export const cookieName = "k2-website-admin";
export const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
export type WebsiteAdmin = { id: string; username: string; token_hash: string; neon_user_id: string | null };
export async function adminSession(): Promise<WebsiteAdmin | null> {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await database().query<WebsiteAdmin>(`SELECT a.id,a.username,a.neon_user_id,s.token_hash
    FROM k2_website.admin_sessions s JOIN k2_website.admins a ON a.id=s.admin_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active`, [tokenHash(token)]);
  const admin = rows[0];
  if (!admin?.neon_user_id) return null;
  const { data, error } = await auth.getSession();
  if (error || !data?.user || data.user.id !== admin.neon_user_id || !isNeonAdmin(data.user)) return null;
  return { ...admin, username: data.user.email };
}
export async function requireAdmin() {
  const admin = await adminSession();
  if (!admin) redirect("/admin/login");
  return admin;
}
export const fullyAuthenticated = (admin: WebsiteAdmin | null): admin is WebsiteAdmin => admin !== null;
export async function issueSession(client: PoolClient, adminId: string) {
  const token = randomBytes(32).toString("hex");
  await client.query("INSERT INTO k2_website.admin_sessions(token_hash,admin_id,expires_at) VALUES($1,$2,now()+interval '8 hours')", [tokenHash(token), adminId]);
  return token;
}
export async function setSessionCookie(token: string, request: Request) {
  (await cookies()).set(cookieName, token, { httpOnly: true, sameSite: "strict", secure: new URL(websiteOrigin()).protocol === "https:", path: "/", maxAge: 8 * 3600 });
}
export function sameOrigin(request: Request) {
  return isWebsiteRequestOrigin(request);
}
