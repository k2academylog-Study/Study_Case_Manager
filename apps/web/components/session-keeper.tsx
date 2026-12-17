"use client";
import { scmFetch } from "@/lib/scm-browser";


import { useEffect, useRef } from "react";

/**
 * SessionKeeper runs silently in the background to keep the user's
 * Neon authentication session alive and refresh tokens before they expire.
 * This prevents users from unexpectedly getting logged out when working on a page,
 * switching tabs, or leaving their workstation idle.
 */
export function SessionKeeper({ demo = false, portal }: { demo?: boolean; portal?: "admin" | "staff" }) {
  const lastPingRef = useRef<number>(Date.now());

  useEffect(() => {
    if (demo) return;

    let active = true;

    const pingSession = async () => {
      if (!active || document.visibilityState !== "visible") return;
      try {
        lastPingRef.current = Date.now();
        await scmFetch(portal ? `/api/auth/session?portal=${portal}` : "/api/auth/session", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
      } catch {
        // Network blips are ignored; the next activity or visibility event will retry
      }
    };

    // Refresh only on tab return or genuine user interaction after >= 15 minutes,
    // allowing Neon PostgreSQL to scale cleanly to zero during idle periods.
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastPingRef.current > 15 * 60 * 1000) {
        void pingSession();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const handleActivity = () => {
      if (Date.now() - lastPingRef.current > 15 * 60 * 1000) {
        void pingSession();
      }
    };
    window.addEventListener("mousedown", handleActivity, { passive: true });
    window.addEventListener("keydown", handleActivity, { passive: true });

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("mousedown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
    };
  }, [demo, portal]);

  return null;
}
