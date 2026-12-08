import { auth } from "@/lib/neon-auth/server";
export const runtime = "nodejs";
export async function GET() {
  const { data, error } = await auth.getSession();
  const headers = { "Cache-Control": "no-store" };
  if (error) return Response.json({ error: "Account session is temporarily unavailable." }, { status: 503, headers });
  if (!data?.user) return Response.json({ error: "Sign in to your account." }, { status: 401, headers });
  const { id, name, email, emailVerified } = data.user;
  return Response.json({ user: { id, name, email, emailVerified } }, { headers });
}
