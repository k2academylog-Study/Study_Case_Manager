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

export async function GET(request: Request) {
  const user = await actor();
  if (!user) return new Response(null, { status: 401 });

  const { data: initial } = await user.client
    .from("notifications")
    .select("published_at")
    .eq("institution_id", user.institution_id)
    .order("published_at", { ascending: false })
    .limit(1);

  let lastSeen =
    (initial as { published_at?: string }[] | null)?.[0]?.published_at ?? new Date().toISOString();

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const emit = (value: string) => {
        if (!closed) controller.enqueue(encoder.encode(value));
      };
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearInterval(heartbeat);
        clearInterval(poller);
        request.signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {
          /* Stream already closed by client. */
        }
      };

      const timer = setTimeout(close, 21_000);
      const heartbeat = setInterval(() => emit(": heartbeat\n\n"), 8_000);
      const poller = setInterval(async () => {
        if (closed) return;
        try {
          const { data: latest } = await user.client
            .from("notifications")
            .select("published_at")
            .eq("institution_id", user.institution_id)
            .gt("published_at", lastSeen)
            .order("published_at", { ascending: false })
            .limit(1);
          const newest = (latest as { published_at?: string }[] | null)?.[0]?.published_at;
          if (newest) {
            lastSeen = newest;
            emit("data: changed\n\n");
          }
        } catch {}
      }, 3_000);

      cleanup = close;
      request.signal.addEventListener("abort", close, { once: true });
      emit("retry: 2000\n\n");
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
