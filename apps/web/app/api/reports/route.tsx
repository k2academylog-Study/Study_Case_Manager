import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { actor, apiAllowed, appUrl } from "@/lib/supabase";
import { loadData } from "@/lib/data";
import { AcademicPdf, ScopedGuidancePdf, type ScopedGuidancePdfData } from "@/lib/pdf";
import { makeReport, reportTypes } from "@/lib/report";
import { guidanceSectionBlocks, PSYCHOLOGY_SECTIONS, stressDescriptor } from "@/lib/psychology";

export const maxDuration = 60;

const filter = z.object({
  type: z.string().refine(
    type =>
      Object.hasOwn(reportTypes, type) ||
      ["psych_assessment", "guidance_private", "guidance_admin", "guidance_staff", "guidance_student"].includes(type)
  ),
  personId: z.uuid().optional(),
  templateId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  classId: z.uuid().optional(),
  batchId: z.uuid().optional(),
  subjectId: z.uuid().optional(),
  staffId: z.uuid().optional(),
});

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function POST(request: Request) {
  if (![new URL(request.url).origin, new URL(appUrl()).origin].includes(request.headers.get("origin") ?? "")) {
    return error("Invalid request origin.", 403);
  }
  const user = await actor();
  if (!user) return error("Sign in to continue.", 401);
  if (user.mustChangePassword) return error("Password setup is required.", 403);
  if (!(await apiAllowed(user.client, "reports"))) return error("Too many PDF requests. Try again shortly.", 429);

  const body = await request.json().catch(() => null);
  const parsed = filter.safeParse(body);
  if (!parsed.success) return error("Check the report filters.", 400);

  const { type, personId, templateId, from, to } = parsed.data;
  if (from && to && from > to) return error("The reporting period is invalid.", 400);

  // 1. Confidential & Authorised Guidance / Psychology PDFs (recipient-enforced server-side)
  if (["psych_assessment", "guidance_private", "guidance_admin", "guidance_staff", "guidance_student"].includes(type)) {
    if (!personId || !templateId) return error("Select a student and report record.", 400);

    try {
      const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
      const [{ data: instRow }, { data: studRow }] = await Promise.all([
        user.client.from("institution_settings").select("institution_name, logo_path").eq("institution_id", user.institution_id).maybeSingle(),
        user.client.from("students").select("id, name, admission_number, batch_id").eq("id", personId).maybeSingle(),
      ]);
      if (!studRow) return error("Student record is unavailable.", 404);

      const { data: batchRow } = await user.client
        .from("batches")
        .select("name, class_id")
        .eq("id", studRow.batch_id)
        .maybeSingle();
      const { data: classRow } = batchRow?.class_id
        ? await user.client.from("classes").select("name").eq("id", batchRow.class_id).maybeSingle()
        : { data: null };

      const institution = String(instRow?.institution_name ?? "K2 Academy");
      const classBatch = [classRow?.name, batchRow?.name].filter(Boolean).join(" · ") || "—";

      let docData: ScopedGuidancePdfData | null = null;

      if (type === "psych_assessment") {
        if (user.role !== "psychologist" || !user.psychologistId) {
          return error("Psychologist access is required for private assessment PDFs.", 403);
        }
        const { data: assess } = await user.client
          .from("psychology_assessments")
          .select("*")
          .eq("id", templateId)
          .eq("student_id", personId)
          .maybeSingle();
        if (!assess) return error("Assessment not found.", 404);

        const [{ data: secs }, { data: ratings }, { data: stressRows }] = await Promise.all([
          user.client.from("psychology_assessment_sections").select("*").eq("assessment_id", assess.id),
          user.client.from("psychology_monthly_ratings").select("*").eq("assessment_id", assess.id),
          user.client.from("student_stress_assessments").select("*").eq("student_id", personId).order("assessment_date", { ascending: false }).limit(1),
        ]);

        const blocks: { heading: string; body: string }[] = [];
        for (const spec of PSYCHOLOGY_SECTIONS) {
          const sRow = (secs ?? []).find(r => r.section_key === spec.key);
          const obs = Array.isArray(sRow?.selected_observations) ? sRow.selected_observations.join(", ") : "None";
          const notes = sRow?.manual_notes ? String(sRow.manual_notes) : "No manual notes recorded.";
          blocks.push({
            heading: `Section ${spec.number}: ${spec.title}`,
            body: `Observations: ${obs}\nNotes: ${notes}`,
          });
        }
        if ((ratings ?? []).length > 0) {
          blocks.push({
            heading: "Monthly Psychologist Assessment Ratings (Behavioural Observations Only)",
            body: (ratings ?? []).map(r => `${String(r.assessment_area).replaceAll("_", " ")}: ${r.rating ?? "Not Assessed"}/5`).join(" | "),
          });
        }
        if ((stressRows ?? []).length > 0 && stressRows![0].stress_level != null) {
          const sd = stressDescriptor(Number(stressRows![0].stress_level));
          blocks.push({
            heading: "Latest Recorded Stress Level (Psychologist Private Copy)",
            body: `Level ${stressRows![0].stress_level} (${sd?.label ?? ""}) recorded on ${stressRows![0].assessment_date}`,
          });
        }

        docData = {
          institution,
          audienceLabel: "CONFIDENTIAL PSYCHOLOGIST ASSESSMENT",
          title: `Psychological Assessment (${String(assess.assessment_month)})`,
          studentName: String(studRow.name),
          studentId: String(studRow.admission_number ?? "—"),
          classBatch,
          reportDate: String(assess.assessment_date),
          psychologistName: user.display_name,
          psychologistDesignation: "School Psychologist",
          generatedAt,
          confidentialityNotice:
            "STRICTLY CONFIDENTIAL — PSYCHOLOGIST USE ONLY. This private behavioural observation record is not a clinical diagnosis and must not be circulated without authorised consent.",
          blocks,
        };
      } else if (type === "guidance_private" || type === "guidance_admin" || type === "guidance_staff") {
        const privateCopy = type === "guidance_private";
        if (privateCopy && (user.role !== "psychologist" || !user.psychologistId)) {
          return error("Psychologist access is required for private guidance PDFs.", 403);
        }
        if (type === "guidance_admin" && user.role !== "admin") return error("Administrator access required.", 403);
        if (type === "guidance_staff" && user.role !== "staff") return error("Authorised staff access required.", 403);

        let report: Record<string, unknown> | undefined;
        if (privateCopy) {
          const { data } = await user.client.from("psychology_guidance_reports").select("*")
            .eq("id", templateId).eq("student_id", personId).maybeSingle();
          report = data ?? undefined;
        } else {
          const { data } = await user.client.rpc("read_shared_guidance_reports", { p_student_id: personId });
          report = (data as Record<string, unknown>[] | null)?.find(row => row.id === templateId);
        }
        if (!report) return error("This guidance report is unavailable or access has been revoked.", privateCopy ? 404 : 403);

        const content = (report[privateCopy ? "approved_report_content" : "approved_content"] as Record<string, unknown> | undefined) ?? {};
        const blocks: { heading: string; body: string }[] = [];

        if (report.shared_stress_level != null) {
          const sd = stressDescriptor(Number(report.shared_stress_level));
          blocks.push({ heading: "Stress Level", body: `Level ${report.shared_stress_level} — ${sd?.label ?? ""}` });
        }
        if (content.guidance_summary) blocks.push({ heading: "Guidance Summary", body: String(content.guidance_summary) });
        for (const section of guidanceSectionBlocks(content)) {
          blocks.push({
            heading: `Section ${section.number}: ${section.title}`,
            body: [section.observations.join("\n"), section.notes, section.ratings.join("\n")].filter(Boolean).join("\n"),
          });
        }
        if (content.recommended_academic_support) blocks.push({ heading: "Recommended Academic Support", body: String(content.recommended_academic_support) });
        if (content.recommended_emotional_support) blocks.push({ heading: "Recommended Emotional Support", body: String(content.recommended_emotional_support) });
        if (content.recommended_classroom_adjustments) blocks.push({ heading: "Recommended Classroom Adjustments", body: String(content.recommended_classroom_adjustments) });
        if (content.teacher_action_points) blocks.push({ heading: "Teacher Action Points", body: String(content.teacher_action_points) });
        if (content.followup_instructions) blocks.push({ heading: "Follow-up Instructions", body: String(content.followup_instructions) });

        docData = {
          institution,
          audienceLabel: privateCopy ? "PRIVATE PSYCHOLOGIST GUIDANCE COPY"
            : type === "guidance_admin" ? "ADMINISTRATOR GUIDANCE REPORT" : "STAFF GUIDANCE REPORT",
          title: String(report.report_title),
          studentName: String(studRow.name),
          studentId: String(studRow.admission_number ?? "?"),
          classBatch,
          reportDate: String(report.report_date),
          psychologistName: privateCopy ? user.display_name : String(report.psychologist_name ?? "School Psychologist"),
          psychologistDesignation: String(report.psychologist_designation ?? "School Psychologist"),
          generatedAt,
          confidentialityNotice: privateCopy
            ? "CONFIDENTIAL. FOR THE PSYCHOLOGIST’S USE."
            : "CONFIDENTIAL INSTITUTIONAL GUIDANCE. Contains psychologist-approved guidance sections.",
          blocks,
        };
      } else {
        // guidance_student — ONLY explicitly Share-with-Student approved fields!
        const { data: studentApproved } = await user.client.rpc("read_student_approved_guidance", { p_student_id: personId });
        const rep = (studentApproved as Record<string, unknown>[] | null)?.find(r => r.id === templateId);
        if (!rep) return error("Student-facing guidance has not been approved for this report.", 403);
        const sc = (rep.student_approved_content as Record<string, unknown> | undefined) ?? {};
        const blocks: { heading: string; body: string }[] = [];
        if (sc.summary) blocks.push({ heading: "Guidance Summary", body: String(sc.summary) });
        if (sc.encouragement_note) blocks.push({ heading: "Encouragement Note", body: String(sc.encouragement_note) });
        if (sc.study_tips) blocks.push({ heading: "Helpful Study Habits & Tips", body: String(sc.study_tips) });
        if (sc.next_steps) blocks.push({ heading: "Next Steps", body: String(sc.next_steps) });
        if (rep.shared_stress_level != null) {
          const sd = stressDescriptor(Number(rep.shared_stress_level));
          blocks.push({ heading: "Wellness Check-in Level", body: `Level ${rep.shared_stress_level} — ${sd?.label ?? ""}` });
        }

        docData = {
          institution,
          audienceLabel: "STUDENT-FACING GUIDANCE REPORT",
          title: String(rep.report_title),
          studentName: String(studRow.name),
          studentId: String(studRow.admission_number ?? "—"),
          classBatch,
          reportDate: String(rep.report_date),
          psychologistName: String(rep.psychologist_name ?? "School Psychologist"),
          psychologistDesignation: String(rep.psychologist_designation ?? "School Psychologist"),
          generatedAt,
          confidentialityNotice:
            "STUDENT SUPPORT SUMMARY. Shared with student approval by the institutional psychologist. Focuses strictly on supportive growth strategies.",
          blocks,
        };
      }

      const buffer = await renderToBuffer(<ScopedGuidancePdf doc={docData} />);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${type}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[api/reports scoped pdf]:", err);
      return error("The authorised PDF could not be generated.", 502);
    }
  }

  // 2. Existing Academic Reports Flow (Admin only)
  if (user.role !== "admin") return error("Administrator access is required.", 403);
  if (["student", "staff"].includes(type) && !personId) return error("Select a report subject.", 400);

  try {
    const data = await loadData("reports", { from, to, studentId: type === "student" ? personId : undefined });
    if (data.dataset_limits?.length) return error("Narrow the reporting period or choose an individual report.", 422);
    if ((type === "student" && !data.students?.some(r => r.id === personId)) || (type === "staff" && !data.staff?.some(r => r.id === personId))) {
      return error("The report subject was not found.", 404);
    }
    const report = makeReport(data, parsed.data);

    // Include Student Stress Level in Student Academic PDF ONLY if explicitly authorised for Admin!
    if (type === "student" && personId) {
      try {
        const { data: stressRows } = await user.client.rpc("read_shared_student_stress", { p_student_id: personId });
        const sharedStress = (stressRows as { has_shared_stress?: boolean; stress_level?: number; assessment_date?: string; guidance_summary?: string }[] | null)?.[0];
        if (sharedStress?.has_shared_stress && sharedStress.stress_level != null) {
          const desc = stressDescriptor(sharedStress.stress_level);
          report.sections.push({
            title: "Student Stress Level (Authorised)",
            headers: ["Stress level", "Description", "Assessment date", "Authorised guidance"],
            rows: [[
              `Level ${sharedStress.stress_level}`,
              desc?.label ?? "—",
              String(sharedStress.assessment_date ?? "—"),
              sharedStress.guidance_summary ? String(sharedStress.guidance_summary) : "—",
            ]],
          });
        }
      } catch {}
    }

    const logo = data.institution_settings?.[0]?.logo_path;
    if (typeof logo === "string") {
      const { data: blob } = await user.client.storage.from("academic-files").download(logo);
      if (blob && ["image/png", "image/jpeg"].includes(blob.type) && blob.size <= 3_000_000) {
        report.logo = "data:" + blob.type + ";base64," + Buffer.from(await blob.arrayBuffer()).toString("base64");
      }
    }
    const rowCount = report.sections.reduce((sum, section) => sum + section.rows.length, 0);
    if (rowCount > 2200) return error("Narrow the reporting period or choose a smaller group.", 422);
    const buffer = await renderToBuffer(<AcademicPdf report={report} />);
    const id = crypto.randomUUID();
    const path = user.institution_id + "/" + id + ".pdf";
    const bucket = user.client.storage.from("academic-reports");
    const uploaded = await bucket.upload(path, buffer, { contentType: "application/pdf", upsert: false });
    if (uploaded.error) return error("Report storage is unavailable.", 502);
    const { error: insertError } = await user.client.from("generated_reports").insert({
      id,
      institution_id: user.institution_id,
      title: report.title,
      report_type: type,
      subject_id: personId,
      storage_path: path,
      requested_by: user.userId,
      filters: parsed.data,
    });
    if (insertError) {
      await bucket.remove([path]);
      return error("The report history could not be saved.", 502);
    }
    const signed = await bucket.createSignedUrl(path, 60, { download: "academic-report.pdf" });
    if (signed.error || !signed.data) return error("The report was saved. Open it again from report history.", 502);
    await user.client.from("report_access_logs").insert({ institution_id: user.institution_id, report_id: id, user_id: user.userId });
    return NextResponse.json({ url: signed.data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("The report could not be generated.", 502);
  }
}

export async function GET(request: Request) {
  const user = await actor();
  if (user?.role !== "admin") return error("Administrator access is required.", 403);
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return error("Invalid report.", 400);
  const { data } = await user.client
    .from("generated_reports")
    .select("storage_path")
    .eq("id", id.data)
    .eq("institution_id", user.institution_id)
    .maybeSingle();
  if (!data) return error("Report not found.", 404);
  const { data: signed } = await user.client.storage.from("academic-reports").createSignedUrl(data.storage_path, 60, { download: "academic-report.pdf" });
  if (!signed) return error("The report file is unavailable.", 502);
  await user.client.from("report_access_logs").insert({ institution_id: user.institution_id, report_id: id.data, user_id: user.userId });
  return NextResponse.redirect(signed.signedUrl, 303);
}
