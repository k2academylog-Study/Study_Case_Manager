"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useScrollLock } from "@/lib/scroll-lock";
import {
  Activity,
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  ClipboardList,
  ClipboardPlus,
  FileCheck2,
  Files,
  GraduationCap,
  HeartPulse,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Settings2,
  Share2,
  Sparkles,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { AnimatedAccordion } from "./motion";
import { Initials } from "./ui";
import { SessionKeeper } from "./session-keeper";
import { TamilTranslator } from "./tamil-translator";
import { clearScmUserStorage } from "@/lib/scm-browser";
import { signOut } from "@/app/auth/actions";
import type { ActorRole, Role } from "@/lib/catalog";

type Nav = [string, string, LucideIcon, Nav[]?];

const academics: Nav[] = [
  ["academic-years", "Academic years", CalendarDays],
  ["classes", "Classes", GraduationCap],
  ["batches", "Batches", UsersRound],
  ["syllabus", "Subjects & syllabus", BookOpen],
  ["teaching-assignments", "Teaching assignments", ClipboardList],
];

const adminMain: Nav[] = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["students", "Students", GraduationCap],
  ["staff", "Staff", UsersRound],
  ["academics", "Academic management", BookOpen, academics],
  ["attendance", "Attendance", ClipboardCheck],
  ["class-sessions", "Class sessions", ListChecks],
  ["syllabus-tracker", "Syllabus tracker", BookOpen],
  ["calendar", "Calendar & timetable", CalendarDays],
  ["exam-schedule", "Exam Schedule", CalendarClock],
  ["guidance-reports", "Guidance reports", FileCheck2],
  ["ai", "AI agents", Sparkles],
  ["reports", "Reports & analytics", ChartNoAxesCombined],
];

const staffMain: Nav[] = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["my-classes", "My classes", GraduationCap],
  ["attendance", "Attendance", ClipboardCheck],
  ["class-sessions", "Class sessions", ListChecks],
  ["syllabus", "Syllabus progress", BookOpen],
  ["upload-marks", "Upload marks", FileCheck2],
  ["school-marks", "School Marks", ClipboardList],
  ["student-observations", "Student observations", UsersRound],
  ["student-performance", "Student performance", Activity],
  ["guidance-reports", "Guidance reports", FileCheck2],
  ["calendar", "Calendar & timetable", CalendarDays],
  ["ai/assistant", "AI academic assistant", Sparkles],
];

const psychologistMain: Nav[] = [
  ["psychology/dashboard", "Dashboard", LayoutDashboard],
  ["psychology/students", "Students", GraduationCap],
  ["psychology/student-details", "Student Details", ClipboardList],
  ["psychology/assessment", "New Assessment", ClipboardPlus],
  ["psychology/history", "Assessment History", History],
  ["psychology/stress", "Stress Level Tracking", HeartPulse],
  ["psychology/guidance", "Guidance Reports", Files],
  ["psychology/followups", "Follow-up Management", CalendarClock],
  ["psychology/shared", "Shared Reports", Share2],
];

const adminManage: Nav[] = [
  ["notifications", "Notifications", Bell],
  ["settings", "Settings", Settings2],
  ["audit-logs", "Audit logs", History],
];

const staffManage: Nav[] = [
  ["notifications", "Notifications", Bell],
  ["profile", "Profile", UserRound],
];

const psychologistManage: Nav[] = [
  ["notifications", "Notifications", Bell],
  ["psychology/profile", "Profile", UserRound],
];

function activeRoute(current: string, target: string) {
  if (current === target || current.startsWith(target + "/")) return true;
  if (target === "staff" && (current === "psychologists" || current === "staff-permissions")) return true;
  if (target === "calendar" && current === "timetable") return true;
  if (target === "ai" && (current === "ai" || current.startsWith("ai/"))) return true;
  if (target === "reports" && (current === "reports" || current === "reporting" || current.startsWith("reports/") || current.startsWith("analytics/"))) return true;
  return false;
}

export type ShellNotification = {
  id: string;
  title: string;
  body?: string;
  published_at?: string;
  sender?: string;
  unread?: boolean;
};

