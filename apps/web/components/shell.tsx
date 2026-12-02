"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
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
import { Brand } from "./brand";
import { Initials } from "./ui";
import { SessionKeeper } from "./session-keeper";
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
  ["assignments", "Assignments", ClipboardList],
  ["calendar", "Calendar & timetable", CalendarDays],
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
  ["student-observations", "Student observations", UsersRound],
  ["student-performance", "Student performance", Activity],
  ["guidance-reports", "Guidance reports", FileCheck2],
  ["calendar", "Calendar & timetable", CalendarDays],
  ["ai/assistant", "AI academic assistant", Sparkles],
];

const psychologistMain: Nav[] = [
  ["psychology/dashboard", "Dashboard", LayoutDashboard],
  ["psychology/students", "Students", GraduationCap],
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
  if (target === "reports" && (current === "reports" || current === "reporting" || current.startsWith("reports/") || current.startsWith("analytics/") || current === "report-templates")) return true;
  return false;
}

export function Shell({
  role,
  actorRole,
  route,
  demo,
  institution,
  logoUrl,
  unreadNotifications = 0,
  name,
  children,
}: {
  role: Role;
  actorRole?: ActorRole;
  route: string;
  demo: boolean;
  institution: string;
  logoUrl?: string;
  unreadNotifications?: number;
  name: string;
  children: ReactNode;
}) {
  const effectiveRole: ActorRole = actorRole ?? role;
  const base = (demo ? "/demo" : "") + "/" + role;
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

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
      : effectiveRole !== "psychologist" && (route === "reports" || route === "reporting" || route.startsWith("analytics/") || route === "report-templates")
        ? "Reports & analytics"
        : route === "psychologists"
          ? "Psychologist Management"
          : [...main, ...manage, ...academics].find(([slug]) => activeRoute(route, slug))?.[1] ??
          route.split("/").at(-1)?.replaceAll("-", " ");

  function nav([slug, title, Icon, links]: Nav) {
    const isActive = links ? links.some(([s]) => activeRoute(route, s)) : activeRoute(route, slug);
    const open = expanded.includes(slug) || isActive;
    return (
      <div key={slug}>
        {links ? (
          <>
            <button
              className={"side-link " + (isActive ? "active" : "")}
              title={title}
              onClick={() => {
                if (collapsed) setCollapsed(false);
                setExpanded(value => (value.includes(slug) ? value.filter(item => item !== slug) : [...value, slug]));
              }}
              aria-expanded={open}
            >
              <Icon size={19} />
              <span>{title}</span>
              <ChevronDown size={14} className="side-chevron" />
            </button>
            {open && !collapsed && <div className="side-sub">{links.map(nav)}</div>}
          </>
        ) : (
          <Link
            className={"side-link " + (isActive ? "active" : "")}
            aria-current={isActive ? "page" : undefined}
            title={title}
            href={base + "/" + slug}
            onClick={() => setMobile(false)}
          >
            <Icon size={19} />
            <span>{title}</span>
            {slug === "notifications" && unreadNotifications > 0 && (
              <span className="nav-badge">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>
            )}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={"workspace " + (collapsed ? "sidebar-collapsed" : "")}>
      <SessionKeeper demo={demo} portal={role} />
      {mobile && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
      <aside className={"sidebar " + (mobile ? "sidebar-open" : "")}>
        <div className="sidebar-brand">
          <Brand dark compact={collapsed} />
          <button className="sidebar-mobile-close" aria-label="Close navigation" onClick={() => setMobile(false)}>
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
              <GraduationCap size={18} />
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
          {demo ? (
            <Link className="side-link" href="/">
              <LogOut size={18} />
              <span>Exit demo</span>
            </Link>
          ) : (
            <form action={signOut}>
              <input type="hidden" name="role" value={role} />
              <button className="side-link">
                <LogOut size={18} />
                <span>{effectiveRole === "psychologist" ? "Logout" : "Sign out"}</span>
              </button>
            </form>
          )}
          <button
            className="side-link collapse-button"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
            <span>Collapse sidebar</span>
          </button>
        </div>
      </aside>
      <div className="workspace-right">
        <header className="topbar">
          <div className="topbar-path">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}>
              <Menu size={23} />
            </button>
            <span>Workspace</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{activeTitle}</strong>
          </div>
          <div className="topbar-actions">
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
            <div className="account">
              <Initials name={name} />
              <div>
                <strong>{name}</strong>
                <small>
                  {effectiveRole === "admin"
                    ? "Administrator"
                    : effectiveRole === "psychologist"
                      ? "Psychologist"
                      : "Teaching staff"}
                </small>
              </div>
            </div>
          </div>
        </header>
        <main className="workspace-main">{children}</main>
      </div>
    </div>
  );
}
