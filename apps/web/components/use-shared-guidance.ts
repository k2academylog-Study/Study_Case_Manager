"use client";
import { scmFetch, scmJson } from "@/lib/scm-browser";


import { useCallback, useEffect, useState } from "react";
import type { Data, Item } from "@/lib/catalog";
import type { Portal } from "@/lib/portal";

export type SharedGuidanceErrors = {
  reports: boolean;
  stress: boolean;
  studentGuidance: boolean;
};

type GuidanceResponse = {
  reports: Item[];
  stress: Record<string, unknown> | null;
  studentGuidance: Item[];
  errors: SharedGuidanceErrors;
};

export function useSharedGuidance(portal: Portal, enabled: boolean, studentId?: string) {
  const query = new URLSearchParams({ portal });
  if (studentId) query.set("studentId", studentId);
  const url = enabled ? `/api/guidance?${query}` : "";
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ url: string; revision: number; data: Data; errors: SharedGuidanceErrors }>();
  const refresh = useCallback(() => setRevision(previous => previous + 1), []);

  useEffect(() => {
    if (!url) return;
    let lastRefreshAt = Date.now();
    const refreshVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRefreshAt < 45_000) return;
      lastRefreshAt = now;
      refresh();
    };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    const interval = window.setInterval(refreshVisible, 120_000);
    return () => {
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      window.clearInterval(interval);
    };
  }, [url, refresh]);

  useEffect(() => {
    if (!url) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    async function load() {
      try {
        const response = await scmFetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Shared guidance is unavailable.");
        const { reports, stress, studentGuidance, errors } = await scmJson<GuidanceResponse>(response, "Shared guidance is unavailable.");
        if (controller.signal.aborted) return;
        setResult({
          url,
          revision,
          data: {
            shared_guidance_reports: reports,
            shared_student_stress: studentId && stress?.has_shared_stress === true
              ? [{ ...stress, id: studentId, student_id: studentId }]
              : [],
            student_approved_guidance: studentGuidance,
          },
          errors,
        });
      } catch {
        if (!controller.signal.aborted) setResult({
          url,
          revision,
          data: {},
          errors: { reports: true, stress: true, studentGuidance: true },
        });
      }
    }
    void load();
    return () => controller.abort();
  }, [url, revision, studentId]);

  const current = url && result?.url === url ? result : undefined;
  return {
    data: current?.data,
    errors: current?.errors,
    refreshing: enabled && current?.revision !== revision,
    refresh,
  };
}
