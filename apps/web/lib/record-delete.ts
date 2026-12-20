import type { PgPoolLike } from "./academic-year-purge";

export class RecordDeleteError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function deleteBatchCascade(
  pool: PgPoolLike,
  { institutionId, batchId }: { institutionId: string; batchId: string },
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const batchRes = await client.query(
      `SELECT id, class_id FROM public.batches WHERE id = $1 AND institution_id = $2 AND NOT is_class_roster FOR UPDATE`,
      [batchId, institutionId],
    );
    const batchRow = batchRes.rows[0] as { id: string; class_id?: string | null } | undefined;
    if (!batchRow) {
      throw new RecordDeleteError("Selected batch was not found.", 404);
    }

    // 1. Detach enrolled students from this batch without deleting their student profiles.
    await client.query(
      `UPDATE public.students
       SET batch_id = NULL,
           class_id = COALESCE(class_id, $3)
       WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId, batchRow.class_id ?? null],
    );
    await client.query(
      `DELETE FROM public.student_enrollments WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );

    // 2. Gather staff_assignments, timetable_entries, class_sessions, assessments, assignments, topic_progress.
    const saRes = await client.query(
      `SELECT id FROM public.staff_assignments WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );
    const saIds = saRes.rows.map(r => String(r.id));

    const ttRes = await client.query(
      `SELECT id FROM public.timetable_entries
       WHERE institution_id = $1 AND (batch_id = $2 OR staff_assignment_id = ANY($3::uuid[]))`,
      [institutionId, batchId, saIds],
    );
    const timetableIds = ttRes.rows.map(r => String(r.id));

    const sessionRes = await client.query(
      `SELECT id FROM public.class_sessions
       WHERE institution_id = $1 AND (staff_assignment_id = ANY($2::uuid[]) OR timetable_id = ANY($3::uuid[]))`,
      [institutionId, saIds, timetableIds],
    );
    const sessionIds = sessionRes.rows.map(r => String(r.id));

    // Delete session children then class_sessions before timetable_entries/staff_assignments.
    if (sessionIds.length > 0) {
      await client.query(
        `DELETE FROM public.attendance_records WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
        [institutionId, sessionIds],
      );
      await client.query(
        `DELETE FROM public.student_observations WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
        [institutionId, sessionIds],
      );
      await client.query(
        `DELETE FROM public.session_topics WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
        [institutionId, sessionIds],
      );
      await client.query(
        `DELETE FROM public.session_subtopics WHERE institution_id = $1 AND session_id = ANY($2::uuid[])`,
        [institutionId, sessionIds],
      );
      await client.query(
        `DELETE FROM public.class_sessions WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
        [institutionId, sessionIds],
      );
    }

    if (timetableIds.length > 0) {
      await client.query(
        `DELETE FROM public.timetable_history WHERE institution_id = $1 AND timetable_id = ANY($2::uuid[])`,
        [institutionId, timetableIds],
      );
      await client.query(
        `DELETE FROM public.timetable_entries WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
        [institutionId, timetableIds],
      );
    }

    if (saIds.length > 0) {
      const progressRes = await client.query(
        `SELECT id FROM public.topic_progress WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
        [institutionId, saIds],
      );
      const progressIds = progressRes.rows.map(r => String(r.id));
      if (progressIds.length > 0) {
        await client.query(
          `DELETE FROM public.syllabus_progress_history WHERE institution_id = $1 AND progress_id = ANY($2::uuid[])`,
          [institutionId, progressIds],
        );
        await client.query(
          `DELETE FROM public.topic_progress WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
          [institutionId, progressIds],
        );
      }

      await client.query(
        `DELETE FROM public.syllabus_targets WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
        [institutionId, saIds],
      );

      const assessRes = await client.query(
        `SELECT id FROM public.assessments WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
        [institutionId, saIds],
      );
      const assessmentIds = assessRes.rows.map(r => String(r.id));
      if (assessmentIds.length > 0) {
        await client.query(
          `DELETE FROM public.assessment_question_scores
           WHERE institution_id = $1
             AND (
               score_id IN (SELECT id FROM public.assessment_scores WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[]))
               OR question_id IN (SELECT id FROM public.assessment_questions WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[]))
             )`,
          [institutionId, assessmentIds],
        );
        await client.query(
          `DELETE FROM public.assessment_questions WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
          [institutionId, assessmentIds],
        );
        await client.query(
          `DELETE FROM public.assessment_scores WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
          [institutionId, assessmentIds],
        );
        await client.query(
          `DELETE FROM public.assessment_topics WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
          [institutionId, assessmentIds],
        );
        await client.query(
          `DELETE FROM public.assessments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
          [institutionId, assessmentIds],
        );
      }

      const assignRes = await client.query(
        `SELECT id FROM public.assignments WHERE institution_id = $1 AND staff_assignment_id = ANY($2::uuid[])`,
        [institutionId, saIds],
      );
      const assignmentIds = assignRes.rows.map(r => String(r.id));
      if (assignmentIds.length > 0) {
        await client.query(
          `DELETE FROM public.assignment_submissions WHERE institution_id = $1 AND assignment_id = ANY($2::uuid[])`,
          [institutionId, assignmentIds],
        );
        await client.query(
          `DELETE FROM public.assignment_topics WHERE institution_id = $1 AND assignment_id = ANY($2::uuid[])`,
          [institutionId, assignmentIds],
        );
        await client.query(
          `DELETE FROM public.assignments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
          [institutionId, assignmentIds],
        );
      }

      await client.query(
        `DELETE FROM public.staff_assignments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
        [institutionId, saIds],
      );
    }

    // 3. Direct batch references
    const examRes = await client.query(
      `SELECT id FROM public.school_exams WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );
    const examIds = examRes.rows.map(r => String(r.id));
    if (examIds.length > 0) {
      await client.query(
        `DELETE FROM public.school_marks WHERE institution_id = $1 AND exam_id = ANY($2::uuid[])`,
        [institutionId, examIds],
      );
      await client.query(
        `DELETE FROM public.school_exams WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
        [institutionId, examIds],
      );
    }

    await client.query(
      `DELETE FROM public.calendar_events WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );
    await client.query(
      `DELETE FROM public.syllabus_tracker_plans WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );
    await client.query(
      `DELETE FROM public.chapter_practice_reminders WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );
    await client.query(
      `DELETE FROM public.psychologist_scope_assignments WHERE institution_id = $1 AND batch_id = $2`,
      [institutionId, batchId],
    );

    // 4. Delete the batch itself
    await client.query(
      `DELETE FROM public.batches WHERE institution_id = $1 AND id = $2`,
      [institutionId, batchId],
    );

    await client.query("COMMIT");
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

export async function deleteStudentCascade(
  pool: PgPoolLike,
  { institutionId, studentId }: { institutionId: string; studentId: string },
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const studentRes = await client.query(
      `SELECT id FROM public.students WHERE id = $1 AND institution_id = $2 FOR UPDATE`,
      [studentId, institutionId],
    );
    if (!studentRes.rows[0]) {
      throw new RecordDeleteError("Selected student was not found.", 404);
    }

    // 1. Academic & activity children
    await client.query(
      `DELETE FROM public.assessment_question_scores
       WHERE institution_id = $1
         AND score_id IN (
           SELECT id FROM public.assessment_scores WHERE institution_id = $1 AND student_id = $2
         )`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.assessment_scores WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.assignment_submissions WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.attendance_records WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.student_observations WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.school_marks WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );

    // 2. Interventions & communication logs
    await client.query(
      `DELETE FROM public.intervention_followups
       WHERE institution_id = $1
         AND intervention_id IN (
           SELECT id FROM public.academic_interventions WHERE institution_id = $1 AND student_id = $2
         )`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.academic_interventions WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.communication_delivery_logs
       WHERE institution_id = $1
         AND recipient_id IN (
           SELECT id FROM public.communication_recipients WHERE institution_id = $1 AND student_id = $2
         )`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.communication_recipients WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );

    // 3. Psychologist portal records linked to this student (clear self-FKs & delete children first)
    await client.query(
      `UPDATE public.psychology_followups
       SET parent_followup_id = NULL
       WHERE institution_id = $1 AND student_id = $2 AND parent_followup_id IS NOT NULL`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.psychology_followups
       WHERE institution_id = $1
         AND (
           student_id = $2
           OR assessment_id IN (SELECT id FROM public.psychology_assessments WHERE institution_id = $1 AND student_id = $2)
           OR guidance_report_id IN (SELECT id FROM public.psychology_guidance_reports WHERE institution_id = $1 AND student_id = $2)
         )`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.psychology_report_shares WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.psychology_guidance_reports
       WHERE institution_id = $1
         AND (
           student_id = $2
           OR assessment_id IN (SELECT id FROM public.psychology_assessments WHERE institution_id = $1 AND student_id = $2)
           OR stress_assessment_id IN (SELECT id FROM public.student_stress_assessments WHERE institution_id = $1 AND student_id = $2)
         )`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.student_stress_assessments WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );

    const psychAssessRes = await client.query(
      `SELECT id FROM public.psychology_assessments WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    const psychAssessIds = psychAssessRes.rows.map(r => String(r.id));
    if (psychAssessIds.length > 0) {
      await client.query(
        `DELETE FROM public.psychology_assessment_sections WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
        [institutionId, psychAssessIds],
      );
      await client.query(
        `DELETE FROM public.psychology_monthly_ratings WHERE institution_id = $1 AND assessment_id = ANY($2::uuid[])`,
        [institutionId, psychAssessIds],
      );
      await client.query(
        `UPDATE public.psychology_assessments
         SET parent_assessment_id = NULL
         WHERE institution_id = $1 AND student_id = $2 AND parent_assessment_id IS NOT NULL`,
        [institutionId, studentId],
      );
      await client.query(
        `DELETE FROM public.psychology_assessments WHERE institution_id = $1 AND id = ANY($2::uuid[])`,
        [institutionId, psychAssessIds],
      );
    }

    await client.query(
      `DELETE FROM public.psychologist_student_assignments WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );

    // 4. Enrollments, guardians, and the student record itself
    await client.query(
      `DELETE FROM public.student_enrollments WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.student_guardians WHERE institution_id = $1 AND student_id = $2`,
      [institutionId, studentId],
    );
    await client.query(
      `DELETE FROM public.students WHERE institution_id = $1 AND id = $2`,
      [institutionId, studentId],
    );

    await client.query("COMMIT");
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
