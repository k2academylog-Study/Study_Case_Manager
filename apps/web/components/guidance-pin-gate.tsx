"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import {
  changeDemoGuidancePin,
  GUIDANCE_PIN_REGEX,
  sanitizePinInput,
  verifyDemoGuidancePin,
} from "@/lib/guidance-pin";
import { scmFetch, scmJson } from "@/lib/scm-browser";
import { Notice } from "./ui";

export function AdminGuidancePinGate({
  demo,
  children,
}: {
  demo: boolean;
  children: ReactNode;
}) {
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [digitsHint, setDigitsHint] = useState(false);

  if (unlocked) return <>{children}</>;

  function handlePinChange(rawValue: string) {
    const cleaned = sanitizePinInput(rawValue);
    setDigitsHint(rawValue !== cleaned && rawValue.length > 0);
    setPin(cleaned);
    if (error) setError("");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!GUIDANCE_PIN_REGEX.test(pin)) {
      setError("Enter a 4 to 8 digit numeric PIN (numbers only).");
      return;
    }

    if (demo) {
      if (verifyDemoGuidancePin(pin)) {
        setPin("");
        setUnlocked(true);
      } else {
        setPin("");
        setError("Incorrect Guidance Report PIN.");
      }
      return;
    }

    setBusy(true);
    try {
      const res = await scmFetch("/api/admin/guidance-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", pin }),
      });
      const json = await scmJson<{ unlocked?: boolean; error?: string }>(
        res,
        "Could not verify Guidance Report PIN.",
      );
      if (!res.ok || !json.unlocked) {
        setPin("");
        setError(json.error ?? "Incorrect Guidance Report PIN.");
        return;
      }
      setPin("");
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify Guidance Report PIN.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "56vh", padding: "24px 12px" }}>
      <section
        className="panel padded-panel panel-accent-cobalt"
        aria-labelledby="guidance-pin-heading"
        style={{
          width: "min(100%, 440px)",
          borderRadius: 18,
          padding: "28px 26px",
          boxShadow: "0 18px 40px rgba(15, 35, 95, 0.08)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10, marginBottom: 20 }}>
          <span
            className="feature-icon cobalt"
            style={{ width: 52, height: 52, borderRadius: 15 }}
          >
            <Lock size={24} />
          </span>
          <div>
            <h1 id="guidance-pin-heading" style={{ margin: 0, fontSize: "1.35rem", color: "#0f172a" }}>
              Guidance Reports Locked
            </h1>
            <p style={{ margin: "6px 0 0", fontSize: ".88rem", color: "#475569", lineHeight: 1.5 }}>
              Enter your administrator numeric PIN to open shared guidance reports.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 14 }} noValidate>
          <label className="field" style={{ margin: 0 }}>
            <span>Guidance Report PIN (numbers only)</span>
            <div style={{ position: "relative" }}>
              <input
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                autoFocus
                maxLength={8}
                aria-label="Guidance Report PIN"
                value={pin}
                onChange={e => handlePinChange(e.target.value)}
                placeholder="Enter PIN"
                style={{
                  width: "100%",
                  paddingRight: 40,
                  letterSpacing: "0.28em",
                  fontSize: "1.1rem",
                  fontWeight: 700,
                  textAlign: "center",
                }}
                required
              />
              <button
                type="button"
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                onClick={() => setShowPin(prev => !prev)}
                style={{
                  position: "absolute",
                  right: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "#64748b",
                  cursor: "pointer",
                  padding: 4,
                }}
              >
                {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {digitsHint && (
              <small style={{ color: "#b45309", display: "block", marginTop: 4, fontSize: ".78rem", fontWeight: 600 }}>
                Only numbers (0–9) are allowed for the PIN.
              </small>
            )}
          </label>

          {error && <Notice type="error">{error}</Notice>}

          <button type="submit" className="button button-primary" disabled={busy || !pin} style={{ width: "100%", justifyContent: "center" }}>
            <ShieldCheck size={17} />
            {busy ? "Verifying PIN…" : "Unlock Guidance Reports"}
          </button>
        </form>
      </section>
    </div>
  );
}

