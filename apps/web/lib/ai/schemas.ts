import { z } from "zod";

const uuidOrNull = z.uuid().nullable().optional();
const dateOrNull = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();

export const FiltersSchema = z
  .object({
    class_id: uuidOrNull,
    batch_id: uuidOrNull,
    subject_id: uuidOrNull,
    staff_id: uuidOrNull,
    student_id: uuidOrNull,
    from_date: dateOrNull,
    to_date: dateOrNull,
  })
  .strict()
  .refine(v => !(v.from_date && v.to_date && v.from_date > v.to_date), {
    message: "Invalid reporting period.",
  });

export type FiltersInput = z.infer<typeof FiltersSchema>;

export const AnalyzeSchema = z
  .object({
    request_id: z.uuid(),
    class_id: uuidOrNull,
    batch_id: uuidOrNull,
    subject_id: uuidOrNull,
    staff_id: uuidOrNull,
    student_id: uuidOrNull,
    from_date: dateOrNull,
    to_date: dateOrNull,
  })
  .strict()
  .refine(v => !(v.from_date && v.to_date && v.from_date > v.to_date), {
    message: "Invalid reporting period.",
  });

export type AnalyzeInput = z.infer<typeof AnalyzeSchema>;

export const AssistantQuerySchema = z
  .object({
    request_id: z.uuid(),
    conversation_id: uuidOrNull,
    question: z.string().min(1).max(4000).refine(v => /\S/.test(v), {
      message: "Enter a question.",
    }),
  })
  .strict();

export type AssistantQueryInput = z.infer<typeof AssistantQuerySchema>;

export const TOOL_NAMES = [
  "student_profiles",
  "attendance",
  "topic_attendance",
  "assessments",
  "assignments",
  "observations",
  "staff_schedule",
  "teaching_hours",
  "syllabus",
  "pending_records",
  "calendar",
  "class_performance",
  "batch_performance",
  "subject_performance",
] as const;

const llmDateOrNull = z.preprocess(
  v => (typeof v === "string" && !v.trim() ? null : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null)
);
const llmTextOrNull = (maxLen: number) =>
  z.preprocess(
    v => (typeof v === "string" && !v.trim() ? null : v),
    z.string().max(maxLen).nullable().optional().default(null)
  );
const llmThresholdOrNull = z.preprocess(
  v => {
    if (v === "" || v === undefined || v === null) return null;
    if (typeof v === "string" && !Number.isNaN(Number(v))) return Number(v);
    return v;
  },
  z.number().min(0).max(100).nullable().optional().default(null)
);

export const QueryToolSchema = z.object({
  tool: z.enum(TOOL_NAMES),
  student_name: llmTextOrNull(100),
  class_name: llmTextOrNull(100),
  batch_name: llmTextOrNull(100),
  subject_name: llmTextOrNull(100),
  from_date: llmDateOrNull,
  to_date: llmDateOrNull,
  threshold: llmThresholdOrNull,
});

export type QueryToolInput = z.infer<typeof QueryToolSchema>;

export const HANDOFF_TYPES = [
  "none",
  "performance",
  "communication",
  "student_report",
  "staff_report",
  "class_report",
] as const;

export const AssistantPlanSchema = z.object({
  tools: z.array(QueryToolSchema).max(5).default([]),
  handoff: z.enum(HANDOFF_TYPES).nullable().optional().transform(v => v ?? "none"),
});

export type AssistantPlan = z.infer<typeof AssistantPlanSchema>;

export const ASSISTANT_PLAN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["tools", "handoff"],
  properties: {
    tools: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["tool", "student_name", "class_name", "batch_name", "subject_name", "from_date", "to_date", "threshold"],
        properties: {
          tool: { type: "string", enum: [...TOOL_NAMES] },
          student_name: { type: ["string", "null"] },
          class_name: { type: ["string", "null"] },
          batch_name: { type: ["string", "null"] },
          subject_name: { type: ["string", "null"] },
          from_date: { type: ["string", "null"] },
          to_date: { type: ["string", "null"] },
          threshold: { type: ["number", "null"] },
        },
      },
    },
    handoff: { type: "string", enum: [...HANDOFF_TYPES] },
  },
};

export const AssistantAnswerSchema = z.object({
  body: z.string().max(7000),
  source_tools: z.array(z.string()).max(5).default([]),
  follow_up: z.array(z.string()).max(3).default([]),
});

export type AssistantAnswer = z.infer<typeof AssistantAnswerSchema>;

export const ASSISTANT_ANSWER_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["body", "source_tools", "follow_up"],
  properties: {
    body: { type: "string" },
    source_tools: { type: "array", items: { type: "string" } },
    follow_up: { type: "array", items: { type: "string" } },
  },
};

export const FindingSchema = z.object({
  student_id: z.uuid(),
  summary: z.string().max(1250),
  recommendations: z.array(z.string()).max(6),
  evidence_keys: z.array(z.string()).min(1).max(12),
});

export const AnalysisAnswerSchema = z.object({
  findings: z.array(FindingSchema).max(30),
});

export type AnalysisAnswer = z.infer<typeof AnalysisAnswerSchema>;

export const ANALYSIS_ANSWER_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["findings"],
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["student_id", "summary", "recommendations", "evidence_keys"],
        properties: {
          student_id: { type: "string" },
          summary: { type: "string" },
          recommendations: { type: "array", items: { type: "string" } },
          evidence_keys: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

export const InterventionSchema = z
  .object({
    student_id: z.uuid(),
    staff_id: z.uuid(),
    issue: z.string().min(1).max(250),
    evidence: z.string().max(8000).nullable().optional(),
    action: z.string().min(1).max(8000),
    target_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    followup_on: dateOrNull,
    status: z.enum(["proposed", "approved", "in_progress", "completed", "follow_up_required"]),
    outcome: z.string().max(8000).nullable().optional(),
    notes: z.string().max(8000).nullable().optional(),
  })
  .strict();

export type InterventionInput = z.infer<typeof InterventionSchema>;
