import { isScmRequestOrigin } from "@/lib/app-origin";
import { NextResponse } from "next/server";
import { teachingRoster } from "@/lib/class-rosters";
import { parseCommand, scoreStatuses, validateValues, workStatuses } from "@/lib/command";
import { TIMETABLE_FIXED_SLOTS, validateFixedTimetableSlot } from "@/lib/timetable-slots";
import { modules } from "@/lib/catalog";
import { actor, apiAllowed, serviceDb, staffAuthAccount } from "@/lib/db";
import { getPool } from "@/lib/neon-client";
import { AcademicYearPurgeError, purgeAcademicYearData } from "@/lib/academic-year-purge";
import { importSyllabusHierarchy, SyllabusImportError } from "@/lib/syllabus-import";
import { deleteBatchCascade, deleteStudentCascade, RecordDeleteError } from "@/lib/record-delete";
import { sendStaffInviteEmail } from "@/lib/email";
import { mergeHandledSubjectNames, parseHandledSubjects } from "@/lib/staff-subjects";
import { resolvePortalFromRequestParts } from "@/lib/portal";
import { examsMatchClass } from "@/lib/exam-schedule";

type DbError = { code?: string; message?: string; details?: string; hint?: string };
function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
function databaseError(error: DbError) {
  console.error("[api/academic databaseError]:", error);
  if (error.code === "P0001") return fail(error.message ?? "The change failed validation.");
  if (error.code === "23505") return fail("A matching record already exists.", 409);
  if (error.code === "23502") return fail("A required database field is missing. Apply the latest database migration if optional fields were updated.", 400);
  if (error.code === "23514") return fail("A value failed the academic validation rules.");
  if (error.code === "42501" || error.code === "23503") return fail("The selected record is unavailable.", 403);
  return fail(error.message || "The database could not save this change.", 500);
}
async function isStaffAuthorizedForSubject(
  service: ReturnType<typeof serviceDb>,
  institution_id: string,
  staffId: string | null,
  subjectIdOrName: string | null,
  assignmentId?: string | null
): Promise<boolean> {
  if (!staffId) return true;
  const [{ data: staffRow }, { data: staffAsgns }, { data: catalogSubs }] = await Promise.all([
    service.from("staff").select("handled_subjects").eq("institution_id", institution_id).eq("id", staffId).maybeSingle(),
    service.from("staff_assignments").select("id, subject_id, staff_id").eq("institution_id", institution_id).eq("staff_id", staffId).eq("active", true),
    service.from("subjects").select("id, name").eq("institution_id", institution_id),
  ]);
  const handledNames = new Set(parseHandledSubjects(staffRow?.handled_subjects).map(s => s.toLowerCase()));
  const assignedSubIds = new Set((staffAsgns ?? []).map((a: { subject_id: string }) => a.subject_id));
  if (handledNames.size === 0 && assignedSubIds.size === 0) return true;

  if (assignmentId && (staffAsgns ?? []).some((a: { id: string }) => a.id === assignmentId)) return true;

  let targetSubjectId = subjectIdOrName;
  let targetSubjectName = "";
  if (targetSubjectId && targetSubjectId.startsWith("name:")) {
    targetSubjectName = targetSubjectId.slice("name:".length).trim().toLowerCase();
  } else if (targetSubjectId) {
    const foundSub = (catalogSubs ?? []).find((s: { id: string; name: string }) => s.id === targetSubjectId);
    targetSubjectName = String(foundSub?.name ?? "").trim().toLowerCase();
  } else if (assignmentId) {
    const { data: targetAsgn } = await service.from("staff_assignments").select("subject_id, staff_id").eq("id", assignmentId).maybeSingle();
    if (targetAsgn?.staff_id === staffId) return true;
    targetSubjectId = targetAsgn?.subject_id ?? null;
    const foundSub = (catalogSubs ?? []).find((s: { id: string; name: string }) => s.id === targetSubjectId);
    targetSubjectName = String(foundSub?.name ?? "").trim().toLowerCase();
  }

  if (targetSubjectId && assignedSubIds.has(targetSubjectId)) return true;
  if (targetSubjectName && handledNames.has(targetSubjectName)) return true;
  return false;
}
async function ensureSubjectsForHandledNames(service: ReturnType<typeof serviceDb>, institution_id: string, rawHandled: unknown) {
  const names = parseHandledSubjects(rawHandled);
  if (!names.length) return;
  const { data: existing } = await service.from("subjects").select("name").eq("institution_id", institution_id);
  const existingKeys = new Set((existing ?? []).map((row: { name?: unknown }) => String(row.name ?? "").trim().toLowerCase()));
  const missing = names.filter(name => !existingKeys.has(name.toLowerCase()));
  if (missing.length) {
    await service.from("subjects").insert(
      missing.map(name => ({ institution_id, name, description: `${name} subject` }))
    );
  }
}
async function syncAssignmentSubjectToStaff(service: ReturnType<typeof serviceDb>, institution_id: string, staffId: unknown, subjectId: unknown) {
  if (!staffId || !subjectId) return;
  const [{ data: sub }, { data: staffRow }] = await Promise.all([
    service.from("subjects").select("name").eq("institution_id", institution_id).eq("id", subjectId).maybeSingle(),
    service.from("staff").select("handled_subjects").eq("institution_id", institution_id).eq("id", staffId).maybeSingle(),
  ]);
  const subName = String(sub?.name ?? "").trim();
  if (!subName || !staffRow) return;
  const merged = mergeHandledSubjectNames(staffRow.handled_subjects, [subName]);
  if (merged !== (staffRow.handled_subjects ?? null)) {
    await service.from("staff").update({ handled_subjects: merged }).eq("institution_id", institution_id).eq("id", staffId);
  }
}
async function resolveOrProvisionStaffAssignment({
  service,
  institution_id,
  isAdmin,
  userStaffId,
  fallbackDisplayName,
  initialAssignmentId,
  batchId,
  rawSubject,
  rawStaffId,
}: {
  service: ReturnType<typeof serviceDb>;
  institution_id: string;
  isAdmin: boolean;
  userStaffId: string | null;
  fallbackDisplayName?: string | null;
  initialAssignmentId: string | null;
  batchId: string | null;
  rawSubject: string | null;
  rawStaffId?: string | null;
}): Promise<{ assignmentId: string | null; resolvedSubjectId: string | null }> {
  let assignmentId = initialAssignmentId;
  const targetStaffId = isAdmin && rawStaffId ? rawStaffId : userStaffId;

  // Resolve subject ID if provided (support UUID, custom name, or "name:..." prefix)
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let resolvedSubjectId: string | null = null;
  if (rawSubject) {
    if (uuidRegex.test(rawSubject)) {
      const { data: sub } = await service.from("subjects")
        .select("id")
        .eq("institution_id", institution_id)
        .eq("id", rawSubject)
        .maybeSingle();
      if (sub?.id) resolvedSubjectId = sub.id;
    }
    if (!resolvedSubjectId) {
      const cleanName = rawSubject.replace(/^name:/i, "").trim();
      if (cleanName) {
        const { data: matchedSub } = await service.from("subjects")
          .select("id")
          .eq("institution_id", institution_id)
          .ilike("name", cleanName)
          .maybeSingle();
        if (matchedSub?.id) {
          resolvedSubjectId = matchedSub.id;
        } else {
          const { data: newSub } = await service.from("subjects").insert({
            institution_id,
            name: cleanName,
            description: `${cleanName} subject`,
          }).select("id").maybeSingle();
          if (newSub?.id) resolvedSubjectId = newSub.id;
        }
      }
    }
  }

  // If assignmentId was provided, verify it exists, is active, and matches target staff, batch, and subject
  if (assignmentId) {
    const { data: chk } = await service.from("staff_assignments")
      .select("id, staff_id, subject_id, batch_id, active")
      .eq("id", assignmentId)
      .eq("institution_id", institution_id)
      .maybeSingle();
    if (
      !chk ||
      chk.active === false ||
      (targetStaffId && chk.staff_id !== targetStaffId) ||
      (resolvedSubjectId && chk.subject_id !== resolvedSubjectId) ||
      (batchId && chk.batch_id !== batchId)
    ) {
      assignmentId = null;
    }
  }

  // Locate or auto-provision an active assignment for this batch
  if (!assignmentId && batchId) {
    if (targetStaffId) {
      let query = service.from("staff_assignments")
        .select("id")
        .eq("institution_id", institution_id)
        .eq("batch_id", batchId)
        .eq("staff_id", targetStaffId)
        .eq("active", true);
      if (resolvedSubjectId) query = query.eq("subject_id", resolvedSubjectId);
      const { data: staffAsgns } = await query.limit(1);
      if (staffAsgns?.[0]?.id) assignmentId = staffAsgns[0].id;
    }

    if (!assignmentId && isAdmin) {
      let query = service.from("staff_assignments")
        .select("id")
        .eq("institution_id", institution_id)
        .eq("batch_id", batchId)
        .eq("active", true);
      if (resolvedSubjectId) query = query.eq("subject_id", resolvedSubjectId);
      const { data: anyAsgns } = await query.limit(1);
      if (anyAsgns?.[0]?.id) assignmentId = anyAsgns[0].id;
    }

    if (!assignmentId) {
      let subId = resolvedSubjectId;
      if (!subId) {
        const { data: existingSubs } = await service.from("subjects")
          .select("id")
          .eq("institution_id", institution_id)
          .limit(1);
        if (existingSubs?.[0]?.id) {
          subId = existingSubs[0].id;
        } else {
          const { data: newSub } = await service.from("subjects").insert({
            institution_id,
            name: "General",
            description: "General academic subjects",
          }).select("id").maybeSingle();
          subId = newSub?.id ?? null;
        }
      }

      let finalStaffId = targetStaffId;
      if (!finalStaffId) {
        const { data: existingStaff } = await service.from("staff")
          .select("id")
          .eq("institution_id", institution_id)
          .eq("active", true)
          .limit(1);
        if (existingStaff?.[0]?.id) {
          finalStaffId = existingStaff[0].id;
        } else {
          const { data: newStaff } = await service.from("staff").insert({
            institution_id,
            name: fallbackDisplayName || "Administrator",
            employment_status: "employed",
            active: true,
          }).select("id").maybeSingle();
          finalStaffId = newStaff?.id ?? null;
        }
      }

      if (subId && finalStaffId) {
        const { data: created } = await service.from("staff_assignments").insert({
          institution_id,
          batch_id: batchId,
          subject_id: subId,
          staff_id: finalStaffId,
          active: true,
        }).select("id").maybeSingle();

        if (created?.id) {
          assignmentId = created.id;
        } else {
          const { data: fallback } = await service.from("staff_assignments")
            .select("id")
            .eq("institution_id", institution_id)
            .eq("batch_id", batchId)
            .eq("staff_id", finalStaffId)
            .eq("subject_id", subId)
            .eq("active", true)
            .limit(1);
          if (fallback?.[0]?.id) assignmentId = fallback[0].id;
        }
      }
    }
  }

  return { assignmentId, resolvedSubjectId };
}
async function cascadeDeleteStaffAssignments(service: ReturnType<typeof serviceDb>, asgnIds: string[], institution_id: string): Promise<DbError | null> {
  if (!asgnIds.length) return null;

  const { error: targetErr } = await service.from("syllabus_targets").delete().in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (targetErr) return targetErr;

  const { data: progressRows } = await service.from("topic_progress").select("id").in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (progressRows?.length) {
    const tpIds = progressRows.map((p: { id: string }) => p.id);
    const { error: tpHistErr } = await service.from("syllabus_progress_history").delete().in("progress_id", tpIds).eq("institution_id", institution_id);
    if (tpHistErr) return tpHistErr;
    const { error: tpErr } = await service.from("topic_progress").delete().in("id", tpIds).eq("institution_id", institution_id);
    if (tpErr) return tpErr;
  }

  // Delete class_sessions before timetable_entries because class_sessions.timetable_id references timetable_entries
  const { data: sessions } = await service.from("class_sessions").select("id").in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (sessions?.length) {
    const sIds = sessions.map((s: { id: string }) => s.id);
    const { error: attErr } = await service.from("attendance_records").delete().in("session_id", sIds);
    if (attErr) return attErr;
    const { error: obsErr } = await service.from("student_observations").delete().in("session_id", sIds);
    if (obsErr) return obsErr;
    const { error: stErr } = await service.from("session_topics").delete().in("session_id", sIds);
    if (stErr) return stErr;
    const { error: sstErr } = await service.from("session_subtopics").delete().in("session_id", sIds);
    if (sstErr) return sstErr;
    const { error: sessErr } = await service.from("class_sessions").delete().in("id", sIds).eq("institution_id", institution_id);
    if (sessErr) return sessErr;
  }

  const { data: timetableRows } = await service.from("timetable_entries").select("id").in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (timetableRows?.length) {
    const ttIds = timetableRows.map((t: { id: string }) => t.id);
    const { error: ttHistErr } = await service.from("timetable_history").delete().in("timetable_id", ttIds).eq("institution_id", institution_id);
    if (ttHistErr) return ttHistErr;
    const { error: ttErr } = await service.from("timetable_entries").delete().in("id", ttIds).eq("institution_id", institution_id);
    if (ttErr) return ttErr;
  }

  const { data: assessments } = await service.from("assessments").select("id").in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (assessments?.length) {
    const assessIds = assessments.map((a: { id: string }) => a.id);
    const { data: scores } = await service.from("assessment_scores").select("id").in("assessment_id", assessIds);
    const { data: questions } = await service.from("assessment_questions").select("id").in("assessment_id", assessIds);
    if (scores?.length) {
      const { error: qsErr1 } = await service.from("assessment_question_scores").delete().in("score_id", scores.map((s: { id: string }) => s.id));
      if (qsErr1) return qsErr1;
    }
    if (questions?.length) {
      const { error: qsErr2 } = await service.from("assessment_question_scores").delete().in("question_id", questions.map((q: { id: string }) => q.id));
      if (qsErr2) return qsErr2;
    }
    const { error: atErr } = await service.from("assessment_topics").delete().in("assessment_id", assessIds);
    if (atErr) return atErr;
    const { error: aqErr } = await service.from("assessment_questions").delete().in("assessment_id", assessIds);
    if (aqErr) return aqErr;
    const { error: asErr } = await service.from("assessment_scores").delete().in("assessment_id", assessIds);
    if (asErr) return asErr;
    const { error: aErr } = await service.from("assessments").delete().in("id", assessIds).eq("institution_id", institution_id);
    if (aErr) return aErr;
  }

  const { data: work } = await service.from("assignments").select("id").in("staff_assignment_id", asgnIds).eq("institution_id", institution_id);
  if (work?.length) {
    const workIds = work.map((w: { id: string }) => w.id);
    const { error: subErr } = await service.from("assignment_submissions").delete().in("assignment_id", workIds);
    if (subErr) return subErr;
    const { error: wtErr } = await service.from("assignment_topics").delete().in("assignment_id", workIds);
    if (wtErr) return wtErr;
    const { error: wErr } = await service.from("assignments").delete().in("id", workIds).eq("institution_id", institution_id);
    if (wErr) return wErr;
  }

  const { error: asgnErr } = await service.from("staff_assignments").delete().in("id", asgnIds).eq("institution_id", institution_id);
  return asgnErr;
}
export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) return fail("Invalid request origin.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > 20_000_000) return fail("The request is too large.", 413);
  const portal = resolvePortalFromRequestParts({ queryPortal: new URL(request.url).searchParams.get("portal") });
  const user = await actor(portal);
  if (!user) return fail("Sign in to continue.", 401);
  const expectedAccountId = request.headers.get("x-scm-account-id");
  if (expectedAccountId && expectedAccountId !== user.userId) {
    return fail("Sign in again with the account that opened this form.", 401);
  }
  if (!await apiAllowed(user.client, "academic")) return fail("Too many academic requests. Try again shortly.", 429);
  const json = await request.text();
  if (json.length > 20_000_000) return fail("The request is too large.", 413);
  let body: unknown;
  try { body = JSON.parse(json); } catch { return fail("Invalid JSON request."); }
  const parsed = parseCommand(body);
  if (!parsed.success) return fail("Check the submitted fields.");
  const cmd = parsed.data, client = user.client, admin = user.role === "admin", institution_id = user.institution_id;
  try {
    if (cmd.operation === "weekly-slot") {
      if (!admin) return fail("Administrator access is required.", 403);
      const slot = TIMETABLE_FIXED_SLOTS.find(s => s.key === cmd.slot);
      if (!slot) return fail("Select a timetable slot.");
      const { data, error } = await client.rpc("schedule_weekly_slot", {
        p_class: cmd.classId, p_batch: cmd.batchId, p_subject: cmd.subjectId,
        p_day: cmd.day, p_start: slot.startTime, p_end: slot.endTime,
      });
      return error ? databaseError(error) : NextResponse.json({ count: data });
    }
    if (cmd.operation === "save-exam-timetable") {
      if (!admin) return fail("Administrator access is required.", 403);
      const { data: selectedClass, error: classError } = await client.from("classes").select("name")
        .eq("id", cmd.classId).eq("institution_id", institution_id).maybeSingle();
      if (classError) return databaseError(classError);
      if (!selectedClass || !examsMatchClass(selectedClass.name, cmd.exams)) {
        return fail("Choose a Class 6 to 12 and enter dates for its subjects.");
      }
      const { error } = await client.from("school_exam_schedule").upsert(cmd.exams.map(exam => ({
        id: exam.id, institution_id, school_name: cmd.school, class_id: cmd.classId,
        subject_name: exam.subject, exam_on: exam.date, exam_time: exam.time,
      })), { onConflict: "id", ignoreDuplicates: true });
      if (error?.code === "42P01") return fail("Exam Schedule requires the latest database migration.", 503);
      if (error?.code === "23505") return fail("One of these exams is already scheduled. Edit its existing row or clear it from this timetable.", 409);
      return error ? databaseError(error) : NextResponse.json({ count: cmd.exams.length });
    }
    if (cmd.operation === "syllabus-tracker-plan") {
      if (!admin) return fail("Administrator access is required.", 403);
      const { error } = await client.rpc("save_subject_syllabus_plan", {
        p_batch_id: cmd.batchId,
        p_subject_id: cmd.subjectId,
        p_period: cmd.period,
        p_period_start: cmd.periodStart,
        p_items: cmd.items,
      });
      if (error?.code === "PGRST202") return fail("Target Syllabus requires the latest database migration.", 503);
      return error ? databaseError(error) : NextResponse.json({ saved: true });
    }
    if (cmd.operation === "school-marks") {
      if (user.role !== "staff") return fail("Staff access is required.", 403);
      const { data: id, error } = await client.rpc("save_school_marks", {
        p_batch_id: cmd.exam.batch_id,
        p_title: cmd.exam.title,
        p_exam_on: cmd.exam.exam_on,
        p_max_marks: cmd.exam.max_marks,
        p_rows: cmd.rows,
      });
      if (error?.code === "PGRST202") return fail("School Marks is unavailable until the database update is applied.", 503);
      return error ? databaseError(error) : NextResponse.json({ id });
    }
    if (cmd.operation === "send-staff-message") {
      if (!admin) return fail("Administrator access is required.", 403);
      const message = cmd.message;
      const { data: count, error } = await client.rpc("send_staff_message", {
        p_request_id: message.requestId,
        p_audience: message.audience,
        p_staff_ids: message.staffIds,
        p_title: message.title,
        p_body: message.body,
      });
      if (error?.code === "PGRST202") return fail("In-app messaging is unavailable until the database update is applied.", 503);
      return error ? databaseError(error) : NextResponse.json({ id: message.requestId, count });
    }
    const isAssignmentAction =
      (cmd.operation === "save" && cmd.module === "assignments") ||
      (cmd.operation === "delete" && cmd.module === "assignments") ||
      (cmd.operation === "work-topics" && cmd.kind === "assignments") ||
      (cmd.operation === "roster" && cmd.kind === "assignments");
    if (admin && isAssignmentAction) {
      return fail("Class assignments are managed independently by teaching staff; administrators have view-only access.", 403);
    }
    const permission =
      cmd.operation === "work-topics" ? (cmd.kind === "assessments" ? "assessments" : null) :
      cmd.operation === "session" ? "record_sessions" :
      cmd.operation === "roster" ? null :
      cmd.operation === "save" && cmd.module === "syllabus" ? cmd.module : null;
    if (!admin && permission) {
      const { data, error } = await client.rpc("actor_permission", { capability: permission });
      if (error || data !== true) return fail("This capability is unavailable to staff.", 403);
    }
    if (cmd.operation === "save") {
      const module = modules[cmd.module];
      if (!module?.fields || (!admin && (module.adminOnly || !module.staffWrite))) return fail("This operation requires administrator approval.", 403);
      if (cmd.module === "students" && (!cmd.values.admission_number || String(cmd.values.admission_number).trim() === "")) {
        const { data: latestStudents } = await client.from("students").select("admission_number").order("created_at", { ascending: false }).limit(20);
        let maxNum = 1000;
        let prefix = "SCM-";
        if (latestStudents) {
          for (const s of latestStudents) {
            const str = String(s.admission_number ?? "").trim();
            const match = str.match(/^(.*?)(\d+)$/);
            if (match) {
              if (match[1]) prefix = match[1];
              const num = parseInt(match[2], 10);
              if (!isNaN(num) && num > maxNum) maxNum = num;
            }
          }
        }
        cmd.values.admission_number = `${prefix}${maxNum + 1}`;
      }
      if ((cmd.module === "assignments" || cmd.module === "assessments") && !admin) {
        const userStaffId = (user as { staff_id?: string | null }).staff_id ?? null;
        let metaSubject: unknown = cmd.values.subject_id;
        if (!metaSubject && typeof cmd.values.instructions === "string" && cmd.values.instructions.startsWith("{")) {
          try { metaSubject = (JSON.parse(cmd.values.instructions) as { subject_id?: unknown }).subject_id; } catch { /* ignore */ }
        }
        const allowed = await isStaffAuthorizedForSubject(
          serviceDb(),
          institution_id,
          userStaffId,
          metaSubject ? String(metaSubject) : null,
          cmd.values.staff_assignment_id ? String(cmd.values.staff_assignment_id) : null
        );
        if (!allowed) return fail("You can only create or manage tests and assignments for your assigned subjects.", 403);
      }
      if ((cmd.module === "assignments" || cmd.module === "assessments") && !cmd.values.staff_assignment_id) {
        let meta: { batch_id?: unknown; subject_id?: unknown } = {};
        if (typeof cmd.values.instructions === "string" && cmd.values.instructions.startsWith("{")) {
          try { meta = JSON.parse(cmd.values.instructions) as typeof meta; } catch { /* ignore non-JSON instructions */ }
        }
        const rawBatchId = cmd.values.batch_id ?? meta.batch_id;
        const rawSubject = cmd.values.subject_id ?? meta.subject_id;
        const rawStaffId = cmd.values.staff_id;
        if (rawBatchId) {
          const { assignmentId } = await resolveOrProvisionStaffAssignment({
            service: serviceDb(),
            institution_id,
            isAdmin: admin,
            userStaffId: (user as { staff_id?: string | null }).staff_id ?? null,
            fallbackDisplayName: user.display_name,
            initialAssignmentId: null,
            batchId: String(rawBatchId),
            rawSubject: rawSubject ? String(rawSubject).trim() : null,
            rawStaffId: rawStaffId ? String(rawStaffId) : null,
          });
          if (!assignmentId) return fail("Could not determine teaching assignment for this batch.", 400);
          cmd.values.staff_assignment_id = assignmentId;
        }
      }
      const values = validateValues(cmd.module, cmd.values);
      if (cmd.module === "teaching-assignments") {
        if (!values.batch_id && !values.class_id) return fail("Choose a class.");
        const [batches, years] = await Promise.all([
          client.from("batches").select("*").eq("institution_id", institution_id).eq(values.batch_id ? "id" : "class_id", values.batch_id ?? values.class_id),
          client.from("academic_years").select("id,starts_on,ends_on").eq("institution_id", institution_id),
        ]);
        if (batches.error) return databaseError(batches.error);
        if (years.error) return databaseError(years.error);
        values.batch_id = teachingRoster({batches: batches.data, academic_years: years.data}, values);
        delete values.class_id;
      }
      if (cmd.module === "student-observations") {
        const userStaffId = (user as { staff_id?: string | null }).staff_id ?? null;
        if (userStaffId) values.staff_id = userStaffId;
        if (cmd.create) values.session_id = cmd.values.session_id ?? null;
      }
      if (cmd.module === "timetable") {
        if (typeof values.class_id === "string" && values.class_id.startsWith("class:")) {
          const className = values.class_id.slice("class:".length).trim();
          const service = serviceDb();
          const { data: matchedClass } = await service
            .from("classes")
            .select("id")
            .eq("institution_id", institution_id)
            .ilike("name", className)
            .maybeSingle();
          if (matchedClass?.id) {
            values.class_id = matchedClass.id;
          } else {
            const { data: createdClass, error: createClassError } = await service
              .from("classes")
              .insert({ institution_id, name: className, description: "Academic year group" })
              .select("id")
              .single();
            if (createClassError) return databaseError(createClassError);
            values.class_id = createdClass.id;
          }
        }
        if (!values.class_id && typeof values.staff_assignment_id === "string") {
          const { data: asgn } = await client
            .from("staff_assignments")
            .select("batch_id")
            .eq("id", values.staff_assignment_id)
            .maybeSingle();
          if (asgn?.batch_id) {
            const { data: batchRow } = await client
              .from("batches")
              .select("class_id")
              .eq("id", asgn.batch_id)
              .maybeSingle();
            if (batchRow?.class_id) values.class_id = batchRow.class_id;
          }
        }
        if (values.status !== "cancelled") {
          const { data: settings } = await client.from("institution_settings").select("timezone").eq("institution_id", institution_id).maybeSingle();
          const grade = values.class_id
            ? await client.from("classes").select("name").eq("id", values.class_id).eq("institution_id", institution_id).single()
            : null;
          if (grade?.error) return databaseError(grade.error);
          const slotError = validateFixedTimetableSlot(values.starts_at, values.ends_at, String(settings?.timezone ?? "Asia/Kolkata"), grade?.data?.name);
          if (slotError) return fail(slotError, 400);
        }
      }
      const timetableMigrationMsg =
        "Apply the latest SCM timetable migrations before scheduling classes.";
      const isTimetableMigrationError = (err: { message?: string; code?: string } | null | undefined) => {
        if (!err || cmd.module !== "timetable") return false;
        const msg = err.message ?? "";
        return (
          (!values.staff_assignment_id && msg.includes("Select an active teaching assignment")) ||
          msg.includes("class_id") ||
          msg.includes("Morning (6:00 AM - 8:00 AM) or Evening (6:00 PM - 9:00 PM)")
        );
      };
      if (cmd.module === "students") {
        const { data, error } = await client.rpc("save_student_profile", { p_id: cmd.id, p_value: values, p_create: cmd.create });
        return error ? databaseError(error) : NextResponse.json({ id: data });
      }
      if (cmd.weeks && cmd.weeks > 1) {
        if (!admin || cmd.module !== "timetable" || !cmd.create || values.status !== "scheduled") return fail("Select a new scheduled class for recurrence.");
        const { data, error } = await client.rpc("schedule_recurrence", { p_value: values, p_weeks: cmd.weeks });
        if (isTimetableMigrationError(error)) return fail(timetableMigrationMsg, 400);
        return error ? databaseError(error) : NextResponse.json({ data });
      }
      const payload = { ...values, institution_id, id: cmd.id };
      const result = cmd.create
        ? await client.from(module.table).upsert(payload, { onConflict: "id", ignoreDuplicates: true }).select("id")
        : await client.from(module.table).update(values).eq("id", cmd.id).eq("institution_id", institution_id).select("id");
      if (result.error) {
        if (isTimetableMigrationError(result.error)) return fail(timetableMigrationMsg, 400);
        if (cmd.module === "exam-schedule" && result.error.code === "42P01") {
          return fail("Exam Schedule requires the latest database migration.", 503);
        }
        return databaseError(result.error);
      }
      if (!result.data?.length) {
        const { data } = await client.from(module.table).select("id").eq("id", cmd.id).eq("institution_id", institution_id).maybeSingle();
        if (!cmd.create || !data) return fail("This record is unavailable.", 404);
      }
      if (cmd.module === "staff" && values.handled_subjects) {
        await ensureSubjectsForHandledNames(serviceDb(), institution_id, values.handled_subjects);
      } else if (cmd.module === "teaching-assignments" && values.active !== false) {
        await syncAssignmentSubjectToStaff(serviceDb(), institution_id, values.staff_id, values.subject_id);
      }
      return NextResponse.json({ id: cmd.id });
    }
    if (cmd.operation === "import") {
      if (!admin) return fail("Administrator access is required.", 403);
      const rows = cmd.rows.map((row, index) => {
        try { return { ...validateValues(cmd.module, row), institution_id }; }
        catch (error) { throw new Error("Row " + (index + 2) + ". " + (error as Error).message); }
      });
      const { error } = cmd.module === "students"
        ? await client.rpc("import_student_profiles", { p_rows: rows })
        : await client.from(modules[cmd.module].table).insert(rows);
      if (!error && cmd.module === "staff") {
        await ensureSubjectsForHandledNames(
          serviceDb(),
          institution_id,
          rows.map(row => String((row as { handled_subjects?: unknown }).handled_subjects ?? "")).join(", ")
        );
      }
      return error ? databaseError(error) : NextResponse.json({ count: rows.length });
    }
    if (cmd.operation === "session") {
      const service = serviceDb();
      const { assignmentId, resolvedSubjectId } = await resolveOrProvisionStaffAssignment({
        service,
        institution_id,
        isAdmin: user.role === "admin",
        userStaffId: (user as { staff_id?: string | null }).staff_id ?? null,
        fallbackDisplayName: user.display_name,
        initialAssignmentId: cmd.session.staff_assignment_id ? String(cmd.session.staff_assignment_id) : null,
        batchId: (cmd.session as { batch_id?: string }).batch_id ? String((cmd.session as { batch_id?: string }).batch_id) : null,
        rawSubject: (cmd.session as { subject_id?: string }).subject_id ? String((cmd.session as { subject_id?: string }).subject_id).trim() : null,
        rawStaffId: (cmd.session as { staff_id?: string }).staff_id ? String((cmd.session as { staff_id?: string }).staff_id) : null,
      });

      if (!assignmentId) return fail("Could not determine teaching assignment for this batch.", 400);
      const { practice_entries, ...session } = cmd.session;
      const { topics = [], subtopics = [], in_progress_subtopics = [], roster } = cmd;
      const sessionPayload = {
        ...session,
        staff_assignment_id: assignmentId,
        subject_id: resolvedSubjectId || cmd.session.subject_id || null,
        duration_minutes: cmd.session.duration_minutes || 45
      };
      const { data, error } = await client.rpc(practice_entries ? "record_class_session_with_practice" : "record_class_session", {
        p_session: sessionPayload,
        p_topics: topics,
        p_subtopics: subtopics,
        p_roster: roster,
        p_in_progress_subtopics: in_progress_subtopics,
        ...(practice_entries ? { p_practice_entries: practice_entries } : {}),
      });
      if (practice_entries && error?.code === "PGRST202") return fail("Chapter Practice Mode requires the latest database migration.", 503);
      if (error) return databaseError(error);

      if (session.status === "completed" && typeof data === "string" &&
          (topics.length || subtopics.length || practice_entries?.length)) {
        const { error: reminderError } = await service.rpc("send_chapter_practice_reminders", {
          p_run_at: new Date().toISOString(),
          p_session_id: data,
        });
        if (reminderError) {
          console.warn("Chapter practice reminders will retry on the scheduled run:", reminderError.code);
        }
      }
      return NextResponse.json({ id: data });
    }
    if (cmd.operation === "work-topics") {
      const { data, error } = await client.rpc("save_work_topics", { p_kind: cmd.kind, p_parent: cmd.parent, p_topics: cmd.topics, p_questions: cmd.questions });
      return error ? databaseError(error) : NextResponse.json({ saved: data === true });
    }
    if (cmd.operation === "roster") {
      const marks = cmd.kind === "marks";
      const selected = marks ? scoreStatuses : workStatuses;
      if (cmd.rows.some(row => !(selected as readonly string[]).includes(row.status) || (marks && (row.status === "evaluated") !== (row.marks !== null)))) return fail("Check the status and marks for each student.");
      if (!admin) {
        const service = serviceDb();
        const userStaffId = (user as { staff_id?: string | null }).staff_id ?? null;
        const { data: parentRow } = await service
          .from(marks ? "assessments" : "assignments")
          .select("staff_assignment_id")
          .eq("id", cmd.parent)
          .eq("institution_id", institution_id)
          .maybeSingle();
        if (!parentRow) return fail("Target record not found.", 404);
        const allowed = await isStaffAuthorizedForSubject(
          service,
          institution_id,
          userStaffId,
          null,
          parentRow.staff_assignment_id ? String(parentRow.staff_assignment_id) : null
        );
        if (!allowed) return fail("You can only upload marks for your assigned subjects.", 403);
      }
      if (marks) {
        const { error } = await client.rpc("save_assessment_roster", { p_parent: cmd.parent, p_rows: cmd.rows, p_draft: cmd.draft });
        return error ? databaseError(error) : NextResponse.json({ count: cmd.rows.length });
      }

      const service = serviceDb();
      const { data: assignmentRow } = await service
        .from("assignments")
        .select("staff_assignment_id, assigned_on")
        .eq("id", cmd.parent)
        .eq("institution_id", institution_id)
        .maybeSingle();
      let rowsToSave = cmd.rows;
      if (assignmentRow?.staff_assignment_id && assignmentRow.assigned_on) {
        const { data: teachingRow } = await service
          .from("staff_assignments")
          .select("batch_id")
          .eq("id", assignmentRow.staff_assignment_id)
          .maybeSingle();
        if (teachingRow?.batch_id) {
          const { data: enrollments } = await service
            .from("student_enrollments")
            .select("student_id, starts_on, ends_on")
            .eq("batch_id", teachingRow.batch_id);
          const assignedDay = String(assignmentRow.assigned_on).slice(0, 10);
          const eligibleIds = new Set(
            (enrollments ?? [])
              .filter(e => String(e.starts_on) <= assignedDay && (!e.ends_on || String(e.ends_on) >= assignedDay))
              .map(e => String(e.student_id))
          );
          rowsToSave = cmd.rows.filter(r => eligibleIds.has(String(r.student_id)));
          if (rowsToSave.length === 0) {
            return fail("No selected students were enrolled in this batch on the assignment date.");
          }
        }
      }
      const { error } = await client
        .from("assignment_submissions")
        .upsert(
          rowsToSave.map(({ student_id, status, marks, feedback }) => ({
            student_id,
            status,
            marks,
            feedback,
            assignment_id: cmd.parent,
            institution_id,
          })),
          { onConflict: "assignment_id,student_id" }
        );
      return error ? databaseError(error) : NextResponse.json({ count: rowsToSave.length });
    }
    if (cmd.operation === "delete-batch") {
      if (!admin) return fail("Administrator access is required.", 403);
      const service = serviceDb();
      const err = await cascadeDeleteStaffAssignments(service, cmd.ids, institution_id);
      return err ? databaseError(err) : NextResponse.json({ deleted: cmd.ids.length });
    }
    if (cmd.operation === "delete") {
      const isStaffDelete = cmd.module === "class-sessions" || cmd.module === "attendance" || cmd.module === "assignments" || cmd.module === "student-observations";
      if (!admin && !isStaffDelete) return fail("This operation requires administrator approval.", 403);
      const module = modules[cmd.module];
      if (!module) return fail("Invalid module.", 400);
      const service = serviceDb();

      if (cmd.module === "student-observations") {
        const { data: obsRow } = await service
          .from("student_observations")
          .select("id, staff_id, session_id")
          .eq("id", cmd.id)
          .eq("institution_id", institution_id)
          .maybeSingle();
        if (!obsRow) return fail("Observation record not found.", 404);
        if (!admin && obsRow.staff_id && user.staff_id && obsRow.staff_id !== user.staff_id) {
          return fail("You can only delete observations you recorded.", 403);
        }
        const { error } = await service.from("student_observations").delete().eq("id", cmd.id).eq("institution_id", institution_id);
        return error ? databaseError(error) : NextResponse.json({ deleted: true });
      }

      if (cmd.module === "teaching-assignments") {
        const err = await cascadeDeleteStaffAssignments(service, [cmd.id], institution_id);
        return err ? databaseError(err) : NextResponse.json({ deleted: true });
      }

      if (cmd.module === "assignments") {
        const { data: workRow } = await service
          .from("assignments")
          .select("id, staff_assignment_id, institution_id")
          .eq("id", cmd.id)
          .eq("institution_id", institution_id)
          .maybeSingle();

        if (!workRow) return fail("Assignment record not found.", 404);

        if (!admin && user.staff_id && workRow.staff_assignment_id) {
          const { data: asgn } = await service
            .from("staff_assignments")
            .select("staff_id")
            .eq("id", workRow.staff_assignment_id)
            .maybeSingle();
          if (asgn && asgn.staff_id && asgn.staff_id !== user.staff_id) {
            return fail("You can only delete assignments you created.", 403);
          }
        }

        await service.from("assignment_submissions").delete().eq("assignment_id", cmd.id).eq("institution_id", institution_id);
        await service.from("assignment_topics").delete().eq("assignment_id", cmd.id).eq("institution_id", institution_id);
        const { error } = await service.from("assignments").delete().eq("id", cmd.id).eq("institution_id", institution_id);
        return error ? databaseError(error) : NextResponse.json({ deleted: true });
      }

      if (cmd.module === "class-sessions") {
        if (!admin && user.staff_id) {
          const { data: sessionData } = await service
            .from("class_sessions")
            .select("id, staff_assignment_id, institution_id")
            .eq("id", cmd.id)
            .eq("institution_id", institution_id)
            .maybeSingle();

          if (!sessionData) return fail("Session record not found.", 404);

          if (sessionData.staff_assignment_id) {
            const { data: asgn } = await service
              .from("staff_assignments")
              .select("staff_id")
              .eq("id", sessionData.staff_assignment_id)
              .maybeSingle();
            if (asgn && asgn.staff_id && asgn.staff_id !== user.staff_id) {
              return fail("You can only delete attendance sessions you conducted.", 403);
            }
          }
        }

        // Cascade delete all child attendance and topic records
        await service.from("attendance_records").delete().eq("session_id", cmd.id);
        await service.from("student_observations").delete().eq("session_id", cmd.id);
        await service.from("session_topics").delete().eq("session_id", cmd.id);
        await service.from("session_subtopics").delete().eq("session_id", cmd.id);
        const { error } = await service.from("class_sessions").delete().eq("id", cmd.id).eq("institution_id", institution_id);
        return error ? databaseError(error) : NextResponse.json({ deleted: true });
      }

      if (cmd.module === "attendance") {
        const { error } = await service.from("attendance_records").delete().eq("id", cmd.id);
        return error ? databaseError(error) : NextResponse.json({ deleted: true });
      }

      if (cmd.module === "curricula") {
        const result = await getPool().query(
          `DELETE FROM public.syllabi s
           WHERE s.id = $1 AND s.institution_id = $2
             AND NOT EXISTS (SELECT 1 FROM public.chapters c WHERE c.syllabus_id = s.id)
             AND NOT EXISTS (
               SELECT 1 FROM public.staff_assignments a JOIN public.batches b ON b.id = a.batch_id
               WHERE a.institution_id = s.institution_id AND a.active AND a.subject_id = s.subject_id
                 AND b.class_id = s.class_id AND b.academic_year_id = s.academic_year_id
             )`,
          [cmd.id, institution_id],
        );
        if (!result.rowCount) return fail("Refresh the syllabus and check for chapters or active teaching assignments.", 409);
        return NextResponse.json({ deleted: true });
      }
      if (cmd.module === "chapters") {
        const { data: topics } = await service.from("topics").select("id").eq("chapter_id", cmd.id).eq("institution_id", institution_id);
        if (topics && topics.length > 0) {
          const topicIds = topics.map((t: { id: string }) => t.id);
          await service.from("subtopics").delete().in("topic_id", topicIds).eq("institution_id", institution_id);
          await service.from("topics").delete().eq("chapter_id", cmd.id).eq("institution_id", institution_id);
        }
      } else if (cmd.module === "topics") {
        await service.from("subtopics").delete().eq("topic_id", cmd.id).eq("institution_id", institution_id);
      } else if (cmd.module === "staff") {
        const { data: staffProfiles } = await service.from("profiles").select("id, user_id").eq("staff_id", cmd.id).eq("institution_id", institution_id);
        if (staffProfiles && staffProfiles.length > 0) {
          const profileIds = staffProfiles.map((p: { id: string }) => p.id);
          await service.from("user_roles").delete().in("profile_id", profileIds).eq("institution_id", institution_id);
          await service.from("profiles").delete().in("id", profileIds).eq("institution_id", institution_id);
          for (const p of staffProfiles) {
            if (p.user_id) {
              try { await service.auth.admin.deleteUser(p.user_id); } catch { /* ignore if already deleted */ }
            }
          }
        }
        await service.from("staff_contact_preferences").delete().eq("staff_id", cmd.id).eq("institution_id", institution_id);
        const { data: assignments } = await service.from("staff_assignments").select("id").eq("staff_id", cmd.id).eq("institution_id", institution_id);
        if (assignments && assignments.length > 0) {
          const asgnIds = assignments.map((a: { id: string }) => a.id);
          const asgnErr = await cascadeDeleteStaffAssignments(service, asgnIds, institution_id);
          if (asgnErr) return databaseError(asgnErr);
        }
        await service.from("academic_interventions").delete().eq("staff_id", cmd.id).eq("institution_id", institution_id);
        await service.from("communication_recipients").delete().eq("staff_id", cmd.id).eq("institution_id", institution_id);
        await service.from("generated_reports").delete().eq("staff_id", cmd.id).eq("institution_id", institution_id);
      } else if (cmd.module === "batches") {
        try {
          await deleteBatchCascade(getPool(), { institutionId: institution_id, batchId: cmd.id });
          return NextResponse.json({ deleted: true });
        } catch (err) {
          if (err instanceof RecordDeleteError) return fail(err.message, err.status);
          throw err;
        }
      } else if (cmd.module === "students") {
        try {
          await deleteStudentCascade(getPool(), { institutionId: institution_id, studentId: cmd.id });
          return NextResponse.json({ deleted: true });
        } catch (err) {
          if (err instanceof RecordDeleteError) return fail(err.message, err.status);
          throw err;
        }
      }
      const { error } = await service.from(module.table).delete().eq("id", cmd.id).eq("institution_id", institution_id);
      return error ? databaseError(error) : NextResponse.json({ deleted: true });
    }
    if (cmd.operation === "promote") {
      if (!admin) return fail("Administrator access is required.", 403);
      const service = serviceDb();
      let targetYearId = cmd.academic_year_id ? String(cmd.academic_year_id) : null;

      // If a new academic year name was provided and no existing id
      if (!targetYearId && cmd.new_academic_year_name?.trim()) {
        const yearName = cmd.new_academic_year_name.trim();
        const { data: existingYear } = await service
          .from("academic_years")
          .select("id")
          .eq("institution_id", institution_id)
          .eq("name", yearName)
          .maybeSingle();

        if (existingYear) {
          targetYearId = existingYear.id;
        } else {
          // Create new academic year
          const newYearId = crypto.randomUUID();
          const startsOn = new Date().toISOString().slice(0, 10);
          const nextYearDate = new Date();
          nextYearDate.setFullYear(nextYearDate.getFullYear() + 1);
          const endsOn = nextYearDate.toISOString().slice(0, 10);

          const { error: yearErr } = await service
            .from("academic_years")
            .insert({
              id: newYearId,
              institution_id,
              name: yearName,
              starts_on: startsOn,
              ends_on: endsOn
            });
          if (yearErr) return databaseError(yearErr);
          targetYearId = newYearId;
        }
      }

      // If still no academic year id, fallback to current or latest
      if (!targetYearId) {
        const { data: latestYear } = await service
          .from("academic_years")
          .select("id")
          .eq("institution_id", institution_id)
          .order("starts_on", { ascending: false })
          .limit(1)
          .maybeSingle();
        targetYearId = latestYear?.id ?? null;
      }

      // Pre-cache batches for the institution
      const { data: allBatches } = await service
        .from("batches")
        .select("id, class_id, name, academic_year_id, is_class_roster")
        .eq("institution_id", institution_id);

      const batchMap = new Map<string, string>(); // key: `${class_id}:${name}` -> batch.id
      if (allBatches) {
        for (const b of allBatches) {
          if (b.academic_year_id !== targetYearId || b.is_class_roster) continue;
          batchMap.set(`${b.class_id}:${String(b.name).trim().toUpperCase()}`, b.id);
        }
      }

      const graduateIds: string[] = [];
      const promoteByBatch = new Map<string, string[]>();
      let retainedCount = 0;

      for (const item of cmd.promotions) {
        if (item.action === "retain") {
          retainedCount++;
          continue;
        }
        if (item.action === "graduate") {
          graduateIds.push(item.student_id);
          continue;
        }
        if (item.action === "promote") {
          let targetBatchId = item.target_batch_id ? String(item.target_batch_id) : null;
          if (item.target_class_id && ((!targetBatchId && !item.target_batch_name) ||
            allBatches?.some(b => b.id === targetBatchId && b.is_class_roster))) {
            targetBatchId = allBatches?.find(b => b.is_class_roster && b.class_id === item.target_class_id
              && b.academic_year_id === targetYearId)?.id ?? null;
            if (!targetBatchId) return fail("Set up an academic year for the target class.");
          }
          if (!targetBatchId && item.target_class_id) {
            const batchName = (item.target_batch_name?.trim() || "A").toUpperCase();
            const key = `${item.target_class_id}:${batchName}`;
            if (batchMap.has(key)) {
              targetBatchId = batchMap.get(key)!;
            } else {
              const newBatchId = crypto.randomUUID();
              const { error: batchErr } = await service
                .from("batches")
                .insert({
                  id: newBatchId,
                  institution_id,
                  class_id: item.target_class_id,
                  academic_year_id: targetYearId,
                  name: batchName,
                });
              if (batchErr) return databaseError(batchErr);
              batchMap.set(key, newBatchId);
              targetBatchId = newBatchId;
            }
          }
          if (!targetBatchId) {
            return fail("Target batch could not be resolved for student promotion.");
          }
          const group = promoteByBatch.get(targetBatchId) ?? [];
          group.push(item.student_id);
          promoteByBatch.set(targetBatchId, group);
        }
      }

      // Execute bulk updates per outcome/batch instead of N+1 sequential per-student updates
      if (graduateIds.length > 0) {
        const { error: gradErr } = await service
          .from("students")
          .update({ academic_status: "graduated", active: false })
          .in("id", graduateIds)
          .eq("institution_id", institution_id);
        if (gradErr) return databaseError(gradErr);
      }

      let promotedCount = 0;
      for (const [targetBatchId, studentIds] of promoteByBatch.entries()) {
        const { error: promoErr } = await service
          .from("students")
          .update({
            batch_id: targetBatchId,
            class_id: null,
            academic_status: "enrolled",
            active: true,
          })
          .in("id", studentIds)
          .eq("institution_id", institution_id);
        if (promoErr) return databaseError(promoErr);
        promotedCount += studentIds.length;
      }
      const graduatedCount = graduateIds.length;

      return NextResponse.json({
        success: true,
        promoted: promotedCount,
        graduated: graduatedCount,
        retained: retainedCount,
        total: promotedCount + graduatedCount + retainedCount
      });
    }
    if (cmd.operation === "purge-academic-year") {
      if (!admin) return fail("Administrator access is required.", 403);
      try {
        const result = await purgeAcademicYearData(getPool(), {
          institutionId: institution_id,
          academicYearId: cmd.academicYearId,
          confirmYearName: cmd.confirmYearName,
        });
        return NextResponse.json({ success: true, ...result });
      } catch (err) {
        if (err instanceof AcademicYearPurgeError) {
          return fail(err.message, err.status);
        }
        throw err;
      }
    }
    if (cmd.operation === "assign-batch-students") {
      if (!admin) return fail("Administrator access is required.", 403);
      const service = serviceDb();
      const { data: batchRow, error: batchLookupErr } = await service
        .from("batches")
        .select("id")
        .eq("id", cmd.batchId)
        .eq("institution_id", institution_id)
        .maybeSingle();
      if (batchLookupErr) return databaseError(batchLookupErr);
      if (!batchRow) return fail("Selected batch was not found.", 404);

      const uniqueStudentIds = [...new Set(cmd.studentIds)];
      const { data: updatedRows, error: assignErr } = await service
        .from("students")
        .update({
          batch_id: cmd.batchId,
          class_id: null,
          academic_status: "enrolled",
          active: true,
        })
        .in("id", uniqueStudentIds)
        .eq("institution_id", institution_id)
        .select("id");
      if (assignErr) return databaseError(assignErr);
      if (!updatedRows?.length) return fail("No matching students were found in this institution.", 404);

      return NextResponse.json({
        success: true,
        batchId: cmd.batchId,
        count: updatedRows.length,
      });
    }
    if (cmd.operation === "import-syllabus") {
      if (!admin) return fail("Administrator access is required.", 403);
      try {
        const result = await importSyllabusHierarchy(getPool(), {
          institutionId: institution_id,
          syllabusId: cmd.syllabusId,
          rows: cmd.rows,
        });
        return NextResponse.json({ success: true, ...result });
      } catch (err) {
        if (err instanceof SyllabusImportError) {
          return fail(err.message, err.status);
        }
        throw err;
      }
    }
    if (!admin) return fail("Administrator access is required.", 403);
    const { data: staff } = await client.from("staff").select("id,email,name,active").eq("id", cmd.id).eq("institution_id", institution_id).maybeSingle();
    if (!staff?.email || !staff.active) return fail("Select an active staff member with an email address.");
    const service = serviceDb();

    // Generate a readable, secure temporary password
    const chars = "abcdefghjkmnpqrstuvwxyz";
    const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const nums = "23456789";
    const syms = "@#$%!";
    const r = (set: string) => set[Math.floor(Math.random() * set.length)];
    const tempPassword = `K2@${r(uppers)}${r(chars)}${r(chars)}${r(nums)}${r(nums)}${r(nums)}${r(nums)}${r(syms)}`;

    let targetUserId: string;
    const existingAccount = await staffAuthAccount(staff.email);
    if (existingAccount) {
      targetUserId = existingAccount.id;
      const { error: updateError } = await service.auth.admin.updateUserById(targetUserId, {
        password: tempPassword,
        email_confirm: true,
        user_metadata: { must_change_password: true, staff_id: staff.id, name: staff.name }
      });
      if (updateError) return fail(updateError.message || "Failed to update staff credentials.", 502);
    } else {
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email: staff.email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { must_change_password: true, staff_id: staff.id, name: staff.name }
      });
      if (createError || !created?.user) {
        return fail(createError?.message || "Failed to create staff login account.", 502);
      }
      targetUserId = created.user.id;
    }

    const { data: existingProfile } = await service.from("profiles").select("id, user_id").eq("staff_id", staff.id).eq("institution_id", institution_id).maybeSingle();
    if (!existingProfile) {
      const { error: linkError } = await service.rpc("link_invited_staff", {
        p_institution: institution_id,
        p_staff: staff.id,
        p_user: targetUserId,
        p_name: staff.name
      });
      if (linkError) return fail("Could not link staff profile to institutional account.", 502);
    } else if (existingProfile.user_id !== targetUserId) {
      await service.from("profiles").update({ user_id: targetUserId }).eq("id", existingProfile.id);
      const { data: roleRow } = await service.from("user_roles").select("id").eq("profile_id", existingProfile.id).eq("institution_id", institution_id).maybeSingle();
      if (!roleRow) {
        await service.from("user_roles").insert({ profile_id: existingProfile.id, institution_id, role: "staff" });
      }
    }

    return NextResponse.json({
      id: staff.id,
      email: staff.email,
      name: staff.name,
      temporaryPassword: tempPassword,
      mustChangePassword: true
    });
  } catch (error) {
    return fail(error instanceof Error && ["save", "import"].includes(cmd.operation) ? error.message : "This operation could not be completed. Check institutional configuration.");
  }
}

