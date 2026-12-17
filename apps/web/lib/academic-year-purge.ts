export const PRESERVED_CORE_TABLES = [
  "institutions",
  "institution_settings",
  "academic_years",
  "academic_terms",
  "classes",
  "batches",
  "subjects",
  "class_subjects",
  "syllabi",
  "chapters",
  "topics",
  "subtopics",
  "students",
  "student_enrollments",
  "guardians",
  "student_guardians",
  "staff",
  "profiles",
  "user_roles",
  "staff_contact_preferences",
  "staff_assignments",
  "role_permissions",
  "report_templates",
  "academic_thresholds",
  "communication_templates",
  "notification_preferences",
] as const;

export const EXCLUDED_PSYCHOLOGIST_TABLES = [
  "psychologist_profiles",
  "psychologist_scope_assignments",
  "psychologist_student_assignments",
  "psychology_assessments",
  "psychology_assessment_sections",
  "psychology_monthly_ratings",
  "student_stress_assessments",
  "psychology_guidance_reports",
  "psychology_report_shares",
  "psychology_followups",
  "psychology_audit_logs",
] as const;

export interface PgClientLike {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
}

export interface PgPoolLike {
  connect: () => Promise<PgClientLike & { release: () => void }>;
}

export interface PurgeAcademicYearParams {
  institutionId: string;
  academicYearId: string;
  confirmYearName: string;
}

export interface PurgeAcademicYearResult {
  academicYearId: string;
  academicYearName: string;
  startsOn: string;
  endsOn: string;
  totalDeleted: number;
  deleted: Record<string, number>;
  preserved: readonly string[];
  excludedPsychologistTables: readonly string[];
}

export class AcademicYearPurgeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function deleteByQuery(
  client: PgClientLike,
  deleted: Record<string, number>,
  table: string,
  sql: string,
  params: unknown[],
): Promise<number> {
  const res = await client.query(sql, params);
  const count = Number(res.rowCount ?? 0);
  deleted[table] = (deleted[table] ?? 0) + count;
  return count;
}

