import { actor } from "@/lib/db";
import { z } from "zod";

const query = z.object({ batchId: z.uuid(), examId: z.uuid().nullable() });

export async function GET(request: Request) {
  const user = await actor("staff");
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (user.role !== "staff") return Response.json({ error: "Staff access is required." }, { status: 403 });
  const expectedAccountId = request.headers.get("x-scm-account-id");
  if (expectedAccountId && expectedAccountId !== user.userId) {
    return Response.json({ error: "Sign in again with the account that opened this page." }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const parsed = query.safeParse({ batchId: params.get("batchId"), examId: params.get("examId") });
  if (!parsed.success) return Response.json({ error: "Choose a valid batch and exam." }, { status: 400 });

  const { data, error } = await user.client.rpc("read_school_marks", {
    p_batch_id: parsed.data.batchId,
    p_exam_id: parsed.data.examId,
  });
  if (error?.code === "42501") return Response.json({ error: "This batch or school exam is unavailable." }, { status: 403 });
  if (error?.code === "P0001") return Response.json({ error: error.message }, { status: 400 });
  if (error?.code === "PGRST202") {
    return Response.json({ error: "School Marks is unavailable until the database update is applied." }, { status: 503 });
  }
  if (error || !data) {
    console.error("School Marks could not be loaded:", error?.code);
    return Response.json({ error: "Could not load school marks. Try again." }, { status: 503 });
  }
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
