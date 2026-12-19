import { z } from "zod";
import type { PgPoolLike } from "./academic-year-purge";

export const adminAccountUpdateSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password.").max(256),
    newEmail: z
      .string()
      .trim()
      .max(254)
      .optional()
      .transform(v => (v ? v.toLowerCase() : ""))
      .refine(v => !v || z.email().safeParse(v).success, {
        message: "Enter a valid email address.",
      }),
    newPassword: z.string().max(256).optional(),
    confirmPassword: z.string().max(256).optional(),
  })
  .superRefine((val, ctx) => {
    const hasEmail = Boolean(val.newEmail);
    const hasPassword = Boolean(val.newPassword);
    if (!hasEmail && !hasPassword) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a new email address or a new password.",
      });
    }
    if (hasPassword && val.newPassword!.length < 10) {
      ctx.addIssue({
        code: "custom",
        path: ["newPassword"],
        message: "Use at least 10 characters for your new password.",
      });
    }
    if (hasPassword && val.confirmPassword !== undefined && val.confirmPassword !== val.newPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "New password and confirmation do not match.",
      });
    }
  });

export type AdminAccountUpdateInput = z.infer<typeof adminAccountUpdateSchema>;

export class AdminAccountError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface UpdateAdminCredentialsDeps {
  pool: PgPoolLike;
  userId: string;
  institutionId: string;
  currentPassword: string;
  newEmail?: string;
  newPassword?: string;
  verifyPassword: (password: string, storedHash: string | null | undefined) => boolean;
  hashPassword: (password: string) => string;
}

export interface UpdateAdminCredentialsResult {
  email: string;
  userMetadata: Record<string, unknown>;
  emailChanged: boolean;
  passwordChanged: boolean;
}

export async function updateAdminCredentials({
  pool,
  userId,
  institutionId,
  currentPassword,
  newEmail,
  newPassword,
  verifyPassword,
  hashPassword,
}: UpdateAdminCredentialsDeps): Promise<UpdateAdminCredentialsResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const userRes = await client.query(
      `SELECT id, email, password_hash, user_metadata
       FROM auth.users
       WHERE id = $1
       FOR UPDATE`,
      [userId],
    );

    const userRow = userRes.rows[0] as
      | {
          id: string;
          email: string;
          password_hash?: string | null;
          user_metadata?: Record<string, unknown> | null;
        }
      | undefined;

    if (!userRow) {
      throw new AdminAccountError("Administrator account was not found.", 404);
    }

    if (!verifyPassword(currentPassword, userRow.password_hash)) {
      throw new AdminAccountError("Current password is incorrect.", 400);
    }

    const currentEmail = String(userRow.email ?? "").trim().toLowerCase();
    const trimmedNewEmail = (newEmail ?? "").trim().toLowerCase();
    const emailChanged = Boolean(trimmedNewEmail && trimmedNewEmail !== currentEmail);
    const passwordChanged = Boolean(newPassword);

    if (!emailChanged && !passwordChanged) {
      throw new AdminAccountError("Enter a different email address or a new password.", 400);
    }

    if (emailChanged) {
      const dupRes = await client.query(
        `SELECT id FROM auth.users WHERE lower(email) = lower($1) AND id <> $2 LIMIT 1`,
        [trimmedNewEmail, userId],
      );
      if (dupRes.rows[0]) {
        throw new AdminAccountError("That email address is already in use by another account.", 409);
      }
    }

    const targetEmail = emailChanged ? trimmedNewEmail : userRow.email;
    if (emailChanged && passwordChanged) {
      await client.query(
        `UPDATE auth.users
         SET email = $1,
             password_hash = $2,
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             updated_at = now()
         WHERE id = $3`,
        [targetEmail, hashPassword(newPassword!), userId],
      );
    } else if (emailChanged) {
      await client.query(
        `UPDATE auth.users
         SET email = $1,
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             updated_at = now()
         WHERE id = $2`,
        [targetEmail, userId],
      );
    } else {
      await client.query(
        `UPDATE auth.users
         SET password_hash = $1,
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             updated_at = now()
         WHERE id = $2`,
        [hashPassword(newPassword!), userId],
      );
    }

    if (emailChanged) {
      await client.query(
        `UPDATE public.staff s
         SET email = $1
         FROM public.profiles p
         WHERE p.staff_id = s.id
           AND p.user_id = $2
           AND p.institution_id = $3`,
        [targetEmail, userId, institutionId],
      );
    }

    await client.query("COMMIT");

    return {
      email: targetEmail,
      userMetadata: (userRow.user_metadata ?? {}) as Record<string, unknown>,
      emailChanged,
      passwordChanged,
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
