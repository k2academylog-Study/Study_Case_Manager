import { actor } from "@/lib/db";
import { isScmRequestOrigin } from "@/lib/app-origin";
import { z } from "zod";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const notificationIds = z.array(z.uuid()).min(1).max(5000);

export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const user = await actor("staff");
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (user.role !== "staff" && user.role !== "psychologist") {
    return Response.json({ error: "Staff access is required." }, { status: 403 });
  }

  const parsed = notificationIds.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Check the selected notifications." }, { status: 400 });
  }

  const { data, error } = await user.client.rpc("mark_notifications_read", {
    p_notification_ids: [...new Set(parsed.data)],
  });
  if (error || !Array.isArray(data)) {
    return Response.json({ error: "Could not mark notifications as read. Try again." }, { status: 503 });
  }
  return Response.json({ readIds: data });
}

export async function GET() {
  const user = await actor();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });

  const { data: initial, error } = await user.client
    .from("notifications")
    .select("published_at")
    .eq("institution_id", user.institution_id)
    .order("published_at", { ascending: false })
    .limit(1);

  if (error) {
    return Response.json({ error: "Could not check notifications." }, { status: 503 });
  }

  const latest = (initial as { published_at?: string }[] | null)?.[0]?.published_at ?? null;
  return Response.json(
    { latest },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
