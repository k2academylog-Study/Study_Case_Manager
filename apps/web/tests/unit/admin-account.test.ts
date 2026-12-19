import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AdminAccountError,
  adminAccountUpdateSchema,
  updateAdminCredentials,
} from "../../lib/admin-account";
import type { PgPoolLike } from "../../lib/academic-year-purge";

function testHash(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function testVerify(password: string, storedHash: string | null | undefined) {
  if (!storedHash || !storedHash.startsWith("scrypt$")) return false;
  const [, salt, hexDigest] = storedHash.split("$");
  if (!salt || !hexDigest) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexDigest, "hex");
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

describe("admin account email & password update", () => {
  it("validates required current password, change presence, password length, and confirmation", () => {
    expect(
      adminAccountUpdateSchema.safeParse({ currentPassword: "old-password", newEmail: "admin@new.edu" }).success,
    ).toBe(true);

    expect(
      adminAccountUpdateSchema.safeParse({
        currentPassword: "old-password",
        newPassword: "StrongNewPassword!1",
        confirmPassword: "StrongNewPassword!1",
      }).success,
    ).toBe(true);

    expect(
      adminAccountUpdateSchema.safeParse({ currentPassword: "old-password" }).success,
    ).toBe(false);

    expect(
      adminAccountUpdateSchema.safeParse({ currentPassword: "old-password", newPassword: "short" }).success,
    ).toBe(false);

    expect(
      adminAccountUpdateSchema.safeParse({
        currentPassword: "old-password",
        newPassword: "StrongNewPassword!1",
        confirmPassword: "DifferentPassword!2",
      }).success,
    ).toBe(false);
  });

  it("rejects wrong current password and rolls back without issuing UPDATE", async () => {
    const executedSql: string[] = [];
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql.trim());
          if (sql.includes("FROM auth.users")) {
            return {
              rows: [
                {
                  id: "user-1",
                  email: "admin@k2.edu",
                  password_hash: testHash("CorrectPassword!1"),
                  user_metadata: {},
                },
              ],
            };
          }
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    await expect(
      updateAdminCredentials({
        pool,
        userId: "user-1",
        institutionId: "inst-1",
        currentPassword: "WrongPassword!",
        newEmail: "new@k2.edu",
        verifyPassword: testVerify,
        hashPassword: testHash,
      }),
    ).rejects.toThrow(AdminAccountError);

    expect(executedSql.some(sql => sql.startsWith("UPDATE "))).toBe(false);
    expect(executedSql).toContain("ROLLBACK");
  });

  it("rejects duplicate email with 409 and rolls back", async () => {
    const executedSql: string[] = [];
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string) => {
          executedSql.push(sql.trim());
          if (sql.includes("FOR UPDATE")) {
            return {
              rows: [
                {
                  id: "user-1",
                  email: "admin@k2.edu",
                  password_hash: testHash("CorrectPassword!1"),
                  user_metadata: {},
                },
              ],
            };
          }
          if (sql.includes("id <> $2")) {
            return { rows: [{ id: "other-user" }] };
          }
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    await expect(
      updateAdminCredentials({
        pool,
        userId: "user-1",
        institutionId: "inst-1",
        currentPassword: "CorrectPassword!1",
        newEmail: "taken@k2.edu",
        verifyPassword: testVerify,
        hashPassword: testHash,
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(executedSql).toContain("ROLLBACK");
  });

  it("updates email and password hash transactionally and syncs linked staff email", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const pool: PgPoolLike = {
      connect: async () => ({
        query: async (sql: string, params?: unknown[]) => {
          calls.push({ sql: sql.trim(), params });
          if (sql.includes("FOR UPDATE")) {
            return {
              rows: [
                {
                  id: "user-1",
                  email: "admin@k2.edu",
                  password_hash: testHash("OldPassword!1"),
                  user_metadata: { name: "Admin" },
                },
              ],
            };
          }
          return { rows: [] };
        },
        release: () => {},
      }),
    };

    const result = await updateAdminCredentials({
      pool,
      userId: "user-1",
      institutionId: "inst-1",
      currentPassword: "OldPassword!1",
      newEmail: "NewAdmin@K2.edu",
      newPassword: "NewStrongPassword!9",
      verifyPassword: testVerify,
      hashPassword: testHash,
    });

    expect(result).toEqual({
      email: "newadmin@k2.edu",
      userMetadata: { name: "Admin" },
      emailChanged: true,
      passwordChanged: true,
    });
    expect(calls[0].sql).toBe("BEGIN");
    expect(calls.at(-1)?.sql).toBe("COMMIT");

    const authUpdate = calls.find(c => c.sql.startsWith("UPDATE auth.users"));
    expect(authUpdate?.params?.[0]).toBe("newadmin@k2.edu");
    expect(testVerify("NewStrongPassword!9", String(authUpdate?.params?.[1]))).toBe(true);

    const staffSync = calls.find(c => c.sql.startsWith("UPDATE public.staff"));
    expect(staffSync?.params?.[0]).toBe("newadmin@k2.edu");
  });
});
