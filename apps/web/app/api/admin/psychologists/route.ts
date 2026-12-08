import { isScmRequestOrigin } from "@/lib/app-origin";
import { scmAbsoluteUrl } from "@/lib/scm-path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { actor, apiAllowed, appUrl, db, serviceDb, staffAuthAccount } from "@/lib/db";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function generateTempPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyz";
  const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const nums = "23456789";
  const syms = "@#$%!";
  const pick = (set: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return set[arr[0] % set.length];
  };
  return `K2@${pick(uppers)}${pick(chars)}${pick(chars)}${pick(uppers)}${pick(nums)}${pick(nums)}${pick(nums)}${pick(nums)}${pick(syms)}`;
}

const saveSchema = z.object({
  operation: z.enum(["create", "update"]),
  psychologist_id: z.uuid().optional(),
  staff_id: z.uuid().optional(),
  name: z.string().trim().min(2).max(200),
  email: z.email().max(254),
  phone: z.string().trim().max(40).nullable().optional(),
  qualification: z.string().trim().min(1).max(250),
  designation: z.string().trim().min(1).max(250),
  joining_date: z.iso.date().nullable().optional(),
  account_status: z.enum(["active", "inactive"]).default("active"),
  assigned_class_ids: z.array(z.uuid()).max(100).default([]),
  assigned_batch_ids: z.array(z.uuid()).max(200).default([]),
  assigned_student_ids: z.array(z.uuid()).max(2000).default([]),
});

const actionSchema = z.discriminatedUnion("operation", [
  saveSchema,
  z.object({
    operation: z.literal("toggle-status"),
    psychologist_id: z.uuid(),
    account_status: z.enum(["active", "inactive"]),
  }),
  z.object({
    operation: z.literal("generate-credentials"),
    psychologist_id: z.uuid(),
  }),
  z.object({
    operation: z.literal("send-recovery"),
    psychologist_id: z.uuid(),
  }),
]);

async function syncAssignments(
  service: ReturnType<typeof serviceDb>,
  institutionId: string,
  psychologistId: string,
  actorUserId: string,
  classIds: string[],
  batchIds: string[],
  studentIds: string[]
) {
  // Deactivate previous scope assignments, then upsert active ones cleanly
  await service
    .from("psychologist_scope_assignments")
    .update({ is_active: false })
    .eq("institution_id", institutionId)
    .eq("psychologist_id", psychologistId);

  const scopeRows: {
    institution_id: string;
    psychologist_id: string;
    class_id: string | null;
    batch_id: string | null;
    assigned_by: string;
    is_active: boolean;
  }[] = [
    ...classIds.map(classId => ({
      institution_id: institutionId,
      psychologist_id: psychologistId,
      class_id: classId,
      batch_id: null,
      assigned_by: actorUserId,
      is_active: true,
    })),
    ...batchIds.map(batchId => ({
      institution_id: institutionId,
      psychologist_id: psychologistId,
      class_id: null,
      batch_id: batchId,
      assigned_by: actorUserId,
      is_active: true,
    })),
  ];

  for (const row of scopeRows) {
    let q = service
      .from("psychologist_scope_assignments")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("psychologist_id", psychologistId);
    q = row.class_id ? q.eq("class_id", row.class_id).is("batch_id", null) : q.eq("batch_id", row.batch_id!).is("class_id", null);
    const { data: existing } = await q.maybeSingle();
    if (existing?.id) {
      await service
        .from("psychologist_scope_assignments")
        .update({ is_active: true, assigned_by: actorUserId, assigned_at: new Date().toISOString() })
        .eq("id", existing.id);
    } else {
      await service.from("psychologist_scope_assignments").insert(row);
    }
  }

  // Deactivate old student assignments and upsert selected individual students
  await service
    .from("psychologist_student_assignments")
    .update({ is_active: false })
    .eq("institution_id", institutionId)
    .eq("psychologist_id", psychologistId);

  for (const sid of studentIds) {
    await service
      .from("psychologist_student_assignments")
      .upsert(
        {
          institution_id: institutionId,
          psychologist_id: psychologistId,
          student_id: sid,
          assigned_by: actorUserId,
          assigned_at: new Date().toISOString(),
          is_active: true,
        },
        { onConflict: "institution_id,psychologist_id,student_id" }
      );
  }
}

