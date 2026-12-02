import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import type { ActorRole } from "./catalog";
import { portalCookieName, resolvePortalFromRequestParts, type Portal } from "./portal";

export type { Portal };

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

export function configured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export async function db(portal?: Portal) {
  if (!configured()) throw new Error("Supabase is not configured.");
  const jar = await cookies();
  const resolvedPortal = await resolvePortal(portal);
  const cookieName = portalCookieName(resolvedPortal);
  const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https://");
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: {
      ...(cookieName ? { name: cookieName } : {}),
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
    },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(items) {
        try {
          for (const item of items) {
            jar.set(item.name, item.value, {
              ...item.options,
              path: "/",
              sameSite: "lax",
              httpOnly: true,
              secure: isSecure,
            });
          }
        } catch {
          /* Proxy refreshes cookies for Server Components. */
        }
      },
    },
  });
}

export function serviceDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("The service role is not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function staffAuthAccount(email: string) {
  const url = new URL("/auth/v1/admin/users", process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const target = email.trim().toLowerCase();
  url.searchParams.set("filter", target);
  url.searchParams.set("per_page", "100");
  const headers: Record<string, string> = { apikey: key };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  for (let page = 1; ; page++) {
    url.searchParams.set("page", String(page));
    const res = await fetch(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error("Auth account lookup failed.");
    const { users } = (await res.json()) as { users: { id: string; email?: string; email_confirmed_at?: string }[] };
    const match = users.find((user) => user.email?.toLowerCase() === target);
    if (match) return match;
    if (users.length < 100) return null;
  }
}

export const actor = cache(async (portal?: Portal) => {
  if (!configured()) return null;
  const resolvedPortal = await resolvePortal(portal);
  const jar = await cookies();
  const client = await db(resolvedPortal);

  let userId: string | null = null;
  let userMeta: Record<string, unknown> = {};

  // 1. Fast local claim verification (no external HTTP round-trip)
  try {
    const { data: claims, error: claimsErr } = await client.auth.getClaims();
    if (!claimsErr && claims?.claims?.sub) {
      userId = String(claims.claims.sub);
      userMeta = (claims.claims.user_metadata as Record<string, unknown>) ?? {};
    }
  } catch {}

  // 1b. If token just expired, allow reading claims so session can survive and refresh
  if (!userId) {
    try {
      const { data: expiredClaims, error: expErr } = await client.auth.getClaims(undefined, { allowExpired: true });
      if (!expErr && expiredClaims?.claims?.sub) {
        userId = String(expiredClaims.claims.sub);
        userMeta = (expiredClaims.claims.user_metadata as Record<string, unknown>) ?? {};
      }
    } catch {}
  }

  // 2. If claims was not available, try getSession
  if (!userId) {
    try {
      const { data: sessionData, error: sessionErr } = await client.auth.getSession();
      if (!sessionErr && sessionData?.session?.user) {
        userId = sessionData.session.user.id;
        userMeta = (sessionData.session.user.user_metadata as Record<string, unknown>) ?? {};
      }
    } catch {}
  }

  // 3. Fallback to getUser
  if (!userId) {
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (!userError && userData?.user) {
        userId = userData.user.id;
        userMeta = (userData.user.user_metadata as Record<string, unknown>) ?? {};
      }
    } catch {}
  }

  if (!userId) return null;

  // 4. Resolve membership via current_actor RPC
  let membership: { institution_id: string; role: ActorRole; staff_id: string | null; display_name: string } | null = null;
  try {
    const { data } = await client.rpc("current_actor").maybeSingle();
    if (data) {
      membership = data as { institution_id: string; role: ActorRole; staff_id: string | null; display_name: string };
    }
  } catch {}

  let dbMustChange = false;
  let psychologistId: string | null = null;
  let psychologistActive = true;

  // 5. Read server-side onboarding flag & psychologist profile (and fallback if current_actor RPC was null)
  if (userId) {
    try {
      const service = serviceDb();
      const { data: profile } = await service
        .from("profiles")
        .select("institution_id, staff_id, display_name, active, user_roles(role), staff(active)")
        .eq("user_id", userId)
        .eq("active", true)
        .maybeSingle();

      if (profile) {
        try {
          const { data: pwdFlag } = await service
            .from("profiles")
            .select("must_change_password")
            .eq("user_id", userId)
            .maybeSingle();
          dbMustChange = Boolean((pwdFlag as { must_change_password?: boolean } | null)?.must_change_password);
        } catch {}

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
        const { data: psychProfile } = await service
          .from("psychologist_profiles")
          .select("id, account_status")
          .eq("user_id", userId)
          .eq("institution_id", membership.institution_id)
          .maybeSingle();
        if (psychProfile) {
          psychologistId = psychProfile.id;
          psychologistActive = psychProfile.account_status === "active";
        } else {
          psychologistActive = false;
        }
      }
    } catch (e) {
      console.warn("serviceDb profile fallback error:", e);
    }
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

export function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}
