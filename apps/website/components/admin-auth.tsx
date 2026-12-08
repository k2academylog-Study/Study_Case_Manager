"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/neon-auth/client";

export function AdminLogout() {
  const [busy, setBusy] = useState(false);
  return <button className="wa-button wa-ghost" disabled={busy} onClick={async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/website/admin/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error();
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      window.location.assign("/admin/login");
    } catch { setBusy(false); window.alert("Sign-out could not be completed. Please try again."); }
  }}><LogOut size={16} />{busy ? "Signing out..." : "Sign out"}</button>;
}
