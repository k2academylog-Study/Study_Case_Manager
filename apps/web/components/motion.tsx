"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, CheckCircle2, CircleAlert, Info, X } from "lucide-react";

export const MOTION_TOKENS = {
  duration: {
    press: 0.14,
    hover: 0.175,
    dropdown: 0.2,
    modal: 0.22,
    page: 0.24,
    drawer: 0.26,
    reveal: 0.32,
  },
  ease: {
    smooth: [0.16, 1, 0.3, 1] as const,
    gentle: [0.22, 1, 0.36, 1] as const,
  },
} as const;

/** SSR-safe reduced-motion hook that matches server render until client mount completes. */
export function useClientReducedMotion(): boolean {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted ? Boolean(reduced) : true;
}

/** Lightweight page content fade/slide transition that leaves shell/header stationary without SSR hydration drift. */
export function PageTransition({
  routeKey,
  children,
}: {
  routeKey: string;
  children: ReactNode;
}) {
  return (
    <div key={routeKey} className="page-transition">
      {children}
    </div>
  );
}

/** Subtle reveal card container with capped entrance delay. */
export function AnimatedCard({
  index = 0,
  className = "",
  children,
  interactive = false,
}: {
  index?: number;
  className?: string;
  children: ReactNode;
  interactive?: boolean;
}) {
  const delayMs = Math.min(index, 6) * 35;
  return (
    <div
      className={`animated-card ${interactive ? "interactive-card" : ""} ${className}`.trim()}
      style={{ "--card-delay": `${delayMs}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** Smooth numerical counter that interpolates on first load & value changes without restarting on re-renders. */
export function AnimatedCounter({
  value,
  suffix = "",
  decimals,
  fallback = "—",
}: {
  value: number | null | undefined;
  suffix?: string;
  decimals?: number;
  fallback?: string;
}) {
  const reduced = useReducedMotion();
  const target = typeof value === "number" && Number.isFinite(value) ? value : null;
  const [display, setDisplay] = useState<number>(0);
  const displayedRef = useRef<number>(0);
  const committedTargetRef = useRef<number | null>(null);

  useEffect(() => {
    if (target === null) {
      committedTargetRef.current = null;
      return;
    }
    if (reduced) {
      displayedRef.current = target;
      committedTargetRef.current = target;
      setDisplay(target);
      return;
    }
    if (committedTargetRef.current === target) return;

    const startValue = committedTargetRef.current === null ? 0 : displayedRef.current;
    const durationMs = 340;
    const startTime = performance.now();
    let frameId = 0;

    const finish = () => {
      displayedRef.current = target;
      committedTargetRef.current = target;
      setDisplay(target);
    };

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startValue + (target - startValue) * eased;
      displayedRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      } else {
        finish();
      }
    };

    frameId = requestAnimationFrame(step);
    const safetyTimer = window.setTimeout(finish, durationMs + 80);
    return () => {
      cancelAnimationFrame(frameId);
      window.clearTimeout(safetyTimer);
    };
  }, [target, reduced]);

  if (target === null) return <>{fallback}</>;

  const effectiveDecimals =
    decimals ?? (Number.isInteger(target) ? 0 : 1);
  const roundedValue =
    effectiveDecimals > 0
      ? Number(display.toFixed(effectiveDecimals))
      : Math.round(display);
  const formatted =
    effectiveDecimals > 0
      ? new Intl.NumberFormat("en-IN", {
          minimumFractionDigits: display === target ? 0 : effectiveDecimals,
          maximumFractionDigits: effectiveDecimals,
        }).format(roundedValue)
      : new Intl.NumberFormat("en-IN").format(roundedValue);

  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}

/** Smooth scale-X progress fill using CSS transforms & prefers-reduced-motion. */
export function AnimatedProgressBar({
  percentage,
  label,
}: {
  percentage: number | null | undefined;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number(percentage ?? 0)));
  return (
    <span
      className="progress-track"
      role={label ? "progressbar" : undefined}
      aria-label={label}
      aria-valuenow={label ? clamped : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
    >
      <i style={{ transform: `scaleX(${clamped / 100})` }} />
    </span>
  );
}

/** Height & opacity accordion container for sidebar groups, filter bars, and calm assessment panels. */
export function AnimatedAccordion({
  open,
  children,
  className = "",
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  const reduced = useClientReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={className}
          initial={reduced ? false : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={reduced ? undefined : { opacity: 0, height: 0 }}
          transition={{
            duration: reduced ? 0 : MOTION_TOKENS.duration.dropdown,
            ease: MOTION_TOKENS.ease.smooth,
          }}
          style={{ overflow: "hidden" }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Subtle container reveal for chart cards and chart view switches. */
export function AnimatedChart({
  chartKey,
  children,
  className = "",
}: {
  chartKey?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div key={chartKey} className={`animated-chart ${className}`.trim()}>
      {children}
    </div>
  );
}

/** Accessible toast/notice alert with smooth slide-fade entrance and optional dismissal. */
export function AnimatedToast({
  children,
  type = "normal",
  onDismiss,
}: {
  children: ReactNode;
  type?: "normal" | "error" | "success" | "warning";
  onDismiss?: () => void;
}) {
  const Icon =
    type === "error"
      ? CircleAlert
      : type === "success"
        ? CheckCircle2
        : type === "warning"
          ? AlertTriangle
          : Info;
  const noticeClass =
    type === "warning" ? "notice warn" : `notice ${type}`;

  return (
    <div
      className={`${noticeClass} notice-animated`}
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
    >
      <Icon size={16} aria-hidden="true" />
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
      {onDismiss && (
        <button
          type="button"
          className="notice-dismiss"
          aria-label="Dismiss notification"
          onClick={onDismiss}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}

/** Dimension-matched loading skeletons that prevent layout shifts and respect reduced motion. */
export function SkeletonLoader({
  variant = "dashboard",
  label = "Loading content",
}: {
  variant?: "dashboard" | "table" | "cards" | "chart" | "calendar" | "ai" | "assessment";
  label?: string;
}) {
  if (variant === "table") {
    return (
      <div className="panel record-list" aria-busy="true" aria-label={label}>
        <div className="skeleton skeleton-bar" style={{ height: 42, margin: 10 }} />
        <div className="skeleton-stack" style={{ padding: "4px 12px 14px" }}>
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="skeleton" style={{ minHeight: 44, height: 44 }} />
          ))}
        </div>
      </div>
    );
  }
  if (variant === "chart") {
    return (
      <div className="panel dashboard-panel" aria-busy="true" aria-label={label}>
        <div className="skeleton" style={{ minHeight: 24, height: 24, width: "42%", marginBottom: 12 }} />
        <div className="skeleton" style={{ minHeight: 220, height: 220 }} />
      </div>
    );
  }
  if (variant === "calendar") {
    return (
      <div className="panel padded-panel" aria-busy="true" aria-label={label}>
        <div className="skeleton" style={{ minHeight: 38, height: 38, width: "55%", marginBottom: 14 }} />
        <div className="skeleton" style={{ minHeight: 340, height: 340 }} />
      </div>
    );
  }
  if (variant === "ai") {
    return (
      <div className="panel-stack" aria-busy="true" aria-label={label}>
        <div className="skeleton" style={{ minHeight: 82, height: 82 }} />
        <div className="skeleton" style={{ minHeight: 160, height: 160 }} />
      </div>
    );
  }
  if (variant === "assessment" || variant === "cards") {
    return (
      <div className="panel-stack" aria-busy="true" aria-label={label}>
        {[0, 1, 2].map(i => (
          <div key={i} className="skeleton" style={{ minHeight: 88, height: 88 }} />
        ))}
      </div>
    );
  }
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label={label}>
      <div className="skeleton" style={{ minHeight: 132, height: 132 }} />
      <div className="stats-grid" style={{ marginTop: 14 }}>
        {[0, 1, 2, 3].map(i => (
          <div className="skeleton" key={i} style={{ minHeight: 112, height: 112 }} />
        ))}
      </div>
      <div className="dashboard-grid">
        <div className="skeleton" style={{ minHeight: 240, height: 240 }} />
        <div className="skeleton" style={{ minHeight: 240, height: 240 }} />
      </div>
    </div>
  );
}
