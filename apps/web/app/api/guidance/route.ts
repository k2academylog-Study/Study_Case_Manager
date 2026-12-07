import { NextResponse } from "next/server";
import { z } from "zod";
import { actor } from "@/lib/db";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const user = await actor();
  if (!user) return fail("Sign in to continue.", 401);
  if (user.mustChangePassword) return fail("Password setup required.", 403);

  const studentParam = new URL(request.url).searchParams.get("studentId");
  const studentId = studentParam ? z.uuid().safeParse(studentParam) : null;
  if (studentId && !studentId.success) return fail("Invalid student identifier.", 400);

  const client = user.client;
  const pid = studentId?.success ? studentId.data : null;

  if (user.role === "psychologist") {
    const [{ data: reports }, { data: stress }] = await Promise.all([
      client
        .from("psychology_guidance_reports")
        .select("*")
        .eq("institution_id", user.institution_id)
        .order("report_date", { ascending: false }),
      pid
        ? client
            .from("student_stress_assessments")
            .select("*")
            .eq("institution_id", user.institution_id)
            .eq("student_id", pid)
            .order("assessment_date", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);
    return NextResponse.json({ reports: reports ?? [], stress: stress ?? [] }, { headers: { "Cache-Control": "no-store" } });
  }

  // Admin & authorised teaching staff receive strictly scoped RPC projections only
  const [sharedReports, sharedStress, studentApproved] = await Promise.all([
    client.rpc("read_shared_guidance_reports", { p_student_id: pid }),
    pid ? client.rpc("read_shared_student_stress", { p_student_id: pid }) : Promise.resolve({ data: [], error: null }),
    pid ? client.rpc("read_student_approved_guidance", { p_student_id: pid }) : Promise.resolve({ data: [], error: null }),
  ]);
  return NextResponse.json(
    {
      reports: sharedReports.data ?? [],
      stress: (sharedStress.data as unknown[] | null)?.[0] ?? null,
      studentGuidance: studentApproved.data ?? [],
      errors: {
        reports: Boolean(sharedReports.error),
        stress: Boolean(sharedStress.error),
        studentGuidance: Boolean(studentApproved.error),
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
