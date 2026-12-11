import { z } from "zod";
import { actor } from "@/lib/db";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const user = await actor("staff");
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "psychologist" || !user.psychologistId) {
    return fail("Psychologist portal access is required.", 403);
  }
  if (user.mustChangePassword) return fail("Update your temporary password to continue.", 403);
  const accountId = request.headers.get("x-scm-account-id");
  if (accountId && accountId !== user.userId) {
    return fail("Sign in again with the account that opened this page.", 401);
  }

  const student = z.uuid().safeParse(new URL(request.url).searchParams.get("student"));
  if (!student.success) return fail("Choose a valid student.", 400);

  const { data, error } = await user.client.rpc("read_psychologist_student_details", { p_student_id: student.data });
  if (error?.code === "42501") return fail("This student is unavailable.", 403);
  if (error?.code === "PGRST202") return fail("Student Details requires the latest database update.", 503);
  if (error || !data) {
    console.error("Psychologist student details could not be loaded:", error?.code);
    return fail("Could not load the student’s records. Try again.", 503);
  }
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