export async function POST(request: Request) {
  if (!isScmRequestOrigin(request)) {
    return fail("Invalid request origin.", 403);
  }
  const user = await actor();
  if (!user) return fail("Sign in to continue.", 401);
  if (user.role !== "admin") return fail("Administrator access is required.", 403);
  if (!(await apiAllowed(user.client, "academic"))) {
    return fail("Too many requests. Try again shortly.", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid JSON payload.");
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Check the submitted psychologist fields.");
  }

  const service = serviceDb();
  const institutionId = user.institution_id;
  const cmd = parsed.data;

  try {
    if (cmd.operation === "create") {
      const normalizedEmail = cmd.email.trim().toLowerCase();
      const tempPassword = generateTempPassword();
      const isActive = cmd.account_status === "active";

      // 1. Validate Auth user & existing profile BEFORE creating/updating any staff or password
      const existingAuth = await staffAuthAccount(normalizedEmail);
      let orphanProfileStaffId: string | null = null;
      if (existingAuth) {
        const { data: existingProfileByUser } = await service
          .from("profiles")
          .select("id, institution_id, staff_id, user_roles(role)")
          .eq("user_id", existingAuth.id)
          .maybeSingle();

        if (existingProfileByUser) {
          if (existingProfileByUser.institution_id !== institutionId) {
            return fail("This email belongs to another institution and cannot be reused.", 409);
          }
          const roles = Array.isArray(existingProfileByUser.user_roles)
            ? existingProfileByUser.user_roles
            : [existingProfileByUser.user_roles];
          const currentRole = (roles?.[0] as { role?: string } | undefined)?.role;
          if (currentRole === "admin") {
            return fail("This email already belongs to an administrator account. Use a dedicated email address for the psychologist.", 409);
          }
          if (currentRole === "staff") {
            return fail("This email already belongs to a Teaching Staff account. Use a dedicated email address for the psychologist.", 409);
          }
          if (currentRole === "psychologist") {
            return fail("A psychologist account with this email already exists.", 409);
          }
          orphanProfileStaffId = existingProfileByUser.staff_id ?? null;
        }
      }

      // 2. Check existing email in staff table
      const { data: existingStaff } = await service
        .from("staff")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("email", normalizedEmail)
        .maybeSingle();

      if (existingStaff) {
        const { data: existingPsych } = await service
          .from("psychologist_profiles")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("staff_id", existingStaff.id)
          .maybeSingle();
        if (existingPsych) {
          return fail("A psychologist account with this email already exists.", 409);
        }
        const { data: linkedProfile } = await service
          .from("profiles")
          .select("id, user_id, user_roles(role)")
          .eq("institution_id", institutionId)
          .eq("staff_id", existingStaff.id)
          .maybeSingle();
        if (linkedProfile) {
          const roles = Array.isArray(linkedProfile.user_roles) ? linkedProfile.user_roles : [linkedProfile.user_roles];
          const role = (roles?.[0] as { role?: string } | undefined)?.role;
          if (role === "staff" || role === "admin") {
            return fail("This email already belongs to an active staff/admin profile. Use a dedicated email address for the psychologist.", 409);
          }
        }
      }

      const staffId = existingStaff?.id ?? orphanProfileStaffId ?? crypto.randomUUID();
      if (existingStaff || orphanProfileStaffId) {
        const { error: stErr } = await service
          .from("staff")
          .update({
            name: cmd.name,
            phone: cmd.phone || null,
            qualifications: cmd.qualification,
            joining_date: cmd.joining_date || null,
            employment_status: isActive ? "employed" : "on_leave",
            active: isActive,
          })
          .eq("id", staffId)
          .eq("institution_id", institutionId);
        if (stErr) return fail(stErr.message || "Could not update staff record.", 500);
      } else {
        const { error: stErr } = await service.from("staff").insert({
          id: staffId,
          institution_id: institutionId,
          name: cmd.name,
          email: normalizedEmail,
          phone: cmd.phone || null,
          qualifications: cmd.qualification,
          joining_date: cmd.joining_date || null,
          employment_status: isActive ? "employed" : "on_leave",
          active: isActive,
        });
        if (stErr) return fail(stErr.message || "Could not create staff record.", 500);
      }

      // 3. Create or update Neon Auth user (only safe non-conflicting or brand-new accounts)
      let targetUserId: string;
      if (existingAuth) {
        targetUserId = existingAuth.id;
        const { error: uErr } = await service.auth.admin.updateUserById(targetUserId, {
          password: tempPassword,
          email_confirm: true,
          user_metadata: { must_change_password: true, staff_id: staffId, name: cmd.name, role: "psychologist" },
        });
        if (uErr) return fail(uErr.message || "Failed to update psychologist auth account.", 502);
      } else {
        const { data: createdAuth, error: cErr } = await service.auth.admin.createUser({
          email: normalizedEmail,
          password: tempPassword,
          email_confirm: true,
          user_metadata: { must_change_password: true, staff_id: staffId, name: cmd.name, role: "psychologist" },
        });
        if (cErr || !createdAuth?.user) {
          return fail(cErr?.message || "Failed to create psychologist login account.", 502);
        }
        targetUserId = createdAuth.user.id;
      }

      const { data: psychId, error: linkErr } = await service.rpc("link_invited_psychologist", {
        p_institution: institutionId,
        p_staff: staffId,
        p_user: targetUserId,
        p_name: cmd.name,
        p_qualification: cmd.qualification,
        p_designation: cmd.designation,
        p_account_status: cmd.account_status,
        p_must_change_password: true,
      });

      if (linkErr || !psychId) {
        return fail(linkErr?.message || "Could not link psychologist role and permissions.", 502);
      }

      await syncAssignments(
        service,
        institutionId,
        String(psychId),
        user.userId,
        cmd.assigned_class_ids,
        cmd.assigned_batch_ids,
        cmd.assigned_student_ids
      );

      return NextResponse.json({
        id: psychId,
        staff_id: staffId,
        email: normalizedEmail,
        name: cmd.name,
        temporaryPassword: tempPassword,
        mustChangePassword: true,
      });
    }

    if (cmd.operation === "update") {
      if (!cmd.psychologist_id) return fail("Psychologist ID is required.");
      const { data: psych } = await service
        .from("psychologist_profiles")
        .select("id, staff_id, user_id")
        .eq("id", cmd.psychologist_id)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (!psych) return fail("Psychologist profile not found.", 404);

      const isActive = cmd.account_status === "active";
      await service
        .from("staff")
        .update({
          name: cmd.name,
          phone: cmd.phone || null,
          qualifications: cmd.qualification,
          joining_date: cmd.joining_date || null,
          employment_status: isActive ? "employed" : "on_leave",
          active: isActive,
        })
        .eq("id", psych.staff_id)
        .eq("institution_id", institutionId);

      await service
        .from("profiles")
        .update({ display_name: cmd.name, active: isActive })
        .eq("staff_id", psych.staff_id)
        .eq("institution_id", institutionId);

      await service
        .from("psychologist_profiles")
        .update({
          qualification: cmd.qualification,
          designation: cmd.designation,
          account_status: cmd.account_status,
        })
        .eq("id", psych.id)
        .eq("institution_id", institutionId);

      await syncAssignments(
        service,
        institutionId,
        psych.id,
        user.userId,
        cmd.assigned_class_ids,
        cmd.assigned_batch_ids,
        cmd.assigned_student_ids
      );

      return NextResponse.json({ id: psych.id, saved: true });
    }

    if (cmd.operation === "toggle-status") {
      const { data: psych } = await service
        .from("psychologist_profiles")
        .select("id, staff_id")
        .eq("id", cmd.psychologist_id)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (!psych) return fail("Psychologist profile not found.", 404);

      const isActive = cmd.account_status === "active";
      await service
        .from("psychologist_profiles")
        .update({ account_status: cmd.account_status })
        .eq("id", psych.id)
        .eq("institution_id", institutionId);
      await service
        .from("profiles")
        .update({ active: isActive })
        .eq("staff_id", psych.staff_id)
        .eq("institution_id", institutionId);
      await service
        .from("staff")
        .update({ active: isActive, employment_status: isActive ? "employed" : "on_leave" })
        .eq("id", psych.staff_id)
        .eq("institution_id", institutionId);

      return NextResponse.json({ id: psych.id, account_status: cmd.account_status });
    }

    if (cmd.operation === "generate-credentials") {
      const { data: psych } = await service
        .from("psychologist_profiles")
        .select("id, staff_id, user_id, account_status, qualification, designation")
        .eq("id", cmd.psychologist_id)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (!psych) return fail("Psychologist profile not found.", 404);

      const { data: stf } = await service
        .from("staff")
        .select("name, email, active")
        .eq("id", psych.staff_id)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (!stf?.email || psych.account_status !== "active") {
        return fail("Activate the psychologist account before generating temporary credentials.");
      }

      const tempPassword = generateTempPassword();
      let targetUserId = psych.user_id;
      if (targetUserId) {
        const { error: uErr } = await service.auth.admin.updateUserById(targetUserId, {
          password: tempPassword,
          email_confirm: true,
          user_metadata: { must_change_password: true, staff_id: psych.staff_id, name: stf.name, role: "psychologist" },
        });
        if (uErr) return fail(uErr.message || "Could not reset temporary credentials.", 502);
      } else {
        const { data: created, error: cErr } = await service.auth.admin.createUser({
          email: stf.email,
          password: tempPassword,
          email_confirm: true,
          user_metadata: { must_change_password: true, staff_id: psych.staff_id, name: stf.name, role: "psychologist" },
        });
        if (cErr || !created?.user) return fail(cErr?.message || "Could not create auth account.", 502);
        targetUserId = created.user.id;
      }

      await service.rpc("link_invited_psychologist", {
        p_institution: institutionId,
        p_staff: psych.staff_id,
        p_user: targetUserId,
        p_name: stf.name,
        p_qualification: psych.qualification,
        p_designation: psych.designation,
        p_account_status: psych.account_status,
        p_must_change_password: true,
      });

      return NextResponse.json({
        id: psych.id,
        email: stf.email,
        name: stf.name,
        temporaryPassword: tempPassword,
        mustChangePassword: true,
      });
    }

    // send-recovery
    const { data: psych } = await service
      .from("psychologist_profiles")
      .select("id, staff_id")
      .eq("id", cmd.psychologist_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!psych) return fail("Psychologist profile not found.", 404);

    const { data: stf } = await service
      .from("staff")
      .select("email")
      .eq("id", psych.staff_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!stf?.email) return fail("No email address is registered for this psychologist.");

    const authClient = await db();
    await authClient.auth.resetPasswordForEmail(stf.email, { redirectTo: scmAbsoluteUrl("/auth/confirm", appUrl()) });
    return NextResponse.json({ sent: true, email: stf.email });
  } catch (err) {
    console.error("[api/admin/psychologists]:", err);
    return fail("The psychologist management request could not be completed.", 500);
  }
}
