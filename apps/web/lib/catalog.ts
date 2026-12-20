import { z } from "zod";

export type Role = "admin" | "staff";
export type ActorRole = Role | "psychologist";
export type Item = { id: string } & Record<string, unknown>;
export type Data = Record<string, Item[]>;
export type Field = {
  key: string; label: string; kind?: "email" | "phone" | "date" | "datetime" | "time" | "weekdays" | "number" | "textarea" | "checkbox" | "select";
  required?: boolean; options?: string[]; source?: string; labelKey?: string; min?: number; allowCustomRef?: boolean;
};
type Module = {
  title: string; detail: string; table: string; columns: string[]; fields?: Field[];
  staffWrite?: boolean; adminOnly?: boolean; order?: string;
};
const f = (key: string, label: string, extra: Partial<Field> = {}): Field => ({ key, label, ...extra });
const required = { required: true };
const ref = (key: string, label: string, source: string, labelKey = "name", need = true) =>
  f(key, label, { kind: "select", source, labelKey, required: need });
const choice = (key: string, label: string, options: string[]) => f(key, label, { kind: "select", options, required: true });
const identity = [f("name","Full name",required),f("email","Email",{kind:"email"}),f("phone","Phone",{kind:"phone"})];
const assignment = ref("staff_assignment_id","Teaching assignment","staff_assignments");
export const teacherSubjectOptions = [
  "Tamil",
  "English",
  "Mathematics",
  "Science",
  "Social Science",
  "Physics",
  "Chemistry",
  "Biology",
  "Computer Science",
] as const;
export const defaultSubjects = [
  "Physics",
  "Chemistry",
  "Mathematics",
  "Biology",
  "Computer Science",
  "Information Practices (IP)",
  "English",
  "Tamil",
  "Hindi",
  "French",
  "Sanskrit",
  "Science",
  "Social Science",
  "Accountancy",
  "Business Studies",
  "Economics",
  "History",
  "Geography",
  "Political Science",
  "Environmental Science",
  "General Knowledge",
  "Physical Education"
] as const;
export const streamOptions = [
  "Common (All Subjects)",
  "Physics, Chemistry, Mathematics, Biology (PCMB)",
  "Physics, Chemistry, Mathematics, Computer Science (PCMC)",
  "Physics, Chemistry, Biology (PCB)",
  "Physics, Chemistry, Mathematics (PCM)",
  "Commerce with Mathematics",
  "Commerce with Computer Science",
  "Arts & Humanities"
] as const;
const legacyStreamSubjects: Record<string, readonly string[]> = {
  "physics, chemistry, mathematics, biology (pcmb)": ["Physics", "Chemistry", "Mathematics", "Biology"],
  "physics, chemistry, mathematics, computer science (pcmc)": ["Physics", "Chemistry", "Mathematics", "Computer Science"],
  "physics, chemistry, biology (pcb)": ["Physics", "Chemistry", "Biology"],
  "physics, chemistry, mathematics (pcm)": ["Physics", "Chemistry", "Mathematics"],
  "commerce with mathematics": ["Accountancy", "Business Studies", "Economics", "Mathematics"],
  "commerce with computer science": ["Accountancy", "Business Studies", "Economics", "Computer Science"],
  "arts & humanities": ["History", "Political Science", "Geography", "Economics"],
};
export function parseStudentSubjects(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "common (all subjects)") return [];
  const mapped = legacyStreamSubjects[trimmed.toLowerCase()];
  if (mapped) return [...mapped];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of trimmed.split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}
