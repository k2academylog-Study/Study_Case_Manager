"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { scmFetch, scmJson } from "@/lib/scm-browser";

interface AdminAccountCardProps {
  onUpdated?: (message: string) => void;
}

export function AdminAccountCard({ onUpdated }: AdminAccountCardProps) {
  const [currentEmail, setCurrentEmail] = useState<string>("");
  const [loadingEmail, setLoadingEmail] = useState<boolean>(true);
  const [currentPassword, setCurrentPassword] = useState<string>("");
  const [newEmail, setNewEmail] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [showCurrent, setShowCurrent] = useState<boolean>(false);
  const [showNew, setShowNew] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [success, setSuccess] = useState<string>("");

  useEffect(() => {
    let active = true;
    const loadAccount = async () => {
      try {
        const res = await scmFetch("/api/admin/account", { cache: "no-store" });
        const json = await scmJson<{ email?: string }>(res);
        if (active && res.ok && json.email) {
          setCurrentEmail(json.email);
        }
      } catch {
        // Leave current email blank if unavailable; form still validates on submit.
      } finally {
        if (active) setLoadingEmail(false);
      }
    };
    void loadAccount();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!currentPassword) {
      setError("Enter your current password to verify changes.");
      return;
    }
    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail && !newPassword) {
      setError("Enter a new email address or a new password.");
      return;
    }
    if (newPassword && newPassword.length < 10) {
      setError("Use at least 10 characters for your new password.");
      return;
    }
    if (newPassword && newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await scmFetch("/api/admin/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newEmail: trimmedEmail || undefined,
          newPassword: newPassword || undefined,
          confirmPassword: newPassword ? confirmPassword : undefined,
        }),
      });
      const json = await scmJson<{
        email?: string;
        emailChanged?: boolean;
        passwordChanged?: boolean;
        error?: string;
      }>(res, "Could not update administrator credentials.");
      if (!res.ok) {
        setError(json.error ?? "Could not update administrator credentials.");
        return;
      }

      if (json.email) setCurrentEmail(json.email);
      setCurrentPassword("");
      setNewEmail("");
      setNewPassword("");
      setConfirmPassword("");

      const summary =
        json.emailChanged && json.passwordChanged
          ? `Admin email (${json.email}) and password updated.`
          : json.emailChanged
            ? `Admin login email updated to ${json.email}.`
            : "Admin password updated.";
      setSuccess(summary);
      onUpdated?.(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update administrator credentials.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="panel padded-panel panel-accent-cobalt"
      style={{ marginTop: 14 }}
      aria-labelledby="admin-account-heading"
    >
      <div className="panel-head">
        <div>
          <h2 id="admin-account-heading">Admin login account</h2>
          <p>Update your administrator sign-in email or password. Your current password is required to save changes.</p>
        </div>
        <span className="feature-icon cobalt">
          <KeyRound size={20} />
        </span>
      </div>

      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "7px 12px",
          borderRadius: 999,
          background: "var(--cobalt-soft)",
          border: "1px solid var(--cobalt-line)",
          color: "var(--cobalt-dark)",
          fontSize: ".85rem",
          fontWeight: 600,
          marginBottom: 14,
        }}
      >
        <Mail size={15} />
        <span>
          Current login email:{" "}
          <strong>{loadingEmail ? "Loading…" : currentEmail || "Unavailable"}</strong>
        </span>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          }}
        >
          <label className="field" style={{ margin: 0 }}>
            <span>Current password (required)</span>
            <div style={{ position: "relative" }}>
              <input
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                style={{ width: "100%", paddingRight: 38 }}
                required
              />
              <button
                type="button"
                aria-label={showCurrent ? "Hide current password" : "Show current password"}
                onClick={() => setShowCurrent(prev => !prev)}
                style={{
                  position: "absolute",
                  right: 8,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "#64748b",
                  cursor: "pointer",
                  padding: 2,
                }}
              >
                {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <label className="field" style={{ margin: 0 }}>
            <span>New login email (optional)</span>
            <input
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={e => setNewEmail(e.target.value)}
              placeholder={currentEmail || "new-admin@example.com"}
            />
          </label>

          <label className="field" style={{ margin: 0 }}>
            <span>New password (optional, min 10 chars)</span>
            <div style={{ position: "relative" }}>
              <input
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Leave blank to keep current"
                style={{ width: "100%", paddingRight: 38 }}
              />
              <button
                type="button"
                aria-label={showNew ? "Hide new password" : "Show new password"}
                onClick={() => setShowNew(prev => !prev)}
                style={{
                  position: "absolute",
                  right: 8,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "#64748b",
                  cursor: "pointer",
                  padding: 2,
                }}
              >
                {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <label className="field" style={{ margin: 0 }}>
            <span>Confirm new password</span>
            <input
              type={showNew ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              disabled={!newPassword}
            />
          </label>
        </div>

        {error && (
          <p role="alert" style={{ margin: 0, color: "#b91c1c", fontSize: ".86rem", fontWeight: 600 }}>
            {error}
          </p>
        )}

        {success && (
          <p
            role="status"
            style={{
              margin: 0,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "9px 12px",
              borderRadius: 8,
              background: "rgba(16, 185, 129, 0.1)",
              border: "1px solid rgba(16, 185, 129, 0.25)",
              color: "#065f46",
              fontSize: ".86rem",
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={16} /> {success}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="submit"
            className="button button-primary"
            disabled={busy}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <KeyRound size={15} />
            {busy ? "Saving credentials…" : "Update admin credentials"}
          </button>
        </div>
      </form>
    </section>
  );
}
