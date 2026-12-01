import { z } from "zod";

export const OBSERVATION_NATURES = [
  { key: "strength", label: "Strength" },
  { key: "area_requiring_support", label: "Area requiring support" },
  { key: "mixed_observation", label: "Mixed observation" },
  { key: "not_assessed", label: "Not assessed" },
] as const;

export type ObservationNature = (typeof OBSERVATION_NATURES)[number]["key"];

export type SectionKey =
  | "emotional_wellbeing"
  | "learning_attitude"
  | "attention_concentration"
  | "social_behaviour"
  | "personality_development"
  | "academic_psychology"
  | "support_intervention"
  | "monthly_assessment";

export type PsychologySectionSpec = {
  number: number;
  key: SectionKey;
  title: string;
  purpose: string;
  notesLabel: string;
  options: readonly string[];
  disclaimer?: string;
  isMonthlyRating?: boolean;
  hasFollowupTrigger?: boolean;
};

export const PSYCHOLOGY_SECTIONS: readonly PsychologySectionSpec[] = [
  {
    number: 1,
    key: "emotional_wellbeing",
    title: "Student Emotional Well-being",
    purpose: "Understand how the student is feeling and managing emotions.",
    notesLabel: "Emotional Well-being Observations",
    options: [
      "Confidence and self-belief",
      "Anxiety or nervousness",
      "Exam-related stress",
      "Ability to manage disappointment",
      "Emotional stability during challenging situations",
      "Willingness to express feelings",
      "Signs of frustration or withdrawal observed in class",
    ],
  },
  {
    number: 2,
    key: "learning_attitude",
    title: "Learning Attitude and Mindset",
    purpose: "Understand how the student approaches learning.",
    notesLabel: "Learning Attitude and Mindset Observations",
    options: [
      "Interest in learning",
      "Curiosity and willingness to ask questions",
      "Fear of making mistakes",
      "Ability to accept corrections",
      "Persistence when facing difficult questions",
      "Independent learning habits",
      "Motivation to improve",
    ],
  },
  {
    number: 3,
    key: "attention_concentration",
    title: "Attention and Concentration",
    purpose: "Observe focus, listening, and task follow-through during academic work.",
    notesLabel: "Attention and Concentration Observations",
    options: [
      "Ability to remain focused",
      "Easily distracted or not",
      "Listening skills",
      "Ability to follow instructions",
      "Task completion",
      "Ability to remember instructions",
      "Ability to maintain attention during activities",
    ],
  },
  {
    number: 4,
    key: "social_behaviour",
    title: "Social Behaviour and Relationships",
    purpose: "Observe peer interactions, teamwork, communication, and classroom respect.",
    notesLabel: "Social Behaviour and Relationship Observations",
    options: [
      "Interaction with classmates",
      "Teamwork and cooperation",
      "Communication skills",
      "Respect for others",
      "Leadership qualities",
      "Ability to handle disagreements",
      "Social withdrawal or difficulty interacting",
    ],
  },
  {
    number: 5,
    key: "personality_development",
    title: "Personality and Personal Development",
    purpose: "Track personal responsibility, discipline, adaptability, and initiative.",
    notesLabel: "Personality and Personal Development Observations",
    options: [
      "Self-confidence",
      "Responsibility",
      "Decision-making",
      "Self-discipline",
      "Time management",
      "Adaptability",
      "Initiative",
      "Positive attitude",
    ],
  },
  {
    number: 6,
    key: "academic_psychology",
    title: "Academic Psychology",
    purpose: "Identify conceptual, recall, expression, and exam-performance behaviours.",
    notesLabel: "Academic Psychology Observations",
    options: [
      "Student understands concepts but struggles to express answers.",
      "Student knows answers but lacks confidence.",
      "Exam fear affects student performance.",
      "Student struggles with memory or recall.",
      "Student has difficulty applying concepts.",
      "Student needs repeated instructions.",
      "Student performs better individually.",
      "Student performs better in groups.",
      "Student has a tendency to give up easily.",
    ],
  },
  {
    number: 7,
    key: "support_intervention",
    title: "Support and Intervention",
    purpose: "Plan non-diagnostic professional guidance, coordination, and follow-up actions.",
    notesLabel: "Support and Intervention Plan",
    hasFollowupTrigger: true,
    options: [
      "Individual counselling required",
      "Study habit guidance required",
      "Confidence-building activities required",
      "Exam stress management required",
      "Parent interaction recommended",
      "Teacher coordination required",
      "Follow-up session required",
    ],
  },
  {
    number: 8,
    key: "monthly_assessment",
    title: "Monthly Psychologist Assessment",
    purpose: "Record structured behavioural ratings across key development areas for this month.",
    notesLabel: "Monthly Assessment Summary",
    isMonthlyRating: true,
    disclaimer: "These ratings are based on observed behaviour and are not psychological diagnoses.",
    options: [
      "Emotional well-being",
      "Learning attitude and mindset",
      "Attention and concentration",
      "Social behaviour and relationships",
      "Personality and personal development",
      "Academic psychology",
      "Support and intervention progress",
    ],
  },
] as const;

