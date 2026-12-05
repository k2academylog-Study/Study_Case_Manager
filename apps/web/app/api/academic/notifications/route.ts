import { actor } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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