export const modules: Record<string, Module> = {
  students: { title:"Students", detail:"Manage enrollments and review each student's academic history.", table:"students", columns:["name","admission_number","class_id","batch_id","school_name","stream","academic_status","active"], adminOnly:true,
    fields:[f("name","Full name",required),f("admission_number","Admission number",required),ref("class_id","Class","classes"),ref("batch_id","Batch (optional)","batches","name",false),f("school_name","School name"),f("stream","Subjects",{kind:"textarea"}),f("gender","Gender"),f("admission_date","Admission date",{kind:"date"}),f("address","Address",{kind:"textarea"}),choice("academic_status","Academic status",["enrolled","graduated","withdrawn"]),f("active","Active",{kind:"checkbox"})] },
  staff: { title:"Staff", detail:"Manage teaching staff, account invitations, and contact preferences.", table:"staff", columns:["name","email","phone","handled_subjects","employment_status","active"], adminOnly:true,
    fields:[f("name","Full name",required),f("email","Email",{kind:"email",required:true}),f("phone","Phone",{kind:"phone"}),f("handled_subjects","Subjects handled",{kind:"textarea"}),f("whatsapp","WhatsApp number",{kind:"phone"}),f("qualifications","Qualifications"),f("experience_years","Years of teaching experience",{kind:"number",min:0}),f("joining_date","Joining date",{kind:"date"}),choice("employment_status","Employment status",["employed","on_leave","departed"]),f("email_consent","Email consent",{kind:"checkbox"}),f("whatsapp_consent","WhatsApp consent",{kind:"checkbox"}),f("active","Active",{kind:"checkbox"})] },
  classes: { title:"Classes", detail:"Organize year groups across the institution.", table:"classes", columns:["name","description"], fields:[f("name","Class name",required),f("description","Description",{kind:"textarea"})], adminOnly:true },
  batches: { title:"Batches", detail:"Manage teaching groups within each class and academic year.", table:"batches",columns:["name","class_id","academic_year_id"],fields:[f("name","Batch name",required),ref("class_id","Class","classes"),ref("academic_year_id","Academic year","academic_years")],adminOnly:true },
  subjects: { title:"Subjects", detail:"Maintain the subject catalogue used by your academic teams.", table:"subjects",columns:["name","description"],fields:[f("name","Subject name",required),f("description","Description",{kind:"textarea"})],adminOnly:true },
  "teaching-assignments": { title:"Teaching Assignments", detail:"Assign staff to classes, optional batches and subjects and grant access to their academic records.",table:"staff_assignments",columns:["staff_id","batch_id","subject_id","active"],fields:[ref("staff_id","Staff member","staff"),ref("class_id","Class","classes","name",false),ref("batch_id","Batch (optional)","batches","name",false),ref("subject_id","Subject","subjects"),f("active","Active",{kind:"checkbox"})],adminOnly:true },
  "my-classes": { title:"My Classes", detail:"See the classes, batches, and subjects assigned to you.",table:"staff_assignments",columns:["class_id","batch_id","subject_id","active"] },
  "class-subjects":{title:"Class Subjects",detail:"Associate subjects with class year groups.",table:"class_subjects",columns:["class_id","subject_id"],fields:[ref("class_id","Class","classes"),ref("subject_id","Subject","subjects")],adminOnly:true},
  "syllabus-targets":{title:"Syllabus Targets",detail:"Define planned teaching completion for each assignment and date.",table:"syllabus_targets",columns:["staff_assignment_id","target_on","target_completion"],fields:[assignment,f("target_on","Target date",{kind:"date",required:true}),f("target_completion","Planned completion (%)",{kind:"number",required:true})],adminOnly:true},
  "staff-permissions":{title:"Staff Permissions",detail:"Control the academic capabilities available to staff accounts at this institution.",table:"role_permissions",columns:["role","permission","enabled"],fields:[choice("role","Role",["staff"]),choice("permission","Capability",["record_sessions","syllabus","assignments","assessments","academic_assistant"]),f("enabled","Enabled",{kind:"checkbox"})],adminOnly:true},
  "report-templates":{title:"Report Templates",detail:"Save institutional report templates with titles and signature labels.",table:"report_templates",columns:["name","report_type","signature_label"],fields:[f("name","Template name",required),choice("report_type","Report type",["student","staff","class","batch","subject","attendance","assessment","assignment","syllabus","analysis","communication"]),f("signature_label","Signature label")],adminOnly:true},
  "academic-years": { title:"Academic Years",detail:"Define enrollment and reporting periods.",table:"academic_years",columns:["name","starts_on","ends_on"],fields:[f("name","Academic year",required),f("starts_on","Start date",{kind:"date",required:true}),f("ends_on","End date",{kind:"date",required:true})],adminOnly:true },
  "academic-terms": { title:"Academic Terms",detail:"Set teaching and assessment periods.",table:"academic_terms",columns:["name","academic_year_id","starts_on","ends_on"],fields:[f("name","Term",required),ref("academic_year_id","Academic year","academic_years"),f("starts_on","Start date",{kind:"date",required:true}),f("ends_on","End date",{kind:"date",required:true})],adminOnly:true },
  syllabus: { title:"Syllabus", detail:"Review the curriculum by chapter, topic, and subtopic and track teaching progress.",table:"topic_progress",columns:["topic_id","staff_assignment_id","target_on","completion","status"],fields:[assignment,ref("topic_id","Topic","topics"),ref("subtopic_id","Subtopic","subtopics","name",false),f("target_on","Target completion",{kind:"date"}),f("completion","Completion (%)",{kind:"number",min:0,required:true}),choice("status","Status",["not_started","in_progress","completed","revision_required","delayed"])],staffWrite:true },
  curricula: { title:"Curricula",detail:"Define the syllabus for each academic year, class, and subject.",table:"syllabi",columns:["name","academic_year_id","class_id","subject_id"],fields:[f("name","Curriculum name",required),ref("academic_year_id","Academic year","academic_years"),ref("class_id","Class","classes"),ref("subject_id","Subject","subjects")],adminOnly:true },
  chapters: { title:"Chapters",detail:"Group related topics in the syllabus.",table:"chapters",columns:["name","syllabus_id","position"],fields:[f("name","Chapter name",required),ref("syllabus_id","Curriculum","syllabi"),f("position","Order",{kind:"number",min:1})],adminOnly:true },
  topics: { title:"Topics",detail:"Set teaching weights and estimated time for each topic.",table:"topics",columns:["name","chapter_id","estimated_minutes","weight"],fields:[f("name","Topic name",required),ref("chapter_id","Chapter","chapters"),f("description","Description",{kind:"textarea"}),f("estimated_minutes","Estimated minutes",{kind:"number",min:1,required:true}),f("weight","Weight",{kind:"number",min:1,required:true})],adminOnly:true },
  subtopics: { title:"Subtopics",detail:"Break topics into individually trackable skills.",table:"subtopics",columns:["name","topic_id","estimated_minutes"],fields:[f("name","Subtopic name",required),ref("topic_id","Topic","topics"),f("description","Description",{kind:"textarea"}),f("estimated_minutes","Estimated minutes",{kind:"number",min:1,required:true})],adminOnly:true },
  timetable: { title:"Timetable",detail:"Choose a class to see its morning and evening slots.",table:"timetable_entries",columns:["title","class_id","staff_assignment_id","starts_at","ends_at","status"],fields:[f("title","Session title",required),f("class_id","Class",{kind:"select",source:"classes",labelKey:"name",required:true,allowCustomRef:true}),ref("staff_assignment_id","Teaching assignment","staff_assignments","name",false),f("starts_at","Starts",{kind:"datetime",required:true}),f("ends_at","Ends",{kind:"datetime",required:true}),choice("status","Status",["scheduled","rescheduled","cancelled"])] },
  calendar: { title:"Academic Calendar",detail:"Review scheduled classes, assessments, deadlines, holidays, and meetings.",table:"calendar_events",columns:["title","event_type","starts_at","ends_at","batch_id"],fields:[f("title","Event title",required),choice("event_type","Event type",["meeting","holiday","assessment","deadline","other"]),f("starts_at","Starts",{kind:"datetime",required:true}),f("ends_at","Ends",{kind:"datetime",required:true}),ref("batch_id","Batch (optional)","batches","name",false)] },
  "exam-schedule": { title:"Exam Schedule",detail:"Choose a school and class, then enter dates for the subjects being examined. Exams appear in Upcoming events one week before the exam date.",table:"school_exam_schedule",columns:["exam_on","exam_time","school_name","class_id","subject_name"],fields:[f("school_name","School name",required),ref("class_id","Class","classes"),f("subject_name","Subject",required),f("exam_on","Exam date",{kind:"date",required:true}),f("exam_time","Start time",{kind:"time"})],adminOnly:true },
  "class-sessions": { title:"Class Sessions",detail:"Record teaching activity, covered topics, and attendance in a single submission.", table:"class_sessions",columns:["date","staff_assignment_id","duration_minutes","status","notes"],staffWrite:true,order:"date" },
  attendance: { title:"Attendance",detail:"Review attendance by teaching session and student.",table:"attendance_records",columns:["student_id","session_id","status","attentive","assignment_submitted","remarks"] },
  "student-observations": {
    title: "Student Observations",
    detail: "Record and review student notes and behavioral observations that reflect in Student Performance.",
    table: "student_observations",
    columns: ["student_id", "observed_on", "subject_id", "attentiveness", "participation", "understanding", "remarks"],
    fields: [
      ref("student_id", "Student", "students"),
      ref("subject_id", "Subject", "subjects", "name", false),
      f("observed_on", "Date", { kind: "date", required: true }),
      f("attentiveness", "Attentiveness", { kind: "select", options: ["highly_attentive", "attentive", "moderately_attentive", "requires_attention", "not_observed"] }),
      f("participation", "Participation", { kind: "select", options: ["active", "moderate", "limited", "not_observed"] }),
      f("understanding", "Understanding", { kind: "select", options: ["demonstrated_understanding", "requires_practice", "requires_revision", "not_assessed"] }),
      f("completed_classwork", "Completed classwork", { kind: "checkbox" }),
      f("needs_support", "Needs support", { kind: "checkbox" }),
      f("follow_up", "Follow-up required", { kind: "checkbox" }),
      f("remarks", "Observation note", { kind: "textarea", required: true }),
    ],
    staffWrite: true,
    order: "observed_on",
  },
  assignments: { title:"Assignments",detail:"Set academic work, track submissions, and review results.",table:"assignments",columns:["title","staff_assignment_id","assigned_on","due_on","max_marks"],fields:[f("title","Assignment title",required),assignment,f("assigned_on","Assigned date",{kind:"date",required:true}),f("due_on","Due date",{kind:"date",required:true}),f("max_marks","Maximum marks",{kind:"number",min:1}),f("description","Description",{kind:"textarea"}),f("instructions","Instructions",{kind:"textarea"})],staffWrite:true },
  assessments: { title:"Assessments",detail:"Plan tests and examinations, and review academic outcomes.",table:"assessments",columns:["title","staff_assignment_id","assessment_type","assessment_on","max_marks"],fields:[f("title","Assessment title",required),assignment,choice("assessment_type","Type",["weekly_test","unit_test","quiz","assignment_assessment","monthly_test","revision_test","model_examination","term_examination"]),f("assessment_on","Assessment date",{kind:"date",required:true}),f("max_marks","Maximum marks",{kind:"number",min:1,required:true}),f("pass_marks","Passing marks",{kind:"number",min:0,required:true}),f("instructions","Instructions",{kind:"textarea"})],staffWrite:true },
  marks: { title:"Upload Marks",detail:"Select an assessment to enter or import scores for eligible students.",table:"assessments",columns:["title","staff_assignment_id","assessment_on","max_marks"] },
  "student-performance": { title:"Student Performance",detail:"Review attendance and results for your authorized students.",table:"students",columns:["name","admission_number","batch_id","academic_status"] },
  notifications: { title:"Notifications",detail:"Review published institutional updates.",table:"notifications",columns:["title","body","published_at"],fields:[f("title","Title",required),f("body","Message",{kind:"textarea",required:true})],order:"published_at" },
  "ai/interventions": { title:"Academic Interventions",detail:"Record support plans, assigned staff, target dates, and follow-up outcomes.",table:"academic_interventions",columns:["student_id","issue","staff_id","target_on","status"],fields:[ref("student_id","Student","students"),f("issue","Academic issue",required),f("evidence","Supporting evidence",{kind:"textarea"}),f("action","Recommended action",{kind:"textarea",required:true}),ref("staff_id","Assigned staff","staff"),f("target_on","Target date",{kind:"date",required:true}),f("followup_on","Follow-up date",{kind:"date"}),choice("status","Status",["proposed","approved","in_progress","completed","follow_up_required"]),f("outcome","Outcome",{kind:"textarea"}),f("notes","Follow-up notes",{kind:"textarea"})],adminOnly:true },
  settings: { title:"Settings",detail:"Configure institutional, reporting, and academic support rules.",table:"institution_settings",columns:["institution_name","timezone","attendance_threshold","assessment_threshold","ai_enabled"],fields:[f("institution_name","Institution name",required),f("contact_email","Contact email",{kind:"email"}),f("timezone","IANA time zone",required),f("working_days","Working days",{kind:"weekdays",required:true}),f("opens_at","Working hours start",{kind:"time"}),f("closes_at","Working hours end",{kind:"time"}),f("class_minutes","Default class duration",{kind:"number",min:1,required:true}),f("attendance_threshold","Attendance support threshold (%)",{kind:"number",min:0,required:true}),f("assessment_threshold","Assessment support threshold (%)",{kind:"number",min:0,required:true}),f("decline_threshold","Assessment decline threshold (pp)",{kind:"number",min:0,required:true}),f("pending_threshold","Pending assignment support threshold",{kind:"number",min:1,required:true}),f("consecutive_absences","Consecutive absences threshold",{kind:"number",min:1,required:true}),f("ai_daily_limit","AI requests per user per day",{kind:"number",min:1,required:true}),f("retention_days","Retention period (days)",{kind:"number",min:30,required:true}),choice("syllabus_weighting","Syllabus weighting",["weight","minutes"]),f("late_present","Count late as attended",{kind:"checkbox"}),f("exclude_excused","Exclude excused sessions",{kind:"checkbox"}),f("ai_enabled","Enable AI agents",{kind:"checkbox"})],adminOnly:true },
  "audit-logs":{title:"Audit Logs",detail:"Review who changed institutional academic records and when.",table:"audit_logs",columns:["created_at","actor_id","table_name","action","record_id"],order:"created_at",adminOnly:true },
  profile:{title:"My Profile",detail:"Review your staff and contact information.",table:"staff",columns:["name","email","phone","handled_subjects","employment_status"]},
};
export const tableNames = new Set([
  ...Object.values(modules).map(m=>m.table),"institutions","academic_years","staff_assignments","student_enrollments",
  "session_topics","session_subtopics","assignment_submissions","assignment_topics","assessment_topics","assessment_scores",
  "generated_reports","ai_analysis_results","communication_campaigns","communication_recipients",
]);
export const fieldsFor = (fields: Field[]) => z.object(Object.fromEntries(fields.map(field=>{
  let rule: z.ZodType = z.string().trim().max(field.kind==="textarea" ? 8000 : 250);
  if(field.kind==="number") rule = z.number().finite().min(field.min ?? 0).max(1_000_000);
  if(field.kind==="checkbox") rule = z.boolean();
  if(field.kind==="email") rule = z.email().max(254);
  if(field.kind==="date") rule = z.iso.date();
  if(field.kind==="time") rule = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$/);
  if(field.kind==="weekdays") rule = z.array(z.number().int().min(1).max(7)).min(1).max(7);
  if(field.kind==="datetime") rule = z.iso.datetime({offset:true});
  if(field.options) rule = z.enum(field.options);
  if(field.source) rule = field.allowCustomRef ? z.union([z.uuid(), z.string().regex(/^class:Class (?:[6-9]|1[0-2])$/)]) : z.uuid();
  if(!field.required && field.kind!=="checkbox") rule = rule.nullish();
  else if(!field.kind || field.kind==="textarea") rule = z.string().trim().min(1).max(field.kind==="textarea"?8000:250);
  return [field.key,rule];
})));
export const list = (data: Data, key: string) => data[key] ?? [];
export const label = (value: unknown): string => typeof value === "boolean" ? (value ? "Yes" : "No") : typeof value === "string" ? value.replaceAll("_"," ") : value == null ? "—" : String(value);
export function rowName(data: Data, table: string, id: unknown): string {
  const row = list(data,table).find(item=>item.id===id);
  if (!row) return "—";
  if (table==="staff_assignments") return [rowName(data,"batches",row.batch_id),rowName(data,"subjects",row.subject_id),rowName(data,"staff",row.staff_id)].filter(v=>v!=="—").join(" · ");
  if (table==="batches") return [rowName(data,"classes",row.class_id),row.name].filter(v=>v!=="—").join(" · ");
  if (table==="class_sessions") return [row.date,rowName(data,"staff_assignments",row.staff_assignment_id)].join(" · ");
  return String(row.name ?? row.title ?? row.id);
}
export const referenceColumns: Record<string,string> = { batch_id:"batches", class_id:"classes", staff_id:"staff", staff_assignment_id:"staff_assignments", student_id:"students", subject_id:"subjects", topic_id:"topics", subtopic_id:"subtopics", academic_year_id:"academic_years", syllabus_id:"syllabi", chapter_id:"chapters", session_id:"class_sessions" };
export const heading = (key: string) => ({ name:"Name", batch_id:"Batch", class_id:"Class", stream:"Subjects", staff_id:"Staff member", handled_subjects:"Subjects handled", staff_assignment_id:"Teaching assignment", student_id:"Student", subject_id:"Subject", topic_id:"Topic", academic_year_id:"Academic year", syllabus_id:"Curriculum", chapter_id:"Chapter", session_id:"Session", starts_at:"Starts", ends_at:"Ends", duration_minutes:"Minutes", max_marks:"Max. marks", completion:"Completion", attentive:"Attentive", assignment_submitted:"Assignment Submitted" }[key] ?? key.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase()));

