import { z } from "zod";

export interface PinQueryPool {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export const DEFAULT_GUIDANCE_PIN = "0235";
export const DEMO_GUIDANCE_PIN_KEY = "study-case-manager-demo-guidance-pin";
export const GUIDANCE_PIN_REGEX = /^\d{4,8}$/;
const PIN_VALIDATION_MESSAGE = "Enter a 4 to 8 digit numeric PIN (numbers only, no letters).";

export function sanitizePinInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8);
}

export const guidancePinVerifySchema = z.object({
  action: z.literal("verify"),
  pin: z.string().regex(GUIDANCE_PIN_REGEX, PIN_VALIDATION_MESSAGE),
});

export const guidancePinChangeSchema = z
  .object({
    action: z.literal("change"),
    currentPin: z.string().regex(GUIDANCE_PIN_REGEX, PIN_VALIDATION_MESSAGE),
    newPin: z.string().regex(GUIDANCE_PIN_REGEX, PIN_VALIDATION_MESSAGE),
    confirmPin: z.string().regex(GUIDANCE_PIN_REGEX, PIN_VALIDATION_MESSAGE),
  })
  .superRefine((val, ctx) => {
    if (val.newPin !== val.confirmPin) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPin"],
        message: "New PIN and confirmation PIN do not match.",
      });
    }
    if (val.newPin === val.currentPin) {
      ctx.addIssue({
        code: "custom",
        path: ["newPin"],
        message: "Choose a new PIN that is different from your current PIN.",
      });
    }
  });

export const guidancePinRequestSchema = z.discriminatedUnion("action", [
  guidancePinVerifySchema,
  guidancePinChangeSchema,
]);

export class GuidancePinError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function getDemoGuidancePin(): string {
  if (typeof window === "undefined") return DEFAULT_GUIDANCE_PIN;
  try {
    const saved = window.localStorage.getItem(DEMO_GUIDANCE_PIN_KEY);
    if (saved && GUIDANCE_PIN_REGEX.test(saved)) return saved;
  } catch {}
  return DEFAULT_GUIDANCE_PIN;
}

export function verifyDemoGuidancePin(pin: string): boolean {
  const clean = sanitizePinInput(pin);
  if (!GUIDANCE_PIN_REGEX.test(clean)) return false;
  return clean === getDemoGuidancePin();
}

export function changeDemoGuidancePin(currentPin: string, newPin: string, confirmPin: string): { ok: true } | { ok: false; error: string } {
  const parsed = guidancePinChangeSchema.safeParse({
    action: "change",
    currentPin,
    newPin,
    confirmPin,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? PIN_VALIDATION_MESSAGE };
  }
  if (parsed.data.currentPin !== getDemoGuidancePin()) {
    return { ok: false, error: "Current PIN is incorrect." };
  }
  try {
    window.localStorage.setItem(DEMO_GUIDANCE_PIN_KEY, parsed.data.newPin);
  } catch {}
  return { ok: true };
}

export async function ensureGuidancePinTable(pool: PinQueryPool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.admin_guidance_pins (
      institution_id uuid PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
      pin_hash text NOT NULL,
      updated_by uuid,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

function constantTimeDigitsMatch(expected: string, actual: string): boolean {
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyGuidancePin(deps: {
  pool: PinQueryPool;
  institutionId: string;
  pin: string;
  verifyPassword: (password: string, storedHash: string | null | undefined) => boolean;
}): Promise<boolean> {
  const parsed = guidancePinVerifySchema.safeParse({ action: "verify", pin: deps.pin });
  if (!parsed.success) {
    throw new GuidancePinError(parsed.error.issues[0]?.message ?? PIN_VALIDATION_MESSAGE, 400);
  }

  await ensureGuidancePinTable(deps.pool);
  const res = await deps.pool.query<{ pin_hash: string }>(
    "SELECT pin_hash FROM public.admin_guidance_pins WHERE institution_id = $1 LIMIT 1",
    [deps.institutionId],
  );
  const row = res.rows[0];
  if (!row) {
    return constantTimeDigitsMatch(DEFAULT_GUIDANCE_PIN, parsed.data.pin);
  }
  return deps.verifyPassword(parsed.data.pin, row.pin_hash);
}

export async function changeGuidancePin(deps: {
  pool: PinQueryPool;
  institutionId: string;
  userId: string;
  currentPin: string;
  newPin: string;
  confirmPin: string;
  verifyPassword: (password: string, storedHash: string | null | undefined) => boolean;
  hashPassword: (password: string) => string;
}): Promise<void> {
  const parsed = guidancePinChangeSchema.safeParse({
    action: "change",
    currentPin: deps.currentPin,
    newPin: deps.newPin,
    confirmPin: deps.confirmPin,
  });
  if (!parsed.success) {
    throw new GuidancePinError(parsed.error.issues[0]?.message ?? PIN_VALIDATION_MESSAGE, 400);
  }

  const valid = await verifyGuidancePin({
    pool: deps.pool,
    institutionId: deps.institutionId,
    pin: parsed.data.currentPin,
    verifyPassword: deps.verifyPassword,
  });
  if (!valid) {
    throw new GuidancePinError("Current PIN is incorrect.", 401);
  }

  const nextHash = deps.hashPassword(parsed.data.newPin);
  await deps.pool.query(
    `INSERT INTO public.admin_guidance_pins (institution_id, pin_hash, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (institution_id) DO UPDATE
       SET pin_hash = EXCLUDED.pin_hash,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
    [deps.institutionId, nextHash, deps.userId],
  );
}
