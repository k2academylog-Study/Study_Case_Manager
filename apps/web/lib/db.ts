import "server-only";
import { scmAbsoluteUrl } from "./scm-path";
import { appOrigin } from "./app-origin";
import crypto from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import type { ActorRole } from "./catalog";
import { signJwt, verifyJwt } from "./auth-jwt";
import { sendPasswordResetEmail } from "./email";
import { execWithContext, NeonDataClient } from "./neon-client";
import { portalCookieName, resolvePortalFromRequestParts, type Portal } from "./portal";

export type { Portal };

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function authSecret(): string {
  return process.env.AUTH_SECRET || "";
}

export function appUrl() {
  return appOrigin();
}

export function configured() {
  return Boolean(process.env.DATABASE_URL && authSecret());
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith("scrypt$")) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function resolvePortal(explicit?: Portal): Promise<Portal | undefined> {
  if (explicit) return explicit;
  try {
    const headerStore = await headers();
    return resolvePortalFromRequestParts({
      headerPortal: headerStore.get("x-scm-portal"),
      referer: headerStore.get("referer"),
    });
  } catch {}
  return undefined;
}

type AuthUserRecord = {
  id: string;
  email: string;
  password_hash?: string | null;
  user_metadata: Record<string, unknown>;
  email_confirmed_at: string | null;
};

async function findAuthUserById(userId: string): Promise<AuthUserRecord | null> {
  const { rows } = await execWithContext<AuthUserRecord>(
    { asService: true },
    "SELECT id, email, user_metadata, email_confirmed_at FROM auth.users WHERE id = $1 LIMIT 1",
    [userId]
  );
  return rows[0] ?? null;
}

async function findAuthUserByEmail(email: string): Promise<AuthUserRecord | null> {
  const { rows } = await execWithContext<AuthUserRecord>(
    { asService: true },
    "SELECT id, email, password_hash, user_metadata, email_confirmed_at FROM auth.users WHERE lower(email) = lower($1) LIMIT 1",
    [email.trim()]
  );
  return rows[0] ?? null;
}

export class NeonSessionClient extends NeonDataClient {
  private readonly cookieName: string;
  private readonly jar: Awaited<ReturnType<typeof cookies>>;
  private activeToken: string | null;
  private activeUserId: string | null;

  constructor(
    jar: Awaited<ReturnType<typeof cookies>>,
    cookieName: string,
    token: string | null,
    userId: string | null
  ) {
    super({ userId });
    this.jar = jar;
    this.cookieName = cookieName;
    this.activeToken = token;
    this.activeUserId = userId;
  }

  private cookieOptions() {
    const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https://");
    return {
      path: "/",
      httpOnly: true,
      sameSite: "lax" as const,
      secure: isSecure,
      maxAge: SESSION_TTL_SECONDS,
    };
  }

  private async issueSession(user: AuthUserRecord) {
    const secret = authSecret();
    if (!secret) throw new Error("AUTH_SECRET is not configured.");
    const token = await signJwt(
      {
        sub: user.id,
        email: user.email,
        role: "authenticated",
        user_metadata: user.user_metadata ?? {},
      },
      secret,
      SESSION_TTL_SECONDS
    );
    this.activeToken = token;
    this.activeUserId = user.id;
    (this.ctx as { userId?: string | null }).userId = user.id;
    try {
      this.jar.set(this.cookieName, token, this.cookieOptions());
    } catch {
      /* Cookie writes are ignored in Server Component read passes. */
    }
    return token;
  }