export function GuidancePinCard({
  demo,
  onUpdated,
}: {
  demo: boolean;
  onUpdated?: (message: string) => void;
}) {
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [digitsHint, setDigitsHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function updatePinField(setter: (val: string) => void, raw: string) {
    const cleaned = sanitizePinInput(raw);
    if (raw !== cleaned && raw.length > 0) setDigitsHint(true);
    else if (digitsHint) setDigitsHint(false);
    setter(cleaned);
    if (error) setError("");
    if (success) setSuccess("");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!GUIDANCE_PIN_REGEX.test(currentPin)) {
      setError("Enter your current 4 to 8 digit numeric PIN.");
      return;
    }
    if (!GUIDANCE_PIN_REGEX.test(newPin)) {
      setError("Enter a new 4 to 8 digit numeric PIN (numbers only, no letters).");
      return;
    }
    if (newPin === currentPin) {
      setError("Choose a new PIN that is different from your current PIN.");
      return;
    }
    if (newPin !== confirmPin) {
      setError("New PIN and confirmation PIN do not match.");
      return;
    }

    if (demo) {
      const result = changeDemoGuidancePin(currentPin, newPin, confirmPin);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      const msg = "Guidance Report PIN updated.";
      setSuccess(msg);
      onUpdated?.(msg);
      return;
    }

    setBusy(true);
    try {
      const res = await scmFetch("/api/admin/guidance-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change",
          currentPin,
          newPin,
          confirmPin,
        }),
      });
      const json = await scmJson<{ success?: boolean; error?: string }>(
        res,
        "Could not update Guidance Report PIN.",
      );
      if (!res.ok || !json.success) {
        setError(json.error ?? "Could not update Guidance Report PIN.");
        return;
      }

      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      const msg = "Guidance Report PIN updated.";
      setSuccess(msg);
      onUpdated?.(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update Guidance Report PIN.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel padded-panel panel-accent-cobalt"
      style={{ marginTop: 14 }}
      aria-labelledby="guidance-pin-settings-heading"
    >
      <div className="panel-head">
        <div>
          <h2 id="guidance-pin-settings-heading">Guidance report PIN</h2>
          <p>
            Set or change the numeric PIN required whenever Administrator opens Guidance Reports. Current PIN is required to save changes (numbers only, default 0235 until changed).
          </p>
        </div>
        <span className="feature-icon cobalt">
          <KeyRound size={20} />
        </span>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }} noValidate>
        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          }}
        >
          <label className="field" style={{ margin: 0 }}>
            <span>Current PIN (required)</span>
            <div style={{ position: "relative" }}>
              <input
                type={showCurrent ? "text" : "password"}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                maxLength={8}
                aria-label="Current guidance report PIN"
                value={currentPin}
                onChange={e => updatePinField(setCurrentPin, e.target.value)}
                placeholder="Enter current PIN"
                style={{ width: "100%", paddingRight: 38 }}
                required
              />
              <button
                type="button"
                aria-label={showCurrent ? "Hide current guidance PIN" : "Show current guidance PIN"}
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
            <span>New PIN (4–8 digits)</span>
            <div style={{ position: "relative" }}>
              <input
                type={showNew ? "text" : "password"}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                maxLength={8}
                aria-label="New guidance report PIN"
                value={newPin}
                onChange={e => updatePinField(setNewPin, e.target.value)}
                placeholder="Numbers only"
                style={{ width: "100%", paddingRight: 38 }}
                required
              />
              <button
                type="button"
                aria-label={showNew ? "Hide new guidance PIN" : "Show new guidance PIN"}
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
            <span>Confirm new PIN</span>
            <input
              type={showNew ? "text" : "password"}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={8}
              aria-label="Confirm new guidance report PIN"
              value={confirmPin}
              onChange={e => updatePinField(setConfirmPin, e.target.value)}
              placeholder="Re-enter new PIN"
              required
            />
          </label>
        </div>

        {digitsHint && (
          <small style={{ color: "#b45309", fontSize: ".8rem", fontWeight: 600 }}>
            PIN accepts digits (0–9) only. Letters and symbols are not allowed.
          </small>
        )}
        {error && <Notice type="error">{error}</Notice>}
        {success && <Notice type="success">{success}</Notice>}

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="button button-primary" disabled={busy}>
            <ShieldCheck size={16} />
            {busy ? "Saving PIN…" : "Update guidance PIN"}
          </button>
        </div>
      </form>
    </section>
  );
}