export const MONTHLY_RATING_AREAS = [
  { key: "emotional_wellbeing", label: "Emotional well-being" },
  { key: "learning_attitude", label: "Learning attitude and mindset" },
  { key: "attention_concentration", label: "Attention and concentration" },
  { key: "social_behaviour", label: "Social behaviour and relationships" },
  { key: "personality_development", label: "Personality and personal development" },
  { key: "academic_psychology", label: "Academic psychology" },
  { key: "support_intervention_progress", label: "Support and intervention progress" },
] as const;

export type MonthlyRatingAreaKey = (typeof MONTHLY_RATING_AREAS)[number]["key"];

export const MONTHLY_RATING_SCALE = [
  { value: 1, label: "Needs significant support", color: "#dc2626", bg: "#fef2f2", border: "#fecaca" },
  { value: 2, label: "Developing", color: "#d97706", bg: "#fffbeb", border: "#fde68a" },
  { value: 3, label: "Satisfactory", color: "#2563eb", bg: "#eff6ff", border: "#bfdbfe" },
  { value: 4, label: "Good", color: "#059669", bg: "#ecfdf5", border: "#a7f3d0" },
  { value: 5, label: "Very good", color: "#6d28d9", bg: "#f5f3ff", border: "#ddd6fe" },
] as const;

export const STRESS_LEVEL_SCALE = [
  { value: 1, label: "Very low stress", color: "#15803d", bg: "#dcfce7", border: "#86efac", swatch: "#16a34a" },
  { value: 2, label: "Low stress", color: "#4d7c0f", bg: "#ecfccb", border: "#bef264", swatch: "#65a30d" },
  { value: 3, label: "Moderate stress", color: "#a16207", bg: "#fef9c3", border: "#fde047", swatch: "#eab308" },
  { value: 4, label: "High stress", color: "#c2410c", bg: "#ffedd5", border: "#fdba74", swatch: "#f97316" },
  { value: 5, label: "Very high stress", color: "#b91c1c", bg: "#fee2e2", border: "#fca5a5", swatch: "#ef4444" },
] as const;

export const STRESS_SOURCES = [
  { value: "psychologist_observation", label: "Psychologist observation" },
  { value: "student_self_report", label: "Student self-report" },
  { value: "counselling_check_in", label: "Counselling check-in" },
  { value: "classroom_behaviour_review", label: "Classroom behaviour review" },
] as const;

export const RECIPIENT_TYPES = [
  { value: "psychologist_only", label: "Private – Psychologist Only" },
  { value: "admin", label: "Administrator Only" },
  { value: "staff", label: "Authorised Teaching Staff Only" },
  { value: "specific_staff", label: "Specific Teaching Staff Member(s)" },
  { value: "admin_and_staff", label: "Administrator and Authorised Teaching Staff" },
] as const;

