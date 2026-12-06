import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const compatSql = fs.readFileSync(path.join(rootDir, "neon", "01_compat.sql"), "utf8").trimEnd();
const migrationsDir = path.join(rootDir, "neon", "migrations");
const files = fs.readdirSync(migrationsDir).filter(name => name.endsWith(".sql")).sort();

const buildBundle = (title, fileNames, { includeCompat = false, includeRegistry = false } = {}) => {
  const parts = [`-- ${title}`, ""];
  if (includeCompat) {
    parts.push(compatSql, "");
  }
  for (const file of fileNames) {
    parts.push("-- =============================================================================");
    parts.push(`-- Migration: ${file}`);
    parts.push("-- =============================================================================");
    parts.push(fs.readFileSync(path.join(migrationsDir, file), "utf8").trimEnd());
    parts.push("");
  }
  if (includeRegistry) {
    parts.push("-- Record all bundled migrations so `npm run db:migrate` skips already-applied files");
    for (const file of files) {
      parts.push(`insert into public.schema_migrations(version) values('${file}') on conflict do nothing;`);
    }
  }
  return parts.join("\n") + "\n";
};

fs.writeFileSync(
  path.join(rootDir, "neon", "full_schema.sql"),
  buildBundle(
    "Combined Neon PostgreSQL Schema for Study Case Manager (run via `npm run db:migrate` or parts 1-5 in Neon SQL Editor).",
    files,
    { includeCompat: true, includeRegistry: true }
  ),
  "utf8"
);

const batches = [
  { name: "part1.sql", files: ["202611270001_schema.sql"], includeCompat: true },
  {
    name: "part2.sql",
    files: [
      "202611270002_access.sql",
      "202611270003_academic_workflows.sql",
      "202611270004_accounts.sql",
      "202611270005_delivery.sql",
      "202611270006_permissions_and_profiles.sql",
    ],
  },
  {
    name: "part3.sql",
    files: [
      "202611270007_files.sql",
      "202611270008_file_scope.sql",
      "202611270009_api_limits.sql",
      "202611270010_work_topics.sql",
      "202611270011_agent_privacy.sql",
      "202611280001_student_stream.sql",
      "202611280002_staff_handled_subjects.sql",
      "202611290001_flexible_attendance.sql",
      "202611290002_attendance_attentive_assignment.sql",
      "202611290003_flexible_teachable_topic.sql",
      "202611290004_fix_assignment_integrity_trigger.sql",
    ],
  },
  { name: "part4.sql", files: ["202611300001_psychologist_portal.sql"] },
  {
    name: "part5.sql",
    files: [
      "202612010001_section_level_permissions.sql",
      "202612010002_guidance_share_integrity.sql",
      "202612010003_in_app_staff_messages.sql",
      "202612030001_optional_timetable_assignment.sql",
      "202612040001_timetable_class_and_evening_slots.sql",
      "202612050001_staff_subject_timetable_scope.sql",
      "202612060001_staff_subject_visibility.sql",
      "202612060002_independent_staff_class_assignments.sql",
      "202612060003_sample_physics_curriculum.sql",
      "202612060004_subtopic_in_progress_tracking.sql",
      "202612060005_standalone_student_observations.sql",
      "202612060006_independent_staff_upload_marks.sql",
    ],
    includeRegistry: true,
  },
];

for (const batch of batches) {
  const out = path.join(rootDir, "neon", batch.name);
  fs.writeFileSync(
    out,
    buildBundle(`Neon Setup ${batch.name} — Run in order (part1 -> part5) in Neon SQL Editor.`, batch.files, {
      includeCompat: batch.includeCompat,
      includeRegistry: batch.includeRegistry,
    }),
    "utf8"
  );
  console.log(`Generated neon/${batch.name} (${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
}
