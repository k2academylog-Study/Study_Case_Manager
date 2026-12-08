"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { isAuthError } from "@neon/auth/next";
import { authClient } from "@/lib/neon-auth/client";

function authError(error: unknown) {
  if (isAuthError(error) && error.code === "invalid_credentials") return "The email or password is incorrect.";
  if (error instanceof Error && /invalid.*(?:email|password)|incorrect.*password/i.test(error.message)) return "The email or password is incorrect.";
  return error instanceof Error ? error.message : "Sign-in is temporarily unavailable. Please try again.";
}

export function NeonSignOut({ admin = false }: { admin?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function signOut() {
    setBusy(true); setError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message);
      const response = await fetch("/api/website/admin/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error("Sign-out could not be completed. Please try again.");
      window.location.assign(admin ? "/admin/login" : "/auth/sign-in");
    } catch (error) { setBusy(false); setError(authError(error)); }
  }
  return <div><button className="button red" disabled={busy} onClick={signOut}><LogOut size={16} />{busy ? "Signing out…" : "Sign out"}</button>{error && <p role="alert" className="account-error">{error}</p>}</div>;
}

export function NeonAccountForm({ mode, admin = false }: { mode: "sign-up" | "sign-in"; admin?: boolean }) {
  const signup = mode === "sign-up", router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim(), password = String(data.get("password") || "");
    try {
      const result = signup ? await authClient.signUp.email({ name: String(data.get("name") || "").trim(), email, password }) : await authClient.signIn.email({ email, password });
      if (result.error) throw new Error(result.error.message || "Check your details and try again.");
      if (admin) {
        const response = await fetch("/api/website/admin/neon", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        const result = await response.json(); if (!response.ok) throw new Error(result.error);
        window.location.assign(result.next); return;
      }
      router.replace("/account"); router.refresh();
    } catch (error) { setError(authError(error)); setBusy(false); }
  }
  return <section className="account-shell"><div className="account-intro"><Link href="/" className="account-brand">K2 ACADEMY</Link><p className="eyebrow light">BEYOND COACHING. TOWARDS EXCELLENCE.</p><h1>{admin ? "Your academy.\nYour workspace." : "A new chapter\nstarts here."}</h1><p>{admin ? "Sign in with your authorized website administrator account." : "Create your academy account and keep your next step in one place."}</p><span><ShieldCheck size={18} />Secure account access</span></div><div className="account-form-panel"><span className="account-lock"><LockKeyhole size={25} /></span><p className="eyebrow">{admin ? "WEBSITE ADMINISTRATION" : "YOUR K2 ACCOUNT"}</p><h2>{signup ? "Create your account." : "Welcome back."}</h2><p>{signup ? "Enter your details to get started." : "Sign in with your email and password."}</p><form onSubmit={submit} className="account-form"><fieldset disabled={busy}>{signup && <label>Your name<input name="name" autoComplete="name" minLength={2} maxLength={120} required /></label>}<label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required /></label><label>Password<input name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 12 : 1} maxLength={128} required /></label>{signup && <small>Use at least 12 characters.</small>}<button className="button red" disabled={busy}>{busy ? "Please wait…" : signup ? "Create account" : "Sign in"}<ArrowUpRight size={17} /></button></fieldset>{error && <p className="account-error" role="alert">{error}</p>}</form><div className="account-links">{signup ? <p>Already have an account? <Link href="/auth/sign-in">Sign in</Link></p> : <><p>New here? <Link href="/auth/sign-up">Create an account</Link></p><Link href="/auth/reset-password">Forgot your password?</Link></>}<Link href="/">Back to the website</Link></div></div></section>;
}

export function PasswordResetForm() {
  const [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget), email = String(data.get("email") || "").trim();
    try {
      const result = sent ? await authClient.emailOtp.resetPassword({ email, otp: String(data.get("code") || ""), password: String(data.get("password") || "") }) : await authClient.emailOtp.requestPasswordReset({ email });
      if (result.error) throw new Error(result.error.message);
      if (sent) window.location.assign("/auth/sign-in"); else setSent(true);
    } catch (error) { setError(authError(error)); } finally { setBusy(false); }
  }
  return <section className="container section account-reset"><p className="eyebrow">YOUR K2 ACCOUNT</p><h1>Reset your password.</h1><p>{sent ? "Enter the code sent to your email and choose a new password." : "Enter your email to request a password reset code."}</p><form onSubmit={submit} className="account-form"><fieldset disabled={busy}><label>Email address<input type="email" name="email" autoComplete="email" required readOnly={sent} /></label>{sent && <><label>Email code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label><label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label></>}<button className="button red" disabled={busy}>{busy ? "Please wait…" : sent ? "Save new password" : "Send reset code"}</button></fieldset>{error && <p role="alert" className="account-error">{error}</p>}</form><Link href="/auth/sign-in" className="text-link">Back to sign in</Link></section>;
}