  auth = {
    getClaims: async (_jwt?: string, options: { allowExpired?: boolean } = {}) => {
      if (!this.activeToken) return { data: null, error: null };
      const claims = await verifyJwt(this.activeToken, authSecret(), options);
      if (!claims) return { data: null, error: { message: "Invalid session token." } };
      return { data: { claims }, error: null };
    },

    getSession: async () => {
      if (!this.activeToken) return { data: { session: null }, error: null };
      const claims = await verifyJwt(this.activeToken, authSecret());
      if (!claims) return { data: { session: null }, error: null };
      return {
        data: {
          session: {
            access_token: this.activeToken,
            user: {
              id: claims.sub,
              email: claims.email ?? "",
              user_metadata: claims.user_metadata ?? {},
            },
          },
        },
        error: null,
      };
    },

    getUser: async () => {
      if (!this.activeToken) {
        return { data: { user: null }, error: { message: "Not authenticated." } };
      }
      const claims = await verifyJwt(this.activeToken, authSecret(), { allowExpired: true });
      if (!claims?.sub) {
        return { data: { user: null }, error: { message: "Invalid session." } };
      }
      const user = await findAuthUserById(claims.sub);
      if (!user) {
        return { data: { user: null }, error: { message: "User not found." } };
      }
      if (claims.exp <= Math.floor(Date.now() / 1000)) {
        await this.issueSession(user);
      }
      return { data: { user }, error: null };
    },

    signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
      const user = await findAuthUserByEmail(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return { data: { user: null, session: null }, error: { message: "Invalid login credentials." } };
      }
      const token = await this.issueSession(user);
      return {
        data: {
          user: {
            id: user.id,
            email: user.email,
            user_metadata: user.user_metadata ?? {},
          },
          session: { access_token: token },
        },
        error: null,
      };
    },

    signOut: async (_options?: { scope?: string }) => {
      this.activeToken = null;
      this.activeUserId = null;
      (this.ctx as { userId?: string | null }).userId = null;
      try {
        this.jar.delete(this.cookieName);
      } catch {}
      return { error: null };
    },

    refreshSession: async () => {
      if (!this.activeUserId) return { data: { session: null }, error: { message: "No active session." } };
      const user = await findAuthUserById(this.activeUserId);
      if (!user) return { data: { session: null }, error: { message: "User not found." } };
      const token = await this.issueSession(user);
      return { data: { session: { access_token: token } }, error: null };
    },

    updateUser: async ({ password }: { password?: string }) => {
      if (!this.activeUserId) return { data: { user: null }, error: { message: "Not authenticated." } };
      if (password) {
        await execWithContext(
          { asService: true },
          "UPDATE auth.users SET password_hash = $1, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() WHERE id = $2",
          [hashPassword(password), this.activeUserId]
        );
      }
      const user = await findAuthUserById(this.activeUserId);
      return { data: { user }, error: null };
    },

    resetPasswordForEmail: async (email: string, options?: { redirectTo?: string }) => {
      const user = await findAuthUserByEmail(email);
      if (!user) return { data: {}, error: null };
      const rawToken = crypto.randomBytes(32).toString("base64url");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      await execWithContext(
        { asService: true },
        "INSERT INTO auth.reset_tokens(user_id, token_hash, token_type, expires_at) VALUES($1, $2, 'recovery', now() + interval '1 hour')",
        [user.id, tokenHash]
      );
      const targetBase = options?.redirectTo || scmAbsoluteUrl("/auth/confirm", appUrl());
      const resetUrl = new URL(targetBase);
      resetUrl.searchParams.set("token_hash", rawToken);
      resetUrl.searchParams.set("type", "recovery");
      await sendPasswordResetEmail({ to: user.email, resetUrl: resetUrl.toString() });
      return { data: {}, error: null };
    },

    verifyOtp: async ({ token_hash, type }: { token_hash: string; type: string }) => {
      const digest = crypto.createHash("sha256").update(token_hash).digest("hex");
      const { rows } = await execWithContext<{ id: string; user_id: string }>(
        { asService: true },
        `SELECT id, user_id FROM auth.reset_tokens
         WHERE token_hash = $1 AND token_type = $2 AND used_at IS NULL AND expires_at > now()
         LIMIT 1`,
        [digest, type]
      );
      const tokenRow = rows[0];
      if (!tokenRow) return { data: null, error: { message: "Invalid or expired recovery token." } };
      await execWithContext({ asService: true }, "UPDATE auth.reset_tokens SET used_at = now() WHERE id = $1", [tokenRow.id]);
      const user = await findAuthUserById(tokenRow.user_id);
      if (!user) return { data: null, error: { message: "Account not found." } };
      await this.issueSession(user);
      return { data: { user }, error: null };
    },
  };
}