export function Shell({
  role,
  actorRole,
  route,
  demo,
  institution,
  logoUrl,
  unreadNotifications = 0,
  unreadGuidanceReports = 0,
  notificationsPreview = [],
  onMarkNotificationsRead,
  name,
  tamilAccess = false,
  tamilEnabled = false,
  onToggleTamil,
  children,
}: {
  role: Role;
  actorRole?: ActorRole;
  route: string;
  demo: boolean;
  institution: string;
  logoUrl?: string;
  unreadNotifications?: number;
  unreadGuidanceReports?: number;
  notificationsPreview?: ShellNotification[];
  onMarkNotificationsRead?: () => void;
  name: string;
  tamilAccess?: boolean;
  tamilEnabled?: boolean;
  onToggleTamil?: () => void;
  children: ReactNode;
}) {
  const effectiveRole: ActorRole = actorRole ?? role;
  const base = (demo ? "/demo" : "") + "/" + role;
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [groupOverrides, setGroupOverrides] = useState<Partial<Record<string, boolean>>>({});
  const [logoFailed, setLogoFailed] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const bellWrapRef = useRef<HTMLDivElement>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);

  useScrollLock(mobile);

  const closeDrawer = useCallback((restoreFocus = false) => {
    setMobile(false);
    if (restoreFocus) {
      requestAnimationFrame(() => menuButtonRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  // Restore the active group's default expansion on navigation.
  useEffect(() => {
    setGroupOverrides({});
    setMobile(false);
    setBellOpen(false);
  }, [route]);

  // Close notification popover on outside click or Escape
  useEffect(() => {
    if (!bellOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(event.target as Node)) {
        setBellOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setBellOpen(false);
        requestAnimationFrame(() => bellButtonRef.current?.focus());
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [bellOpen]);

  // Close mobile drawer when viewport enters desktop breakpoint (> 820px)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 821px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMobile(false);
    };
    if (mq.matches) setMobile(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Manage Escape close, initial focus, and focus trap inside open mobile drawer
  useEffect(() => {
    if (!mobile) return;
    requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer(true);
        return;
      }
      if (event.key !== "Tab" || !sidebarRef.current) return;
      const focusables = Array.from(
        sidebarRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, mobile]);

  const main =
    effectiveRole === "admin"
      ? adminMain
      : effectiveRole === "psychologist"
        ? psychologistMain
        : staffMain;
  const manage =
    effectiveRole === "admin"
      ? adminManage
      : effectiveRole === "psychologist"
        ? psychologistManage
        : staffManage;

  const activeTitle =
    effectiveRole !== "psychologist" && (route === "ai" || route.startsWith("ai/"))
      ? "AI agents"
      : effectiveRole !== "psychologist" && (route === "reports" || route === "reporting" || route.startsWith("analytics/"))
        ? "Reports & analytics"
        : route === "psychologists"
          ? "Psychologist Management"
          : [...main, ...manage, ...academics].find(([slug]) => activeRoute(route, slug))?.[1] ??
          route.split("/").at(-1)?.replaceAll("-", " ");

  function nav([slug, title, Icon, links]: Nav) {
    const isActive = links ? links.some(([s]) => activeRoute(route, s)) : activeRoute(route, slug);
    const open = !collapsed && (groupOverrides[slug] ?? isActive);
    return (
      <div key={slug}>
        {links ? (
          <>
            <button
              type="button"
              className={"side-link " + (isActive ? "active" : "")}
              title={title}
              data-tooltip={collapsed ? title : undefined}
              onClick={() => {
                if (collapsed) setCollapsed(false);
                setGroupOverrides(value => ({ ...value, [slug]: !open }));
              }}
              aria-expanded={open}
            >
              <Icon size={19} />
              <span>{title}</span>
              <ChevronDown size={14} className="side-chevron" />
            </button>
            <AnimatedAccordion open={open} className="side-sub">
              {links.map(nav)}
            </AnimatedAccordion>
          </>
        ) : (
          <Link
            className={"side-link " + (isActive ? "active" : "")}
            aria-current={isActive ? "page" : undefined}
            title={title}
            data-tooltip={collapsed ? title : undefined}
            href={base + "/" + slug}
            onClick={() => closeDrawer(false)}
          >
            <Icon size={19} />
            <span>{title}</span>
            {slug === "notifications" && unreadNotifications > 0 && (
              <span className="nav-badge">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>
            )}
            {slug === "guidance-reports" && unreadGuidanceReports > 0 && (
              <span
                className="nav-badge"
                aria-label={`${unreadGuidanceReports} unread guidance ${unreadGuidanceReports === 1 ? "report" : "reports"}`}
              >
                {unreadGuidanceReports > 99 ? "99+" : unreadGuidanceReports}
              </span>
            )}
          </Link>
        )}
      </div>
    );
  }

  const roleLabel =
    effectiveRole === "admin"
      ? "Administrator"
      : effectiveRole === "psychologist"
        ? "Psychologist"
        : "Teaching staff";

  return (
    <div ref={workspaceRef} lang={tamilEnabled ? "ta" : undefined} className={"workspace " + (collapsed ? "sidebar-collapsed" : "")}>
      <TamilTranslator enabled={Boolean(tamilEnabled)} rootRef={workspaceRef} />
      <SessionKeeper demo={demo} portal={role} />
      {mobile && (
        <button
          type="button"
          className="mobile-scrim"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => closeDrawer(true)}
        />
      )}
      <aside
        ref={sidebarRef}
        className={"sidebar " + (mobile ? "sidebar-open" : "")}
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile || undefined}
        aria-label={mobile ? "Workspace navigation drawer" : undefined}
      >
        <div className="sidebar-brand">
          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar-mobile-close"
            aria-label="Close navigation"
            onClick={() => closeDrawer(true)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="school-switch">
          <span className="school-icon">
            {logoUrl && !logoFailed ? (
              <img
                src={logoUrl}
                alt={institution + " logo"}
                onError={() => setLogoFailed(true)}
                style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }}
              />
            ) : (
              <img
                src="/scm/icons/k2-icon-192.png"
                alt={institution + " logo"}
                style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }}
              />
            )}
          </span>
          <div>
            <strong>{institution}</strong>
            <small>
              {effectiveRole === "admin"
                ? "Administrator portal"
                : effectiveRole === "psychologist"
                  ? "Psychologist portal"
                  : "Staff portal"}
            </small>
          </div>
        </div>
        <nav className="side-menu" aria-label="Workspace navigation">
          <div className="side-caption">{effectiveRole === "psychologist" ? "Student Guidance" : "Workspace"}</div>
          {main.map(nav)}
          <div className="side-caption side-caption-secondary">Management</div>
          {manage.map(nav)}
        </nav>
        <div className="sidebar-bottom">
          <div className="mobile-account-card">
            <Initials name={name} />
            <div>
              <strong>{name}</strong>
              <small>{roleLabel}</small>
            </div>
          </div>
          {demo ? (
            <Link className="side-link" href="/" onClick={() => closeDrawer(false)}>
              <LogOut size={18} />
              <span>Exit demo</span>
            </Link>
          ) : (
            <form action={signOut} onSubmit={clearScmUserStorage}>
              <input type="hidden" name="role" value={role} />
              <button type="submit" className="side-link">
                <LogOut size={18} />
                <span>{effectiveRole === "psychologist" ? "Logout" : "Sign out"}</span>
              </button>
            </form>
          )}
          <button
            type="button"
            className="side-link collapse-button"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
            <span>Collapse sidebar</span>
          </button>
        </div>
      </aside>
      <div className="workspace-right" inert={mobile ? true : undefined}>
        <div className="workspace-watermark" aria-hidden="true" />
        <header className="topbar">
          <div className="topbar-path">
            <button
              ref={menuButtonRef}
              type="button"
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
            >
              <Menu size={22} />
            </button>
            <span>Workspace</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{activeTitle}</strong>
          </div>
          <div className="topbar-actions">
            {tamilAccess && onToggleTamil && (
              <button
                type="button"
                data-no-translate="true"
                className="button button-secondary"
                style={{ padding: "5px 10px", fontSize: ".75rem", minHeight: 32, borderRadius: 999 }}
                onClick={onToggleTamil}
                title={tamilEnabled ? "Switch to English" : "தமிழுக்கு மாற்று"}
                aria-label={tamilEnabled ? "Switch to English" : "Switch to Tamil"}
              >
                {tamilEnabled ? "தமிழ்" : "EN"}
              </button>
            )}
            {demo && (
              <>
                <span className="demo-badge">Demo workspace</span>
                <Link
                  className="demo-switch"
                  href={
                    effectiveRole === "admin"
                      ? "/demo/staff/dashboard"
                      : effectiveRole === "staff"
                        ? "/demo/staff/psychology/dashboard"
                        : "/demo/admin/dashboard"
                  }
                >
                  {effectiveRole === "admin"
                    ? "Switch to staff"
                    : effectiveRole === "staff"
                      ? "Switch to psychologist"
                      : "Switch to admin"}
                </Link>
              </>
            )}
            {effectiveRole !== "admin" ? (
              <div className="topbar-notification-wrap" ref={bellWrapRef}>
                <button
                  ref={bellButtonRef}
                  type="button"
                  className={"topbar-bell " + (unreadNotifications > 0 ? "has-unread" : "")}
                  aria-haspopup="dialog"
                  aria-expanded={bellOpen}
                  aria-label={
                    unreadNotifications > 0
                      ? `Notifications (${unreadNotifications} ${unreadNotifications === 1 ? "message is available" : "messages available"})`
                      : "Notifications (no new messages)"
                  }
                  title={
                    unreadNotifications > 0
                      ? `${unreadNotifications} ${unreadNotifications === 1 ? "message is available" : "messages available"}`
                      : "View notifications and messages"
                  }
                  onClick={() => setBellOpen(open => !open)}
                >
                  <span className="topbar-bell-icon">
                    <Bell size={16} aria-hidden="true" />
                    {unreadNotifications > 0 && (
                      <span className="notification-badge">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>
                    )}
                  </span>
                  <span className="topbar-bell-label">
                    {unreadNotifications > 0
                      ? `${unreadNotifications} ${unreadNotifications === 1 ? "message available" : "messages available"}`
                      : "Messages"}
                  </span>
                </button>
                {bellOpen && (
                  <div className="notification-popover" role="dialog" aria-label="Notifications preview">
                    <div className="notification-popover-head">
                      <strong>Messages &amp; Updates</strong>
                      <span className="notification-popover-count">
                        {unreadNotifications > 0 ? `${unreadNotifications} new` : "All caught up"}
                      </span>
                    </div>
                    {notificationsPreview.length ? (
                      <div className="notification-popover-list">
                        {notificationsPreview.map(item => (
                          <Link
                            key={item.id}
                            href={base + "/notifications"}
                            className={"notification-popover-item " + (item.unread ? "is-unread" : "")}
                            onClick={() => setBellOpen(false)}
                          >
                            <div className="notification-popover-title">
                              {item.unread && <span className="notification-popover-dot" aria-hidden="true" />}
                              <span>{item.title}</span>
                            </div>
                            {item.body && <p className="notification-popover-body">{item.body}</p>}
                            <span className="notification-popover-meta">
                              {item.sender ? `From ${item.sender}` : "Institutional update"}
                              {item.published_at ? ` · ${String(item.published_at).slice(0, 10)}` : ""}
                            </span>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <div className="notification-popover-empty">
                        No messages or updates right now.
                      </div>
                    )}
                    <div className="notification-popover-foot">
                      {unreadNotifications > 0 && onMarkNotificationsRead ? (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => onMarkNotificationsRead()}
                        >
                          Mark as read
                        </button>
                      ) : (
                        <span style={{ fontSize: ".75rem", color: "var(--muted)" }}>Up to date</span>
                      )}
                      <Link
                        className="text-link"
                        href={base + "/notifications"}
                        onClick={() => setBellOpen(false)}
                      >
                        Open inbox
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href={base + "/notifications"}
                className="icon-button"
                aria-label={
                  unreadNotifications > 0
                    ? `Notifications (${unreadNotifications} ${unreadNotifications === 1 ? "message is available" : "messages available"})`
                    : "Notifications"
                }
                title={
                  unreadNotifications > 0
                    ? `${unreadNotifications} ${unreadNotifications === 1 ? "message is available" : "messages available"}`
                    : "Notifications"
                }
              >
                <Bell size={19} />
                {unreadNotifications > 0 && (
                  <span className="notification-badge">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>
                )}
              </Link>
            )}
            <div className="account" title={`${name} (${roleLabel})`}>
              <Initials name={name} />
              <div>
                <strong>{name}</strong>
                <small>{roleLabel}</small>
              </div>
            </div>
          </div>
        </header>
        <main className="workspace-main">{children}</main>
      </div>
    </div>
  );
}
