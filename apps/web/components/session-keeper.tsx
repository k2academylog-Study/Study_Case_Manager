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
      try {
        lastPingRef.current = Date.now();
        await scmFetch(portal ? `/api/auth/session?portal=${portal}` : "/api/auth/session", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
      } catch {
        // Network blips are ignored; the next interval or event will retry
      }
    };

    // 1. Periodic background refresh every 4 minutes
    const interval = setInterval(() => {
      if (active) void pingSession();
    }, 4 * 60 * 1000);

    // 2. Refresh immediately when tab becomes visible (e.g. laptop wake, tab switch)
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        // If it's been more than 2 minutes since last ping, refresh now
        if (Date.now() - lastPingRef.current > 2 * 60 * 1000) {
          void pingSession();
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    // 3. User interaction listener (mouse/keyboard activity after idle period)
    const handleActivity = () => {
      if (Date.now() - lastPingRef.current > 3 * 60 * 1000) {
        void pingSession();
      }
    };
    window.addEventListener("mousedown", handleActivity, { passive: true });
    window.addEventListener("keydown", handleActivity, { passive: true });

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("mousedown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
    };
  }, [demo]);

  return null;
}