export class NeonServiceClient extends NeonDataClient {
  constructor() {
    super({ asService: true });
  }

  auth = {
    admin: {
      createUser: async ({
        email,
        password,
        email_confirm = true,
        user_metadata = {},
      }: {
        email: string;
        password: string;
        email_confirm?: boolean;
        user_metadata?: Record<string, unknown>;
      }) => {
        try {
          const { rows } = await execWithContext<AuthUserRecord>(
            { asService: true },
            `INSERT INTO auth.users(email, password_hash, user_metadata, email_confirmed_at)
             VALUES($1, $2, $3::jsonb, $4)
             RETURNING id, email, user_metadata, email_confirmed_at`,
            [
              email.trim().toLowerCase(),
              hashPassword(password),
              JSON.stringify(user_metadata),
              email_confirm ? new Date().toISOString() : null,
            ]
          );
          return { data: { user: rows[0] }, error: null };
        } catch (err) {
          return {
            data: { user: null },
            error: { message: err instanceof Error ? err.message : "Could not create auth user." },
          };
        }
      },

      updateUserById: async (
        userId: string,
        {
          password,
          email_confirm,
          user_metadata,
        }: {
          password?: string;
          email_confirm?: boolean;
          user_metadata?: Record<string, unknown>;
        }
      ) => {
        try {
          const updates: string[] = ["updated_at = now()"];
          const params: unknown[] = [];
          if (password !== undefined) {
            params.push(hashPassword(password));
            updates.push(`password_hash = $${params.length}`);
          }
          if (email_confirm) {
            updates.push("email_confirmed_at = coalesce(email_confirmed_at, now())");
          }
          if (user_metadata !== undefined) {
            params.push(JSON.stringify(user_metadata));
            updates.push(`user_metadata = $${params.length}::jsonb`);
          }
          params.push(userId);
          const { rows } = await execWithContext<AuthUserRecord>(
            { asService: true },
            `UPDATE auth.users SET ${updates.join(", ")} WHERE id = $${params.length} RETURNING id, email, user_metadata, email_confirmed_at`,
            params
          );
          return { data: { user: rows[0] ?? null }, error: null };
        } catch (err) {
          return {
            data: { user: null },
            error: { message: err instanceof Error ? err.message : "Could not update auth user." },
          };
        }
      },

      deleteUser: async (userId: string) => {
        try {
          await execWithContext({ asService: true }, "DELETE FROM auth.users WHERE id = $1", [userId]);
          return { data: { user: null }, error: null };
        } catch (err) {
          return {
            data: { user: null },
            error: { message: err instanceof Error ? err.message : "Could not delete auth user." },
          };
        }
      },
    },
  };
}

export async function db(portal?: Portal) {
  if (!configured()) throw new Error("Neon database authentication is not configured.");
  const jar = await cookies();
  const resolvedPortal = await resolvePortal(portal);
  const cookieName = portalCookieName(resolvedPortal) || "scm-admin-auth";
  const token = jar.get(cookieName)?.value ?? null;
  const claims = token ? await verifyJwt(token, authSecret(), { allowExpired: true }) : null;
  return new NeonSessionClient(jar, cookieName, token, claims?.sub ?? null);
}

export function serviceDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
  return new NeonServiceClient();
}

export async function staffAuthAccount(email: string) {
  const user = await findAuthUserByEmail(email);
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    email_confirmed_at: user.email_confirmed_at ?? undefined,
  };
}