export async function purgeAcademicYearData(
  pool: PgPoolLike,
  { institutionId, academicYearId, confirmYearName }: PurgeAcademicYearParams,
): Promise<PurgeAcademicYearResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const yearRes = await client.query(
      `SELECT id, name, starts_on::date::text AS starts_on, ends_on::date::text AS ends_on
       FROM academic_years
       WHERE id = $1 AND institution_id = $2
       FOR UPDATE`,
      [academicYearId, institutionId],
    );

    const yearRow = yearRes.rows[0] as
      | { id: string; name: string; starts_on: string; ends_on: string }
      | undefined;

    if (!yearRow) {
      throw new AcademicYearPurgeError("Selected academic year was not found.", 404);
    }

    if (yearRow.name.trim() !== confirmYearName.trim()) {
      throw new AcademicYearPurgeError(
        `Confirmation name did not match "${yearRow.name}". No records were deleted.`,
        400,
      );
    }

    const startsOn = yearRow.starts_on;
    const endsOn = yearRow.ends_on;

    const batchRes = await client.query(
      `SELECT id FROM batches WHERE institution_id = $1 AND academic_year_id = $2`,
      [institutionId, academicYearId],
    );
    const batchIds = batchRes.rows.map(r => String(r.id));

    const saRes = batchIds.length
      ? await client.query(
          `SELECT id FROM staff_assignments WHERE institution_id = $1 AND batch_id = ANY($2::uuid[])`,
          [institutionId, batchIds],
        )
      : { rows: [] as Record<string, unknown>[] };
    const saIds = saRes.rows.map(r => String(r.id));

    const ttRes = await client.query(
      `SELECT id FROM timetable_entries
       WHERE institution_id = $1
         AND (
           batch_id = ANY($2::uuid[])
           OR staff_assignment_id = ANY($3::uuid[])
           OR (batch_id IS NULL AND starts_at::date BETWEEN $4::date AND $5::date)
         )`,
      [institutionId, batchIds, saIds, startsOn, endsOn],
    );
    const timetableIds = ttRes.rows.map(r => String(r.id));

    const sessionRes = await client.query(
      `SELECT id FROM class_sessions
       WHERE institution_id = $1
         AND (
           staff_assignment_id = ANY($2::uuid[])
           OR timetable_id = ANY($3::uuid[])
           OR (staff_assignment_id IS NULL AND timetable_id IS NULL AND "date" BETWEEN $4::date AND $5::date)
         )`,
      [institutionId, saIds, timetableIds, startsOn, endsOn],
    );
    const sessionIds = sessionRes.rows.map(r => String(r.id));

    const progressRes = saIds.length
      ? await client.query(
          `SELECT id FROM topic_progress WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
          [institutionId, saIds],
        )
      : { rows: [] as Record<string, unknown>[] };
    const topicProgressIds = progressRes.rows.map(r => String(r.id));

    const assessmentRes = await client.query(
      `SELECT id FROM assessments
       WHERE institution_id = $1
         AND (
           staff_assignment_id = ANY($2::uuid[])
           OR (staff_assignment_id IS NULL AND assessment_on BETWEEN $3::date AND $4::date)
         )`,
      [institutionId, saIds, startsOn, endsOn],
    );
    const assessmentIds = assessmentRes.rows.map(r => String(r.id));

    const assignmentRes = await client.query(
      `SELECT id FROM assignments
       WHERE institution_id = $1
         AND (
           staff_assignment_id = ANY($2::uuid[])
           OR (staff_assignment_id IS NULL AND assigned_on BETWEEN $3::date AND $4::date)
         )`,
      [institutionId, saIds, startsOn, endsOn],
    );
    const assignmentIds = assignmentRes.rows.map(r => String(r.id));

    const schoolExamRes = await client.query(
      `SELECT id FROM school_exams
       WHERE institution_id = $1
         AND (
           batch_id = ANY($2::uuid[])
           OR (batch_id IS NULL AND exam_on BETWEEN $3::date AND $4::date)
         )`,
      [institutionId, batchIds, startsOn, endsOn],
    );
    const schoolExamIds = schoolExamRes.rows.map(r => String(r.id));

    const interventionRes = await client.query(
      `SELECT id FROM academic_interventions
       WHERE institution_id = $1
         AND COALESCE(target_on, created_at::date) BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const interventionIds = interventionRes.rows.map(r => String(r.id));

    const notificationRes = await client.query(
      `SELECT id FROM notifications
       WHERE institution_id = $1
         AND COALESCE(published_at::date, created_at::date) BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const notificationIds = notificationRes.rows.map(r => String(r.id));

    const reportRes = await client.query(
      `SELECT id FROM generated_reports
       WHERE institution_id = $1
         AND created_at::date BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const reportIds = reportRes.rows.map(r => String(r.id));

    const campaignRes = await client.query(
      `SELECT id FROM communication_campaigns
       WHERE institution_id = $1
         AND created_at::date BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const campaignIds = campaignRes.rows.map(r => String(r.id));

    const aiRunRes = await client.query(
      `SELECT id FROM ai_agent_runs
       WHERE institution_id = $1
         AND created_at::date BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const aiRunIds = aiRunRes.rows.map(r => String(r.id));

    const aiConvRes = await client.query(
      `SELECT id FROM ai_conversations
       WHERE institution_id = $1
         AND created_at::date BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );
    const aiConvIds = aiConvRes.rows.map(r => String(r.id));

    const deleted: Record<string, number> = {};

    // 1. Class sessions & child records (preserving students, staff, and syllabus chapters/topics/subtopics)
    await deleteByQuery(
      client,
      deleted,
      "attendance_records",
      `DELETE FROM attendance_records WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
      [institutionId, sessionIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "session_topics",
      `DELETE FROM session_topics WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
      [institutionId, sessionIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "session_subtopics",
      `DELETE FROM session_subtopics WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
      [institutionId, sessionIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "student_observations",
      `DELETE FROM student_observations
       WHERE institution_id = $1
         AND (
           session_id = ANY($2::uuid[])
           OR (session_id IS NULL AND COALESCE(observed_on, created_at::date) BETWEEN $3::date AND $4::date)
         )`,
      [institutionId, sessionIds, startsOn, endsOn],
    );
    await deleteByQuery(
      client,
      deleted,
      "class_sessions",
      `DELETE FROM class_sessions WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, sessionIds],
    );

    // 2. Timetable entries & history
    await deleteByQuery(
      client,
      deleted,
      "timetable_history",
      `DELETE FROM timetable_history WHERE institution_id = $1 AND timetable_id = ANY($2::uuid[])`,
      [institutionId, timetableIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "timetable_entries",
      `DELETE FROM timetable_entries WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, timetableIds],
    );

    // 3. Syllabus progress, targets, plans & practice reminders (chapters/topics/subtopics remain untouched)
    await deleteByQuery(
      client,
      deleted,
      "syllabus_progress_history",
      `DELETE FROM syllabus_progress_history WHERE institution_id = $1 AND progress_id = ANY($2::uuid[])`,
      [institutionId, topicProgressIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "topic_progress",
      `DELETE FROM topic_progress WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, topicProgressIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "syllabus_targets",
      `DELETE FROM syllabus_targets WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
      [institutionId, saIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "syllabus_tracker_plans",
      `DELETE FROM syllabus_tracker_plans
       WHERE institution_id = $1
         AND (batch_id = ANY($2::uuid[]) OR period_start BETWEEN $3::date AND $4::date)`,
      [institutionId, batchIds, startsOn, endsOn],
    );
    await deleteByQuery(
      client,
      deleted,
      "chapter_practice_reminders",
      `DELETE FROM chapter_practice_reminders
       WHERE institution_id = $1
         AND (batch_id = ANY($2::uuid[]) OR due_on BETWEEN $3::date AND $4::date)`,
      [institutionId, batchIds, startsOn, endsOn],
    );

    // 4. Assessments & scores (children first)
    await deleteByQuery(
      client,
      deleted,
      "assessment_question_scores",
      `DELETE FROM assessment_question_scores
       WHERE institution_id = $1
         AND (
           score_id IN (SELECT id FROM assessment_scores WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[]))
           OR question_id IN (SELECT id FROM assessment_questions WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[]))
         )`,
      [institutionId, assessmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assessment_questions",
      `DELETE FROM assessment_questions WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
      [institutionId, assessmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assessment_scores",
      `DELETE FROM assessment_scores WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
      [institutionId, assessmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assessment_topics",
      `DELETE FROM assessment_topics WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
      [institutionId, assessmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assessments",
      `DELETE FROM assessments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, assessmentIds],
    );

    // 5. Assignments & submissions
    await deleteByQuery(
      client,
      deleted,
      "assignment_submissions",
      `DELETE FROM assignment_submissions WHERE institution_id = $1 AND assignment_id = ANY($2::uuid[])`,
      [institutionId, assignmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assignment_topics",
      `DELETE FROM assignment_topics WHERE institution_id = $1 AND assignment_id = ANY($2::uuid[])`,
      [institutionId, assignmentIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "assignments",
      `DELETE FROM assignments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, assignmentIds],
    );

    // 6. School exams, marks & exam schedules
    await deleteByQuery(
      client,
      deleted,
      "school_marks",
      `DELETE FROM school_marks WHERE institution_id = $1 AND exam_id = ANY($2::uuid[])`,
      [institutionId, schoolExamIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "school_exams",
      `DELETE FROM school_exams WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, schoolExamIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "school_exam_schedule",
      `DELETE FROM school_exam_schedule WHERE institution_id = $1 AND exam_on BETWEEN $2::date AND $3::date`,
      [institutionId, startsOn, endsOn],
    );

    // 7. Calendar events, academic interventions & notifications
    await deleteByQuery(
      client,
      deleted,
      "calendar_events",
      `DELETE FROM calendar_events
       WHERE institution_id = $1
         AND (
           batch_id = ANY($2::uuid[])
           OR (batch_id IS NULL AND starts_at::date BETWEEN $3::date AND $4::date)
         )`,
      [institutionId, batchIds, startsOn, endsOn],
    );
    await deleteByQuery(
      client,
      deleted,
      "intervention_followups",
      `DELETE FROM intervention_followups WHERE institution_id = $1 AND intervention_id = ANY($2::uuid[])`,
      [institutionId, interventionIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "academic_interventions",
      `DELETE FROM academic_interventions WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, interventionIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "notification_read_receipts",
      `DELETE FROM notification_read_receipts WHERE institution_id = $1 AND notification_id = ANY($2::uuid[])`,
      [institutionId, notificationIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "notification_staff_recipients",
      `DELETE FROM notification_staff_recipients WHERE institution_id = $1 AND notification_id = ANY($2::uuid[])`,
      [institutionId, notificationIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "notifications",
      `DELETE FROM notifications WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, notificationIds],
    );

    // 8. Communication campaigns & generated reports (must delete before reports due to FK communication_recipients.report_id)
    await deleteByQuery(
      client,
      deleted,
      "communication_delivery_logs",
      `DELETE FROM communication_delivery_logs
       WHERE institution_id = $1
         AND (
           campaign_id = ANY($2::uuid[])
           OR recipient_id IN (
             SELECT id FROM communication_recipients
             WHERE institution_id = $1 AND (campaign_id = ANY($2::uuid[]) OR report_id = ANY($3::uuid[]))
           )
         )`,
      [institutionId, campaignIds, reportIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "communication_recipients",
      `DELETE FROM communication_recipients
       WHERE institution_id = $1 AND (campaign_id = ANY($2::uuid[]) OR report_id = ANY($3::uuid[]))`,
      [institutionId, campaignIds, reportIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "communication_approvals",
      `DELETE FROM communication_approvals WHERE institution_id = $1 AND campaign_id = ANY($2::uuid[])`,
      [institutionId, campaignIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "communication_drafts",
      `DELETE FROM communication_drafts WHERE institution_id = $1 AND campaign_id = ANY($2::uuid[])`,
      [institutionId, campaignIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "notification_schedules",
      `DELETE FROM notification_schedules WHERE institution_id = $1 AND campaign_id = ANY($2::uuid[])`,
      [institutionId, campaignIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "communication_campaigns",
      `DELETE FROM communication_campaigns WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, campaignIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "report_access_logs",
      `DELETE FROM report_access_logs WHERE institution_id = $1 AND report_id = ANY($2::uuid[])`,
      [institutionId, reportIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "generated_reports",
      `DELETE FROM generated_reports WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, reportIds],
    );

    // 9. AI operational logs/conversations within academic year (strictly non-psychologist)
    await deleteByQuery(
      client,
      deleted,
      "ai_analysis_evidence",
      `DELETE FROM ai_analysis_evidence
       WHERE institution_id = $1
         AND analysis_id IN (SELECT id FROM ai_analysis_results WHERE institution_id = $1 AND run_id = ANY($2::uuid[]))`,
      [institutionId, aiRunIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_analysis_results",
      `DELETE FROM ai_analysis_results WHERE institution_id = $1 AND run_id = ANY($2::uuid[])`,
      [institutionId, aiRunIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_tool_execution_logs",
      `DELETE FROM ai_tool_execution_logs WHERE institution_id = $1 AND run_id = ANY($2::uuid[])`,
      [institutionId, aiRunIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_usage_logs",
      `DELETE FROM ai_usage_logs WHERE institution_id = $1 AND run_id = ANY($2::uuid[])`,
      [institutionId, aiRunIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_agent_runs",
      `DELETE FROM ai_agent_runs WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, aiRunIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_messages",
      `DELETE FROM ai_messages WHERE institution_id = $1 AND conversation_id = ANY($2::uuid[])`,
      [institutionId, aiConvIds],
    );
    await deleteByQuery(
      client,
      deleted,
      "ai_conversations",
      `DELETE FROM ai_conversations WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
      [institutionId, aiConvIds],
    );

    await client.query("COMMIT");

    const totalDeleted = Object.values(deleted).reduce((sum, count) => sum + count, 0);
    return {
      academicYearId: yearRow.id,
      academicYearName: yearRow.name,
      startsOn,
      endsOn,
      totalDeleted,
      deleted,
      preserved: PRESERVED_CORE_TABLES,
      excludedPsychologistTables: EXCLUDED_PSYCHOLOGIST_TABLES,
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw error;
  } finally {
    client.release();
  }
}
