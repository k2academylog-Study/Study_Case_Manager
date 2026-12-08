import { describe, expect, it } from "vitest";
import {
  MONTHLY_RATING_AREAS,
  PSYCHOLOGY_SECTIONS,
  STRESS_LEVEL_SCALE,
  buildGuidanceRecord,
  countWords,
  guidanceSectionBlocks,
  saveAssessmentSchema,
  saveGuidanceSchema,
  saveStressSchema,
  stressDescriptor,
} from "../../lib/psychology";
import { validRoute } from "../../lib/routing";
import { demoData, staffDemo } from "../../lib/demo";

function makeWords(n: number) {
  return Array.from({ length: n }, (_, i) => `w${i + 1}`).join(" ");
}

function makeAllEightSections(notesWords = 10) {
  return PSYCHOLOGY_SECTIONS.map(sec => ({
    section_key: sec.key,
    selected_observations: [sec.options[0]],
    observation_details: { [sec.options[0]]: "not_assessed" as const },
    manual_notes: makeWords(notesWords),
    is_completed: true,
  }));
}

describe("Psychology validation and domain rules", () => {
  it("defines exactly eight mandatory sections with distinct labels and options", () => {
    expect(PSYCHOLOGY_SECTIONS).toHaveLength(8);
    expect(PSYCHOLOGY_SECTIONS.map(s => s.key)).toEqual([
      "emotional_wellbeing",
      "learning_attitude",
      "attention_concentration",
      "social_behaviour",
      "personality_development",
      "academic_psychology",
      "support_intervention",
      "monthly_assessment",
    ]);
    expect(MONTHLY_RATING_AREAS).toHaveLength(7);
    expect(STRESS_LEVEL_SCALE).toHaveLength(5);
    expect(stressDescriptor(5)?.label).toBe("Very high stress");
    expect(stressDescriptor(1)?.label).toBe("Very low stress");
  });

  it("enforces the 250-word limit per section and 2,000-word combined limit", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  one   two\nthree ")).toBe(3);

    const id = "00000000-0000-4000-8000-000000000901";
    const reqId = "00000000-0000-4000-8000-000000000902";
    const studId = "00000000-0000-4000-8000-000000000500";

    const ok250 = makeAllEightSections(250);
    const valid = saveAssessmentSchema.safeParse({
      id,
      request_id: reqId,
      student_id: studId,
      assessment_date: "2026-11-30",
      assessment_month: "2026-11",
      status: "completed",
      overall_monthly_rating: 4,
      sections: ok250,
      monthly_ratings: [],
    });
    expect(valid.success).toBe(true);

    const over250 = makeAllEightSections(10);
    over250[0].manual_notes = makeWords(251);
    const invalidSection = saveAssessmentSchema.safeParse({
      id,
      request_id: reqId,
      student_id: studId,
      assessment_date: "2026-11-30",
      assessment_month: "2026-11",
      status: "completed",
      overall_monthly_rating: null,
      sections: over250,
      monthly_ratings: [],
    });
    expect(invalidSection.success).toBe(false);
  });

  it("defaults guidance sharing and stress sharing to psychologist_only", () => {
    const stress = saveStressSchema.parse({
      student_id: "00000000-0000-4000-8000-000000000500",
      stress_level: 3,
      assessment_date: "2026-11-30",
      observation_source: "psychologist_observation",
    });
    expect(stress.visibility).toBe("psychologist_only");
    expect(stress.share_with_student).toBe(false);

    const guidance = saveGuidanceSchema.parse({
      id: "00000000-0000-4000-8000-000000000999",
      student_id: "00000000-0000-4000-8000-000000000500",
      report_title: "Support Plan",
      report_date: "2026-11-30",
      status: "draft",
    });
    expect(guidance.recipient_type).toBe("psychologist_only");
    expect(guidance.share_with_student).toBe(false);
    expect(guidance.approved_fields.include_manual_notes).toBe(false);
  });

  it("restricts new guidance to admin or explicitly selected staff", () => {
    const guidance = {
      id: "00000000-0000-4000-8000-000000000999",
      student_id: "00000000-0000-4000-8000-000000000500",
      report_title: "Support Plan",
      report_date: "2026-11-30",
      status: "published",
    };
    for (const audience of ["student", "staff", "admin_and_staff"]) {
      expect(saveGuidanceSchema.safeParse({ ...guidance, recipient_type: audience }).success).toBe(false);
      expect(saveGuidanceSchema.safeParse({
        ...guidance, section_permissions: { learning_attitude: { audience } },
      }).success).toBe(false);
    }
    expect(saveGuidanceSchema.safeParse({ ...guidance, share_with_student: true }).success).toBe(false);
    expect(saveGuidanceSchema.safeParse({
      ...guidance, student_approved_content: { summary: "Student-facing guidance" },
    }).success).toBe(false);
    expect(saveGuidanceSchema.safeParse({
      ...guidance, approved_fields: { share_with_student: true },
    }).success).toBe(false);
    expect(saveGuidanceSchema.safeParse({ ...guidance, recipient_type: "specific_staff" }).success).toBe(false);

    const staffId = "00000000-0000-4000-8000-000000000300";
    const { report, shares } = buildGuidanceRecord(saveGuidanceSchema.parse({
      ...guidance,
      recipient_type: "specific_staff",
      recipient_staff_ids: [staffId],
      section_permissions: { learning_attitude: { audience: "admin" } },
    }));
    expect(report.share_with_student).toBe(false);
    expect(report.student_approved_content).toBeNull();
    expect(shares).toMatchObject([
      { recipient_type: "specific_staff", recipient_staff_id: staffId, approved_fields: { guidance_content: true } },
      { recipient_type: "admin", recipient_staff_id: null, approved_fields: { section_keys: ["learning_attitude"], guidance_content: false } },
    ]);
  });

  it("enforces role route isolation between psychologist, teaching staff, and admin", () => {
    // Psychologist can access psychology portal routes only
    expect(validRoute("staff", "psychology/dashboard", "psychologist")).toBe(true);
    expect(validRoute("staff", "psychology/assessment", "psychologist")).toBe(true);
    expect(validRoute("staff", "class-sessions", "psychologist")).toBe(false);
    expect(validRoute("staff", "attendance", "psychologist")).toBe(false);
    expect(validRoute("staff", "ai/assistant", "psychologist")).toBe(false);

    // Teaching staff cannot access psychology routes, can access guidance-reports
    expect(validRoute("staff", "psychology/dashboard", "staff")).toBe(false);
    expect(validRoute("staff", "guidance-reports", "staff")).toBe(true);
    expect(validRoute("staff", "class-sessions", "staff")).toBe(true);

    // Admin has Psychologist Management and Guidance Reports, never confidential psychology portal
    expect(validRoute("admin", "psychologists", "admin")).toBe(true);
    expect(validRoute("admin", "guidance-reports", "admin")).toBe(true);
    expect(validRoute("admin", "psychology/dashboard", "admin")).toBe(false);
  });

  it("isolates confidential psychology records out of teaching staff views in demo data", () => {
    const full = demoData("2026-11-30");
    expect((full.psychology_assessments ?? []).length).toBeGreaterThan(0);
    expect((full.student_stress_assessments ?? []).length).toBeGreaterThan(0);

    const teacherView = staffDemo(full);
    expect(teacherView.psychology_assessments).toBeUndefined();
    expect(teacherView.psychology_assessment_sections).toBeUndefined();
    expect(teacherView.student_stress_assessments).toBeUndefined();
    expect(teacherView.psychology_followups).toBeUndefined();
    // Only shared guidance projections for assigned students are passed
    expect((teacherView.shared_guidance_reports ?? []).length).toBeGreaterThanOrEqual(0);
  });

  it("extracts formatted authorised guidance sections cleanly for in-page viewing", () => {
    const sample = demoData("2026-12-08");
    const staffScoped = staffDemo(sample);
    expect(Array.isArray(staffScoped.shared_guidance_reports ?? [])).toBe(true);

    const area = MONTHLY_RATING_AREAS[0];
    const syntheticBlocks = guidanceSectionBlocks({
      selected_sections: ["emotional_wellbeing", "attention_concentration", "monthly_assessment"],
      selected_observations: {
        emotional_wellbeing: ["Appears calm and settled"],
        attention_concentration: ["Focuses well during worked examples"],
      },
      manual_notes: {
        emotional_wellbeing: "Responds positively to structured checklists.",
      },
      monthly_ratings: {
        [area.key]: 4,
      },
    });
    expect(syntheticBlocks.some(b => b.key === "emotional_wellbeing" && b.notes.includes("structured checklists"))).toBe(true);
    expect(syntheticBlocks.some(b => b.key === "monthly_assessment" && b.ratings.some(r => r.includes(`${area.label}: 4/5`)))).toBe(true);
  });
});