export const actor = cache(async (portal?: Portal) => {
  if (!configured()) return null;
  const resolvedPortal = await resolvePortal(portal);
  const jar = await cookies();
  const client = await db(resolvedPortal);

  let userId: string | null = null;
  let userMeta: Record<string, unknown> = {};

  const { data: claimsData } = await client.auth.getClaims();
  if (claimsData?.claims?.sub) {
    userId = String(claimsData.claims.sub);
    userMeta = (claimsData.claims.user_metadata as Record<string, unknown>) ?? {};
  }

  if (!userId) {
    const { data: expiredClaims } = await client.auth.getClaims(undefined, { allowExpired: true });
    if (expiredClaims?.claims?.sub) {
      userId = String(expiredClaims.claims.sub);
      userMeta = (expiredClaims.claims.user_metadata as Record<string, unknown>) ?? {};
    }
  }

  if (!userId) return null;

  let membership: {
    institution_id: string;
    role: ActorRole;
    staff_id: string | null;
    display_name: string;
  } | null = null;

  let dbMustChange = false;
  let psychologistId: string | null = null;
  let psychologistActive = true;

  try {
    const service = serviceDb();
    const [actorRpc, profileLookup, pwdLookup, psychLookup] = await Promise.all([
      client.rpc("current_actor").maybeSingle().then(r => r.data).catch(() => null),
      service
        .from("profiles")
        .select("institution_id, staff_id, display_name, active, user_roles(role), staff(active)")
        .eq("user_id", userId)
        .eq("active", true)
        .maybeSingle(),
      service
        .from("profiles")
        .select("must_change_password")
        .eq("user_id", userId)
        .maybeSingle()
        .then(r => r.data)
        .catch(() => null),
      service
        .from("psychologist_profiles")
        .select("id, institution_id, account_status")
        .eq("user_id", userId)
        .then(r => r.data)
        .catch(() => null),
    ]);

    if (actorRpc) {
      membership = actorRpc as {
        institution_id: string;
        role: ActorRole;
        staff_id: string | null;
        display_name: string;
      };
    }

    const profile = profileLookup.data;
    if (profile) {
      dbMustChange = Boolean((pwdLookup as { must_change_password?: boolean } | null)?.must_change_password);

      if (!membership) {
        const roles = Array.isArray(profile.user_roles) ? profile.user_roles : [profile.user_roles];
        const role = roles?.[0]?.role as ActorRole | undefined;
        const staffObj = Array.isArray(profile.staff) ? profile.staff[0] : profile.staff;
        const staffActive = !profile.staff_id || staffObj?.active !== false;
        if (role && (role === "admin" || (profile.staff_id && staffActive))) {
          membership = {
            institution_id: profile.institution_id,
            role,
            staff_id: profile.staff_id,
            display_name: profile.display_name,
          };
        }
      }
    }

    if (membership?.role === "psychologist") {
      const rows = Array.isArray(psychLookup) ? (psychLookup as Array<{ id: string; institution_id: string; account_status: string }>) : [];
      const psychProfile = rows.find(row => row.institution_id === membership?.institution_id);
      if (psychProfile) {
        psychologistId = psychProfile.id;
        psychologistActive = psychProfile.account_status === "active";
      } else {
        psychologistActive = false;
      }
    }
  } catch (e) {
    console.warn("serviceDb profile lookup error:", e);
  }

  if (!membership) return null;
  if (membership.role === "psychologist" && !psychologistActive) return null;

  const passwordUpdated = jar.get("scm-password-updated")?.value === "1";
  const mustChangeCookie = jar.get("scm-must-change-password")?.value === "1";
  const isMetaFlagged = Boolean(userMeta && typeof userMeta === "object" && userMeta.must_change_password === true);
  const mustChangePassword = dbMustChange || (!passwordUpdated && (mustChangeCookie || isMetaFlagged));

  return { ...membership, userId, client, mustChangePassword, psychologistId };
});

export async function apiAllowed(client: Awaited<ReturnType<typeof db>>, route: string) {
  const { data, error } = await client.rpc("consume_api_quota", { p_route: route });
  return !error && data === true;
}

export async function runRawQuery<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return execWithContext<T>({ asService: true }, sql, params);
}
