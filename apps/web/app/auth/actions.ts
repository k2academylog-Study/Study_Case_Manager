"use server";
import crypto from "node:crypto";
import { scmAbsoluteUrl } from "@/lib/scm-path";


import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appUrl, configured, db, serviceDb } from "@/lib/db";

export type Result = { error?: string; notice?: string };

const REQUIRED_AUTH_ENV = ["DATABASE_URL", "AUTH_SECRET", "NEXT_PUBLIC_APP_URL"] as const;

function isNextControlFlowError(err: unknown): boolean {
  const digest = (err as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"));
}

function sanitizeLogText(value: string | undefined): string {
  if (!value) return "";
  return value
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_DATABASE_URL]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[REDACTED_SECRET]")
    .slice(0, 1200);
}

function logAuthFailure(action: string, stage: string, err: unknown, extra: Record<string, unknown> = {}): string {
  const requestId = crypto.randomUUID();
  const errorObj = err instanceof Error ? err : undefined;
  const missingEnv = REQUIRED_AUTH_ENV.filter((key) => !process.env[key]);
  console.error(
    "[scm-auth]",
    JSON.stringify({
      requestId,
      action,
      stage,
      errorType: errorObj?.name ?? typeof err,
      message: sanitizeLogText(errorObj?.message ?? String(err)),
      stack: sanitizeLogText(errorObj?.stack),
      dbConfigured: Boolean(process.env.DATABASE_URL),
      missingEnv,
      ...extra,
    })
  );
  return requestId;
}

export async function signIn(role: "admin" | "staff", _state: Result, data: FormData): Promise<Result> {
  if (!configured()) return { error: "Institutional access is awaiting Neon database configuration. You can explore the demo." };
  const parsed = z.object({ email: z.email(), password: z.string().min(1).max(256) }).safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: "Enter a valid email address and password." };

  let stage = "db_client";
  try {
    const client = await db(role);
    stage = "password_verify";
    const { data: authData, error } = await client.auth.signInWithPassword(parsed.data);
    if (error) return { error: "Check your credentials or ask your institution to verify your access." };

    stage = "actor_lookup";
    const { data: member, error: actorError } = await client.rpc("current_actor").maybeSingle();
    if (actorError) {
      const ref = logAuthFailure("signIn", stage, new Error(actorError.message), { portal: role, code: actorError.code });
      return { error: `Sign-in could not verify your institutional role. (Ref: ${ref})` };
    }
    const actorRole = (member as { role?: string } | null)?.role;
    const institutionId = (member as { institution_id?: string } | null)?.institution_id;

    const allowedOnPortal =
      role === "admin"
        ? actorRole === "admin"
        : actorRole === "staff" || actorRole === "psychologist";

    if (!allowedOnPortal) {
      await client.auth.signOut({ scope: "local" });
      return { error: "This account does not have access to this portal." };
    }

    const user = authData?.user;
    const service = serviceDb();
    let dbMustChangePassword = false;

    if (user?.id) {
      stage = "profile_lookup";
      try {
        const { data: profileRow } = await service
          .from("profiles")
          .select("must_change_password")
          .eq("user_id", user.id)
          .maybeSingle();
        dbMustChangePassword = Boolean((profileRow as { must_change_password?: boolean } | null)?.must_change_password);
      } catch {}

      if (actorRole === "psychologist" && institutionId) {
        stage = "psychologist_check";
        const { data: psychProfile } = await service
          .from("psychologist_profiles")
          .select("account_status")
          .eq("user_id", user.id)
          .eq("institution_id", institutionId)
          .maybeSingle();
        if (!psychProfile || psychProfile.account_status !== "active") {
          await client.auth.signOut({ scope: "local" });
          return { error: "This psychologist account is currently inactive. Contact your administrator." };
        }
      }
    }

    stage = "cookie_set";
    const jar = await cookies();
    const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https://");
    const needsPasswordReset = Boolean(user?.user_metadata?.must_change_password || dbMustChangePassword);

    if ((role === "staff" || actorRole === "psychologist") && needsPasswordReset) {
      jar.delete("scm-password-updated");
      jar.set("scm-must-change-password", "1", { httpOnly: true, sameSite: "lax", secure: isSecure, maxAge: 3600, path: "/" });
      stage = "redirect";
      redirect("/staff/set-password");
    } else {
      jar.delete("scm-must-change-password");
    }

    stage = "redirect";
    if (actorRole === "psychologist") {
      redirect("/staff/psychology/dashboard");
    }
    redirect("/" + role + "/dashboard");
  } catch (err) {
    if (isNextControlFlowError(err)) throw err;
    const ref = logAuthFailure("signIn", stage, err, { portal: role });
    return { error: `Sign-in could not be completed due to a server error. (Ref: ${ref})` };
  }
}