export function countWords(value: string | null | undefined): number {
  if (!value) return 0;
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function stressDescriptor(level: number | null | undefined) {
  return STRESS_LEVEL_SCALE.find(item => item.value === level) ?? null;
}

export function monthlyRatingDescriptor(rating: number | null | undefined) {
  return MONTHLY_RATING_SCALE.find(item => item.value === rating) ?? null;
}

export const sectionKeyEnum = z.enum([
  "emotional_wellbeing",
  "learning_attitude",
  "attention_concentration",
  "social_behaviour",
  "personality_development",
  "academic_psychology",
  "support_intervention",
  "monthly_assessment",
]);

export const ratingAreaEnum = z.enum([
  "emotional_wellbeing",
  "learning_attitude",
  "attention_concentration",
  "social_behaviour",
  "personality_development",
  "academic_psychology",
  "support_intervention_progress",
]);

export const sectionShareAudienceEnum = z.enum([
  "psychologist_only",
  "admin",
  "staff",
  "specific_staff",
  "admin_and_staff",
]);

export type SectionShareAudience = z.infer<typeof sectionShareAudienceEnum>;

export const sectionPermissionSchema = z.object({
  audience: sectionShareAudienceEnum.default("psychologist_only"),
  include_observations: z.boolean().default(true),
  include_notes: z.boolean().default(false),
  staff_ids: z.array(z.uuid()).max(100).default([]),
}).refine(permission => permission.audience !== "specific_staff" || permission.staff_ids.length > 0, {
  message: "Choose at least one assigned staff member for each section shared with specific staff.",
});

export const sectionPermissionsSchema = z.partialRecord(sectionKeyEnum, sectionPermissionSchema);
export type SectionPermissions = z.infer<typeof sectionPermissionsSchema>;
export type SectionPermission = z.infer<typeof sectionPermissionSchema>;
export const privateSectionPermission: SectionPermission = {
  audience: "psychologist_only",
  include_observations: true,
  include_notes: false,
  staff_ids: [],
};

export function matchesGuidanceAudience(
  audience: unknown,
  role: "admin" | "staff",
  staffIds: readonly string[] = [],
  staffId?: string
) {
  if (audience === "admin_and_staff" || audience === role) return true;
  return role === "staff" && audience === "specific_staff" && !!staffId && staffIds.includes(staffId);
}

export const assessmentSectionInputSchema = z.object({
  section_key: sectionKeyEnum,
  selected_observations: z.array(z.string().max(300)).max(25).default([]),
  observation_details: z.record(z.string(), z.enum(["strength", "area_requiring_support", "mixed_observation", "not_assessed"])).default({}),
  manual_notes: z
    .string()
    .max(6000)
    .refine(val => countWords(val) <= 250, { message: "Manual notes cannot exceed 250 words per section." })
    .default(""),
  is_completed: z.boolean().default(false),
});

export const saveAssessmentSchema = z
  .object({
    id: z.uuid(),
    request_id: z.uuid(),
    student_id: z.uuid(),
    academic_year_id: z.uuid().nullable().optional(),
    assessment_date: z.iso.date(),
    assessment_month: z.string().regex(/^\d{4}-\d{2}$/),
    status: z.enum(["draft", "completed", "revised", "archived"]),
    overall_monthly_rating: z.number().int().min(1).max(5).nullable().optional(),
    parent_assessment_id: z.uuid().nullable().optional(),
    revision_number: z.number().int().min(1).optional(),
    sections: z.array(assessmentSectionInputSchema).length(8),
    monthly_ratings: z
      .array(
        z.object({
          assessment_area: ratingAreaEnum,
          rating: z.number().int().min(1).max(5).nullable(),
        })
      )
      .max(7)
      .default([]),
    followup: z
      .object({
        scheduled_date: z.iso.date(),
        scheduled_time: z.string().max(16).nullable().optional(),
        purpose: z.string().trim().min(1).max(500),
        status: z.enum(["pending", "completed", "rescheduled", "cancelled"]).default("pending"),
      })
      .nullable()
      .optional(),
  })
  .refine(
    payload => {
      const total = payload.sections.reduce((sum, s) => sum + countWords(s.manual_notes), 0);
      return total <= 2000;
    },
    { message: "Combined manual notes across all eight sections cannot exceed 2,000 words." }
  );

export const saveStressSchema = z.object({
  id: z.uuid().optional(),
  student_id: z.uuid(),
  stress_level: z.number().int().min(1).max(5).nullable(),
  assessment_date: z.iso.date(),
  observation_source: z.string().trim().min(1).max(120),
  confidential_notes: z.string().max(4000).nullable().optional(),
  next_review_date: z.iso.date().nullable().optional(),
  visibility: z
    .enum(["psychologist_only", "admin", "staff", "specific_staff", "admin_and_staff"])
    .default("psychologist_only"),
  recipient_staff_ids: z.array(z.uuid()).max(100).optional(),
  include_stress_trend: z.boolean().default(false),
  share_with_student: z.boolean().default(false),
});

export const approvedFieldsSchema = z.object({
  include_observations: z.boolean().default(true),
  include_manual_notes: z.boolean().default(false),
  section_keys: z.array(sectionKeyEnum).default([]),
  include_monthly_ratings: z.boolean().default(false),
  include_stress_level: z.boolean().default(false),
  include_stress_trend: z.boolean().default(false),
  include_guidance_summary: z.boolean().default(true),
  include_academic_support: z.boolean().default(true),
  include_emotional_support: z.boolean().default(true),
  include_classroom_adjustments: z.boolean().default(true),
  include_teacher_actions: z.boolean().default(true),
  include_followup_instructions: z.boolean().default(true),
  share_with_student: z.boolean().default(false),
});

export const saveGuidanceSchema = z.object({
  id: z.uuid(),
  student_id: z.uuid(),
  assessment_id: z.uuid().nullable().optional(),
  stress_assessment_id: z.uuid().nullable().optional(),
  report_title: z.string().trim().min(2).max(200),
  report_date: z.iso.date(),
  next_review_date: z.iso.date().nullable().optional(),
  status: z.enum(["draft", "published", "updated", "access_revoked", "archived"]),
  selected_sections: z.array(sectionKeyEnum).default([]),
  selected_observations: z.record(z.string(), z.array(z.string())).default({}),
  manual_notes: z.record(z.string(), z.string()).default({}),
  monthly_ratings: z.record(z.string(), z.number().int().min(1).max(5).nullable()).default({}),
  guidance_summary: z.string().max(6000).default(""),
  recommended_academic_support: z.string().max(4000).default(""),
  recommended_emotional_support: z.string().max(4000).default(""),
  recommended_classroom_adjustments: z.string().max(4000).default(""),
  teacher_action_points: z.string().max(4000).default(""),
  followup_instructions: z.string().max(4000).default(""),
  shared_stress_level: z.number().int().min(1).max(5).nullable().optional(),
  share_stress_level: z.boolean().default(false),
  share_stress_trend: z.boolean().default(false),
  share_with_student: z.boolean().default(false),
  student_approved_content: z
    .object({
      summary: z.string().max(4000).default(""),
      encouragement_note: z.string().max(2000).default(""),
      study_tips: z.string().max(2000).default(""),
      next_steps: z.string().max(2000).default(""),
      include_stress_level: z.boolean().default(false),
    })
    .nullable()
    .optional(),
  recipient_type: sectionShareAudienceEnum.default("psychologist_only"),
  recipient_staff_ids: z.array(z.uuid()).max(100).default([]),
  approved_fields: approvedFieldsSchema.default({
    include_observations: true,
    include_manual_notes: false,
    section_keys: [],
    include_monthly_ratings: false,
    include_stress_level: false,
    include_stress_trend: false,
    include_guidance_summary: true,
    include_academic_support: true,
    include_emotional_support: true,
    include_classroom_adjustments: true,
    include_teacher_actions: true,
    include_followup_instructions: true,
    share_with_student: false,
  }),
  section_permissions: sectionPermissionsSchema.default({}),
});

export const guidanceNarrativeFields = {
  guidance_summary: "include_guidance_summary",
  recommended_academic_support: "include_academic_support",
  recommended_emotional_support: "include_emotional_support",
  recommended_classroom_adjustments: "include_classroom_adjustments",
  teacher_action_points: "include_teacher_actions",
  followup_instructions: "include_followup_instructions",
} as const;

export function buildGuidanceRecord(p: z.infer<typeof saveGuidanceSchema>) {
  const approvedContent = {
    selected_sections: p.selected_sections,
    selected_observations: p.selected_observations,
    manual_notes: p.manual_notes,
    monthly_ratings: p.monthly_ratings,
    guidance_summary: p.guidance_summary,
    recommended_academic_support: p.recommended_academic_support,
    recommended_emotional_support: p.recommended_emotional_support,
    recommended_classroom_adjustments: p.recommended_classroom_adjustments,
    teacher_action_points: p.teacher_action_points,
    followup_instructions: p.followup_instructions,
    ...(p.status === "draft" && {
      draft_written_guidance_recipients: {
        audience: p.recipient_type,
        staff_ids: p.recipient_staff_ids,
      },
    }),
  };
  const shares = new Map<string, {
    recipient_type: SectionShareAudience | "student";
    recipient_staff_id: string | null;
    approved_fields: { section_keys: SectionKey[] } & Record<string, unknown>;
  }>();

  function getShare(audience: SectionShareAudience | "student", staffId: string | null) {
    const key = staffId ?? audience;
    let share = shares.get(key);
    if (!share) {
      share = {
        recipient_type: audience,
        recipient_staff_id: staffId,
        approved_fields: { section_keys: [], guidance_content: false },
      };
      shares.set(key, share);
    }
    return share;
  }

  if (p.status === "published" || p.status === "updated") {
    if (p.recipient_type !== "psychologist_only") {
      const fields = Object.fromEntries(Object.values(guidanceNarrativeFields).map(key => [key, p.approved_fields[key]]));
      for (const staffId of p.recipient_type === "specific_staff" ? p.recipient_staff_ids : [null]) {
        Object.assign(getShare(p.recipient_type, staffId).approved_fields, fields, {
          guidance_content: true,
          include_stress_level: p.share_stress_level && p.approved_fields.include_stress_level,
          include_stress_trend: p.share_stress_trend && p.approved_fields.include_stress_trend,
        });
      }
    }
    for (const { key } of PSYCHOLOGY_SECTIONS) {
      const permission = p.section_permissions[key];
      if (!permission || permission.audience === "psychologist_only") continue;
      for (const staffId of permission.audience === "specific_staff" ? permission.staff_ids : [null]) {
        getShare(permission.audience, staffId).approved_fields.section_keys.push(key);
      }
    }
    if (p.share_with_student) {
      Object.assign(getShare("student", null).approved_fields, {
        share_with_student: true,
        include_stress_level: Boolean(p.student_approved_content?.include_stress_level && p.share_stress_level),
      });
    }
  }

  return {
    report: {
      id: p.id,
      student_id: p.student_id,
      assessment_id: p.assessment_id ?? null,
      stress_assessment_id: p.stress_assessment_id ?? null,
      report_title: p.report_title,
      report_date: p.report_date,
      next_review_date: p.next_review_date ?? null,
      status: p.status,
      approved_report_content: approvedContent,
      section_permissions: p.section_permissions,
      student_approved_content: p.share_with_student ? p.student_approved_content ?? null : null,
      shared_stress_level: p.share_stress_level ? p.shared_stress_level ?? null : null,
      share_stress_level: p.share_stress_level,
      share_stress_trend: p.share_stress_trend,
      share_with_student: p.share_with_student,
    },
    shares: [...shares.values()],
  };
}

export function guidanceSectionBlocks(content: Record<string, unknown>) {
  const keys = Array.isArray(content.selected_sections) ? content.selected_sections : [];
  const observations = content.selected_observations as Record<string, string[]> | undefined;
  const notes = content.manual_notes as Record<string, string> | undefined;
  const ratings = content.monthly_ratings as Record<string, number | null> | undefined;
  return PSYCHOLOGY_SECTIONS.filter(({ key }) => keys.includes(key)).map(section => ({
    ...section,
    observations: observations?.[section.key] ?? [],
    notes: notes?.[section.key] ?? "",
    ratings: section.key === "monthly_assessment" && ratings
      ? [...MONTHLY_RATING_AREAS, { key: "overall_monthly_rating", label: "Overall monthly rating" }]
          .flatMap(area => ratings[area.key] == null ? [] : [`${area.label}: ${ratings[area.key]}/5`])
      : [],
  }));
}

export const saveFollowupSchema = z.object({
  id: z.uuid(),
  student_id: z.uuid(),
  assessment_id: z.uuid().nullable().optional(),
  guidance_report_id: z.uuid().nullable().optional(),
  parent_followup_id: z.uuid().nullable().optional(),
  scheduled_date: z.iso.date(),
  scheduled_time: z.string().max(16).nullable().optional(),
  purpose: z.string().trim().min(1).max(500),
  progress_notes: z.string().max(4000).nullable().optional(),
  confidential_notes: z.string().max(4000).nullable().optional(),
  status: z.enum(["pending", "completed", "rescheduled", "cancelled"]),
});
