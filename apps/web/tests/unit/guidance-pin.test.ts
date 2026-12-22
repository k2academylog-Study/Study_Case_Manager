import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import {
  changeGuidancePin,
  DEFAULT_GUIDANCE_PIN,
  GuidancePinError,
  guidancePinChangeSchema,
  guidancePinVerifySchema,
  sanitizePinInput,
  verifyGuidancePin,
  type PinQueryPool,
} from "../../lib/guidance-pin";

function testHash(pin: string): string {
  const salt = crypto.randomBytes(8).toString("hex");
  const digest = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${digest}`;
}

function testVerify(pin: string, hash: string | null | undefined): boolean {
  if (!hash?.startsWith("scrypt$")) return false;
  const [, salt, digest] = hash.split("$");
  if (!salt || !digest) return false;
  return crypto.scryptSync(pin, salt, 32).toString("hex") === digest;
}

function createFakePool(initialHash?: string): PinQueryPool & { storedHash: string | null } {
  const state = { storedHash: initialHash ?? null };
  return {
    get storedHash() {
      return state.storedHash;
    },
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      if (sql.includes("CREATE TABLE IF NOT EXISTS")) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (sql.includes("SELECT pin_hash FROM public.admin_guidance_pins")) {
        return {
          rows: (state.storedHash ? [{ pin_hash: state.storedHash }] : []) as T[],
          rowCount: state.storedHash ? 1 : 0,
        };
      }
      if (sql.includes("INSERT INTO public.admin_guidance_pins")) {
        state.storedHash = String(params?.[1] ?? "");
        return { rows: [] as T[], rowCount: 1 };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

describe("admin guidance report PIN", () => {
  it("strips non-digit characters and rejects letters or short PINs", () => {
    expect(sanitizePinInput("ab02c35!")).toBe("0235");
    expect(sanitizePinInput("1234567890")).toBe("12345678");

    expect(guidancePinVerifySchema.safeParse({ action: "verify", pin: "abcd" }).success).toBe(false);
    expect(guidancePinVerifySchema.safeParse({ action: "verify", pin: "023" }).success).toBe(false);
    expect(guidancePinVerifySchema.safeParse({ action: "verify", pin: DEFAULT_GUIDANCE_PIN }).success).toBe(true);

    expect(
      guidancePinChangeSchema.safeParse({
        action: "change",
        currentPin: "0235",
        newPin: "12a4",
        confirmPin: "12a4",
      }).success,
    ).toBe(false);
  });

  it("defaults to 0235 when no custom PIN is stored", async () => {
    const pool = createFakePool();
    await expect(
      verifyGuidancePin({
        pool,
        institutionId: "00000000-0000-4000-8000-000000000001",
        pin: "0235",
        verifyPassword: testVerify,
      }),
    ).resolves.toBe(true);

    await expect(
      verifyGuidancePin({
        pool,
        institutionId: "00000000-0000-4000-8000-000000000001",
        pin: "9999",
        verifyPassword: testVerify,
      }),
    ).resolves.toBe(false);
  });

  it("requires valid current PIN before changing and switches active PIN", async () => {
    const pool = createFakePool();

    await expect(
      changeGuidancePin({
        pool,
        institutionId: "00000000-0000-4000-8000-000000000001",
        userId: "00000000-0000-4000-8000-000000000010",
        currentPin: "9999",
        newPin: "4567",
        confirmPin: "4567",
        verifyPassword: testVerify,
        hashPassword: testHash,
      }),
    ).rejects.toThrowError(GuidancePinError);
    expect(pool.storedHash).toBeNull();

    await changeGuidancePin({
      pool,
      institutionId: "00000000-0000-4000-8000-000000000001",
      userId: "00000000-0000-4000-8000-000000000010",
      currentPin: "0235",
      newPin: "4567",
      confirmPin: "4567",
      verifyPassword: testVerify,
      hashPassword: testHash,
    });
    expect(pool.storedHash).toMatch(/^scrypt\$/);

    await expect(
      verifyGuidancePin({
        pool,
        institutionId: "00000000-0000-4000-8000-000000000001",
        pin: "0235",
        verifyPassword: testVerify,
      }),
    ).resolves.toBe(false);
    await expect(
      verifyGuidancePin({
        pool,
        institutionId: "00000000-0000-4000-8000-000000000001",
        pin: "4567",
        verifyPassword: testVerify,
      }),
    ).resolves.toBe(true);
  });
});