export async function setFirstTimePassword(_state: Result, data: FormData): Promise<Result> {
  if (!configured()) return { error: "Institutional access is awaiting Neon database configuration." };
  const password = z.string().min(8).max(128).safeParse(data.get("password"));
  const confirm = data.get("confirm");
  if (!password.success || password.data !== confirm) {
    return { error: "Use at least 8 characters and enter the same password in both fields." };
  }
  const client = await db("staff");
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData?.user) {
    redirect("/staff/login");
  }
  const email = userData.user.email;
  const service = serviceDb();

  const { error: adminUpdateError } = await service.auth.admin.updateUserById(userData.user.id, {
    password: password.data,
    user_metadata: {
      ...userData.user.user_metadata,
      must_change_password: false,
    },
  });
  if (adminUpdateError) {
    return { error: adminUpdateError.message || "This password could not be saved. Try again." };
  }

  try {
    await service
      .from("profiles")
      .update({ must_change_password: false })
      .eq("user_id", userData.user.id);
  } catch {}

  const jar = await cookies();
  const isSecure = process.env.NODE_ENV === "production" || appUrl().startsWith("https://");
  jar.delete("scm-must-change-password");
  jar.set("scm-password-updated", "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure,
    maxAge: 86400 * 30,
    path: "/",
  });

  if (email) {
    try {
      await client.auth.signInWithPassword({
        email,
        password: password.data,
      });
    } catch {
      await client.auth.refreshSession();
    }
  } else {
    await client.auth.refreshSession();
  }

  const { data: member } = await client.rpc("current_actor").maybeSingle();
  const actorRole = (member as { role?: string } | null)?.role;
  if (actorRole === "psychologist") {
    redirect("/staff/psychology/dashboard");
  }
  redirect("/staff/dashboard");
}

export async function requestReset(_state: Result, data: FormData): Promise<Result> {
  const email = z.email().safeParse(data.get("email"));
  if (!email.success) return { error: "Enter a valid email address." };
  if (!configured()) return { error: "Institutional access is awaiting Neon database configuration." };
  const client = await db();
  await client.auth.resetPasswordForEmail(email.data, { redirectTo: scmAbsoluteUrl("/auth/confirm", appUrl()) });
  return { notice: "If this address belongs to an active account, a password reset email will arrive shortly." };
}

export async function setPassword(_state: Result, data: FormData): Promise<Result> {
  if (!configured()) return { error: "Institutional access is awaiting Neon database configuration." };
  const jar = await cookies();
  if (jar.get("scm-recovery")?.value !== "approved") return { error: "Open a valid password setup or recovery link first." };
  const password = z.string().min(12).max(128).safeParse(data.get("password"));
  if (!password.success || password.data !== data.get("confirm")) return { error: "Use at least 12 characters and enter the same password twice." };
  const client = await db();
  const { data: u } = await client.auth.getUser();
  const { error } = await client.auth.updateUser({ password: password.data });
  if (error) return { error: "This password could not be saved. Request a new link and try again." };
  if (u?.user?.id) {
    const service = serviceDb();
    await service.auth.admin.updateUserById(u.user.id, {
      user_metadata: { ...(u.user.user_metadata ?? {}), must_change_password: false },
    });
    await service.from("profiles").update({ must_change_password: false }).eq("user_id", u.user.id);
  }
  await client.auth.signOut({ scope: "global" });
  jar.delete("scm-recovery");
  jar.delete("scm-must-change-password");
  redirect("/?password=updated");
}

export async function signOut(data?: FormData) {
  const roleField = data?.get("role");
  const portal = roleField === "admin" || roleField === "staff" ? roleField : undefined;
  if (configured()) await (await db(portal)).auth.signOut({ scope: "local" });
  if (portal !== "admin") {
    const jar = await cookies();
    jar.delete("scm-must-change-password");
    jar.delete("scm-password-updated");
  }
  redirect("/");
}
