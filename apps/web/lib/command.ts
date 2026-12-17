import { z } from "zod";
import { fieldsFor, modules } from "./catalog";
import { MIDDLE_PRACTICE_ACTIVITIES } from "./practice-mode";

const id=z.uuid();
const date=z.iso.date();
const dateTime=z.iso.datetime({offset:true});
const note=z.string().max(8000).nullish();
const statusAttendance=["present","absent","late","excused"] as const;
export const attendanceStatuses=statusAttendance;
export const attentiveness=["highly_attentive","attentive","moderately_attentive","requires_attention","not_observed"] as const;
export const participation=["active","moderate","limited","not_observed"] as const;
export const understanding=["demonstrated_understanding","requires_practice","requires_revision","not_assessed"] as const;
export const workStatuses=["submitted","not_submitted","late","excused","under_review","evaluated"] as const;
export const scoreStatuses=["evaluated","absent","not_evaluated"] as const;
export const staffMessage = z.object({
  requestId: id,
  audience: z.enum(["all_staff", "selected_staff"]),
  staffIds: z.array(id).max(500),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
}).refine(message => (message.audience === "selected_staff") === (message.staffIds.length > 0), {
  message: "Choose all staff or select the staff members to receive this message.",
});

const schema=z.discriminatedUnion("operation",[
  z.object({ operation: z.literal("send-staff-message"), message: staffMessage }),
  z.object({
    operation: z.literal("save-exam-timetable"),
    school: z.string().trim().min(1).max(250),
    classId: id,
    exams: z.array(z.object({
      id,
      subject: z.string().trim().min(1).max(250),
      date,
      time: z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/).nullable(),
    })).min(1).max(5),
  }),
  z.object({
    operation: z.literal("weekly-slot"),
    classId: z.union([id, z.string().regex(/^class:Class (?:[6-9]|1[0-2])$/)]),
    batchId: id.nullable(),
    subjectId: id,
    day: date,
    slot: z.enum(["early_morning","morning","evening_1","evening_2","senior_evening"]),
  }),
  z.object({
    operation: z.literal("syllabus-tracker-plan"),
    batchId: id,
    subjectId: id,
    period: z.enum(["week", "month"]),
    periodStart: date,
    items: z.array(z.object({ kind: z.enum(["topic", "subtopic"]), id })),
  }),
  z.object({
    operation: z.literal("school-marks"),
    exam: z.object({
      batch_id: id,
      title: z.string().trim().min(1).max(160),
      exam_on: date,
      max_marks: z.number().positive().max(1000),
    }),
    rows: z.array(z.object({
      student_id: id,
      subject: z.string().trim().min(1).max(8000),
      marks: z.number().min(0).max(1000).nullable(),
    })).min(1).max(5000),
  }),
  z.object({operation:z.literal("save"),module:z.string().max(60),id,values:z.record(z.string(),z.unknown()),create:z.boolean(),weeks:z.number().int().min(1).max(52).optional()}),
  z.object({operation:z.literal("import"),module:z.enum(["students","staff","chapters","topics","subtopics"]),rows:z.array(z.record(z.string(),z.unknown())).min(1).max(300)}),
  z.object({
    operation:z.literal("session"),
    session:z.object({
      request_id:id,
      staff_assignment_id:id.nullish(),
      batch_id:id.nullish(),
      staff_id:id.nullish(),
      subject_id:z.string().max(200).nullish(),
      timetable_id:id.nullish(),
      date,
      duration_minutes:z.number().int().min(1).max(1440).optional(),
      status:z.enum(["draft","completed"]),
      notes:note,
      revision:z.boolean().optional(),
      actual_start:dateTime.nullish(),
      actual_end:dateTime.nullish(),
      practice_entries:z.array(z.object({
        chapter_id:id,
        activities:z.array(z.enum(MIDDLE_PRACTICE_ACTIVITIES)).min(1).max(MIDDLE_PRACTICE_ACTIVITIES.length),
      })).max(500).optional(),
    }),
    topics:z.array(id).max(500).optional(),
    subtopics:z.array(id).max(500).optional(),
    in_progress_subtopics:z.array(id).max(500).optional(),
    roster:z.array(z.object({
      student_id:id,
      status:z.enum(statusAttendance).nullish(),
      remarks:note,
      attentive:z.boolean().optional(),
      assignment_submitted:z.boolean().optional(),
      attentiveness:z.enum(attentiveness).nullish(),
      participation:z.enum(participation).nullish(),
      understanding:z.enum(understanding).nullish(),
      observation:note,
      completed_classwork:z.boolean().optional(),
      needs_support:z.boolean().optional(),
      follow_up:z.boolean().optional()
    })).max(2000)
  }),
  z.object({operation:z.literal("work-topics"),kind:z.enum(["assignments","assessments"]),parent:id,topics:z.array(id).max(250),questions:z.array(z.object({question_number:z.number().int().positive().max(1000),topic_id:id.nullable(),max_marks:z.number().finite().positive().max(1000000)})).max(60)}),
  z.object({operation:z.literal("roster"),kind:z.enum(["marks","assignments"]),parent:id,draft:z.boolean(),rows:z.array(z.object({student_id:id,status:z.string(),marks:z.number().finite().min(0).max(1_000_000).nullable(),feedback:note,question_marks:z.record(id,z.number().finite().min(0).max(1000000).nullable()).optional()})).min(1).max(2000)}),
  z.object({operation:z.literal("invite"),id,connectExisting:z.boolean().optional()}),
  z.object({operation:z.literal("delete"),module:z.string().max(60),id}),
  z.object({operation:z.literal("delete-batch"),module:z.enum(["teaching-assignments"]),ids:z.array(id).min(1).max(200)}),
  z.object({
    operation: z.literal("promote"),
    academic_year_id: id.nullish(),
    new_academic_year_name: z.string().max(100).optional(),
    promotions: z.array(z.object({
      student_id: id,
      action: z.enum(["promote", "graduate", "retain"]),
      target_class_id: id.nullish(),
      target_batch_id: id.nullish(),
      target_batch_name: z.string().max(100).optional()
    })).min(1).max(5000)
  }),
  z.object({
    operation: z.literal("purge-academic-year"),
    academicYearId: id,
    confirmYearName: z.string().trim().min(1).max(120),
  }),
  z.object({
    operation: z.literal("assign-batch-students"),
    batchId: id,
    studentIds: z.array(id).min(1).max(2000),
  }),
  z.object({
    operation: z.literal("import-syllabus"),
    syllabusId: id,
    rows: z.array(z.object({
      chapterName: z.string().trim().min(1).max(250),
      chapterPosition: z.number().int().min(1).max(1000),
      topicName: z.string().trim().max(250).nullable().optional(),
      topicDescription: z.string().trim().max(8000).nullable().optional(),
      estimatedMinutes: z.number().int().min(1).max(10000).optional(),
      weight: z.number().finite().min(1).max(1000).optional(),
      subtopicName: z.string().trim().max(250).nullable().optional(),
      subtopicMinutes: z.number().int().min(1).max(10000).optional(),
      subtopicDescription: z.string().trim().max(8000).nullable().optional(),
    })).min(1).max(300),
  }),
]);
export type Command = z.infer<typeof schema>;
export const parseCommand = (input:unknown) => schema.safeParse(input);
export function validateValues(module:string, values:Record<string,unknown>){
  const fields=modules[module]?.fields;
  if(!fields)throw new Error("This record cannot be edited here.");
  const parsed=fieldsFor(fields).safeParse(values);
  if(!parsed.success)throw new Error(parsed.error.issues.map(issue=>String(issue.path[0]).replaceAll("_"," ")+": "+issue.message).slice(0,3).join(". "));
  return parsed.data;
}

