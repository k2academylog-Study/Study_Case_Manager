import { NextResponse } from "next/server";
import { z } from "zod";
import {
  saveAssessmentSchema,
  saveFollowupSchema,
  saveGuidanceSchema,
  saveStressSchema,
} from "@/lib/psychology";
import { actor, apiAllowed, appUrl } from "@/lib/supabase";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

const commandSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("save-assessment"), payload: saveAssessmentSchema }),
  z.object({ operation: z.literal("save-stress"), payload: saveStressSchema }),
  z.object({ operation: z.literal("save-guidance"), payload: saveGuidanceSchema }),
  z.object({
    operation: z.literal("revoke-share"),
    resource_type: z.enum(["guidance_report", "stress_assessment", "assessment_section"]),
    resource_id: z.uuid(),
    share_id: z.uuid().optional(),
  }),
  z.object({ operation: z.literal("save-followup"), payload: saveFollowupSchema }),
]);

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || ![new URL(request.url).origin, new URL(appUrl()).origin].includes(origin)) {
    return fail("Invalid request origin.", 403);
  }
  const user = await actor();
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "psychologist" || !user.psychologistId) {
    return fail("Psychologist portal access is required.", 403);
  }
  if (user.mustChangePassword) {
    return fail("Update your temporary password before using the psychologist portal.", 403);
  }
  if (!(await apiAllowed(user.client, "academic"))) {
    return fail("Too many requests. Try again shortly.", 429);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail("Invalid JSON payload.");
  }

  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Check submitted psychological record fields.");
  }

  const client = user.client;
  const institutionId = user.institution_id;
  const psychologistId = user.psychologistId;
  const cmd = parsed.data;

  try {
    if (cmd.operation === "save-assessment") {
      const p = cmd.payload;
      // Verify student visibility via RLS before saving
      const { data: studentRow } = await client
        .from("students")
        .select("id")
        .eq("id", p.student_id)
        .maybeSingle();
      if (!studentRow) return fail("Student is not assigned to your caseload.", 403);

      const { data: existing } = await client
        .from("psychology_assessments")
        .select("id, revision_number")
        .eq("id", p.id)
        .eq("institution_id", institutionId)
        .eq("psychologist_id", psychologistId)
        .maybeSingle();

      const nextRevision =
        existing && p.status === "revised"
          ? Number(existing.revision_number ?? 1) + 1
          : p.revision_number ?? existing?.revision_number ?? 1;

      const { error: assessErr } = await client.from("psychology_assessments").upsert(
        {
          id: p.id,
          institution_id: institutionId,
          psychologist_id: psychologistId,
          student_id: p.student_id,
          academic_year_id: p.academic_year_id ?? null,
          assessment_date: p.assessment_date,
          assessment_month: p.assessment_month,
          status: p.status,
          overall_monthly_rating: p.overall_monthly_rating ?? null,
          parent_assessment_id: p.parent_assessment_id ?? null,
          revision_number: nextRevision,
          request_id: p.request_id,
        },
        { onConflict: "id" }
      );
      if (assessErr) return fail(assessErr.message || "Could not save assessment.", 403);

      for (const sec of p.sections) {
        const { error: secErr } = await client.from("psychology_assessment_sections").upsert(
          {
            institution_id: institutionId,
            assessment_id: p.id,
            section_key: sec.section_key,
            selected_observations: sec.selected_observations,
            observation_details: sec.observation_details,
            manual_notes: sec.manual_notes,
            is_completed: sec.is_completed,
          },
          { onConflict: "assessment_id,section_key" }
        );
        if (secErr) return fail(secErr.message || "Could not save assessment section.", 400);
      }

      await client.from("psychology_monthly_ratings").delete().eq("assessment_id", p.id);
      if (p.monthly_ratings.length > 0) {
        const { error: rateErr } = await client.from("psychology_monthly_ratings").insert(
          p.monthly_ratings.map(r => ({
            institution_id: institutionId,
            assessment_id: p.id,
            assessment_area: r.assessment_area,
            rating: r.rating,
          }))
        );
        if (rateErr) return fail(rateErr.message || "Could not save monthly ratings.", 400);
      }

      if (p.followup) {
        await client.from("psychology_followups").insert({
          institution_id: institutionId,
          psychologist_id: psychologistId,
          student_id: p.student_id,
          assessment_id: p.id,
          scheduled_date: p.followup.scheduled_date,
          scheduled_time: p.followup.scheduled_time || null,
          purpose: p.followup.purpose,
          status: p.followup.status,
        });
      }

      return NextResponse.json({ id: p.id, saved: true, status: p.status });
    }

    if (cmd.operation === "save-stress") {
      const p = cmd.payload;
      const { data: studentRow } = await client
        .from("students")
        .select("id")
        .eq("id", p.student_id)
        .maybeSingle();
      if (!studentRow) return fail("Student is not assigned to your caseload.", 403);

      // Historical insert only — never overwrite previous stress records
      const stressId = p.id ?? crypto.randomUUID();
      const { error: insErr } = await client.from("student_stress_assessments").insert({
        id: stressId,
        institution_id: institutionId,
        student_id: p.student_id,
        psychologist_id: psychologistId,
        stress_level: p.stress_level,
        assessment_date: p.assessment_date,
        observation_source: p.observation_source,
        confidential_notes: p.confidential_notes || null,
        next_review_date: p.next_review_date || null,
      });
      if (insErr) return fail(insErr.message || "Could not record stress assessment.", 403);

      // Deactivate previous direct stress_assessment shares for this student before applying explicit visibility
      await client
        .from("psychology_report_shares")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("institution_id", institutionId)
        .eq("psychologist_id", psychologistId)
        .eq("student_id", p.student_id)
        .eq("resource_type", "stress_assessment")
        .eq("is_active", true);

      if (p.visibility !== "psychologist_only" && p.stress_level !== null) {
        const approvedFields = {
          include_stress_level: true,
          include_stress_trend: p.include_stress_trend,
          share_with_student: p.share_with_student,
        };
        if (p.visibility === "specific_staff" && p.recipient_staff_ids?.length) {
          for (const staffId of p.recipient_staff_ids) {
            await client.from("psychology_report_shares").insert({
              institution_id: institutionId,
              psychologist_id: psychologistId,
              student_id: p.student_id,
              resource_type: "stress_assessment",
              resource_id: stressId,
              recipient_type: "specific_staff",
              recipient_staff_id: staffId,
              approved_fields: approvedFields,
              is_active: true,
            });
          }
        } else {
          await client.from("psychology_report_shares").insert({
            institution_id: institutionId,
            psychologist_id: psychologistId,
            student_id: p.student_id,
            resource_type: "stress_assessment",
            resource_id: stressId,
            recipient_type: p.visibility,
            approved_fields: approvedFields,
            is_active: true,
          });
        }
      }

      return NextResponse.json({ id: stressId, saved: true });
    }

    if (cmd.operation === "save-guidance") {
      const p = cmd.payload;
      const { data: studentRow } = await client
        .from("students")
        .select("id")
        .eq("id", p.student_id)
        .maybeSingle();
      if (!studentRow) return fail("Student is not assigned to your caseload.", 403);

      const approvedContent = {
        selected_sections: p.selected_sections,
        selected_observations: p.selected_observations,
        manual_notes: p.approved_fields.include_manual_notes ? p.manual_notes : {},
        monthly_ratings: p.approved_fields.include_monthly_ratings ? p.monthly_ratings : {},
        guidance_summary: p.guidance_summary,
        recommended_academic_support: p.recommended_academic_support,
        recommended_emotional_support: p.recommended_emotional_support,
        recommended_classroom_adjustments: p.recommended_classroom_adjustments,
        teacher_action_points: p.teacher_action_points,
        followup_instructions: p.followup_instructions,
      };

      const { error: grErr } = await client.from("psychology_guidance_reports").upsert(
        {
          id: p.id,
          institution_id: institutionId,
          psychologist_id: psychologistId,
          student_id: p.student_id,
          assessment_id: p.assessment_id ?? null,
          stress_assessment_id: p.stress_assessment_id ?? null,
          report_title: p.report_title,
          report_date: p.report_date,
          next_review_date: p.next_review_date ?? null,
          approved_report_content: approvedContent,
          student_approved_content: p.share_with_student ? p.student_approved_content ?? null : null,
          shared_stress_level: p.share_stress_level ? p.shared_stress_level ?? null : null,
          share_stress_level: p.share_stress_level,
          share_stress_trend: p.share_stress_trend,
          share_with_student: p.share_with_student,
          status: p.status,
        },
        { onConflict: "id" }
      );
      if (grErr) return fail(grErr.message || "Could not save guidance report.", 403);

      // Reset active shares for this guidance report and re-create according to explicit permissions
      await client
        .from("psychology_report_shares")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("institution_id", institutionId)
        .eq("psychologist_id", psychologistId)
        .eq("resource_type", "guidance_report")
        .eq("resource_id", p.id)
        .eq("is_active", true);

      const isPublishable = p.status === "published" || p.status === "updated";
      if (isPublishable && p.recipient_type !== "psychologist_only") {
        const fields = {
          ...p.approved_fields,
          section_keys: p.selected_sections,
          include_stress_level: p.share_stress_level && p.approved_fields.include_stress_level,
          include_stress_trend: p.share_stress_trend && p.approved_fields.include_stress_trend,
          share_with_student: false,
        };
        if (p.recipient_type === "specific_staff") {
          for (const staffId of p.recipient_staff_ids) {
            await client.from("psychology_report_shares").insert({
              institution_id: institutionId,
              psychologist_id: psychologistId,
              student_id: p.student_id,
              resource_type: "guidance_report",
              resource_id: p.id,
              recipient_type: "specific_staff",
              recipient_staff_id: staffId,
              approved_fields: fields,
              is_active: true,
            });
          }
        } else {
          await client.from("psychology_report_shares").insert({
            institution_id: institutionId,
            psychologist_id: psychologistId,
            student_id: p.student_id,
            resource_type: "guidance_report",
            resource_id: p.id,
            recipient_type: p.recipient_type,
            approved_fields: fields,
            is_active: true,
          });
        }
      }

      // Separate Student Approval Permission (never implicit via Admin/Staff shares)
      if (isPublishable && p.share_with_student) {
        await client.from("psychology_report_shares").insert({
          institution_id: institutionId,
          psychologist_id: psychologistId,
          student_id: p.student_id,
          resource_type: "guidance_report",
          resource_id: p.id,
          recipient_type: "student",
          approved_fields: {
            share_with_student: true,
            include_stress_level: Boolean(p.student_approved_content?.include_stress_level && p.share_stress_level),
          },
          is_active: true,
        });
      }

      return NextResponse.json({ id: p.id, saved: true, status: p.status });
    }

    if (cmd.operation === "revoke-share") {
      let q = client
        .from("psychology_report_shares")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("institution_id", institutionId)
        .eq("psychologist_id", psychologistId)
        .eq("resource_type", cmd.resource_type)
        .eq("resource_id", cmd.resource_id);
      if (cmd.share_id) q = q.eq("id", cmd.share_id);
      const { error: revErr } = await q;
      if (revErr) return fail(revErr.message || "Could not revoke access.", 403);

      if (!cmd.share_id && cmd.resource_type === "guidance_report") {
        await client
          .from("psychology_guidance_reports")
          .update({ status: "access_revoked", share_with_student: false })
          .eq("id", cmd.resource_id)
          .eq("institution_id", institutionId)
          .eq("psychologist_id", psychologistId);
      }

      return NextResponse.json({ revoked: true });
    }

    // save-followup
    const p = cmd.payload;
    const { data: studentRow } = await client
      .from("students")
      .select("id")
      .eq("id", p.student_id)
      .maybeSingle();
    if (!studentRow) return fail("Student is not assigned to your caseload.", 403);

    const { error: fuErr } = await client.from("psychology_followups").upsert(
      {
        id: p.id,
        institution_id: institutionId,
        psychologist_id: psychologistId,
        student_id: p.student_id,
        assessment_id: p.assessment_id ?? null,
        guidance_report_id: p.guidance_report_id ?? null,
        parent_followup_id: p.parent_followup_id ?? null,
        scheduled_date: p.scheduled_date,
        scheduled_time: p.scheduled_time || null,
        purpose: p.purpose,
        progress_notes: p.progress_notes || null,
        confidential_notes: p.confidential_notes || null,
        status: p.status,
      },
      { onConflict: "id" }
    );
    if (fuErr) return fail(fuErr.message || "Could not save follow-up.", 403);
    return NextResponse.json({ id: p.id, saved: true });
  } catch (err) {
    console.error("[api/psychology]:", err);
    return fail("This psychological record request could not be completed.", 500);
  }
}
