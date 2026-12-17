"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, CalendarDays, CalendarClock, ChartNoAxesCombined, ClipboardCheck, ClipboardList, Layers, Plus, Sparkles, UsersRound } from "lucide-react";
import { list, rowName, type Data } from "@/lib/catalog";
import { academicDate, academicDateTime, attendance, average, dateKey, inRange, relativeDate, scope, subjectBreakdown, syllabusProgress, type Filters } from "@/lib/metrics";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { scheduledSchoolExams } from "@/lib/exam-schedule";
import { AnimatedProgressBar } from "./motion";
import { StaffSyllabusTargets } from "./staff-syllabus-targets";
import { Empty, Status } from "./ui";
import "./staff-dashboard.css";

const percent = (value: number | null) => value === null ? "—" : `${value}%`;
export function StaffDashboard({ data, name, base, staffId, demo, filters, filtersOpen, toggleFilters, filterBar, trend, metricPicker }: {
  data: Data; name: string; base: string; staffId?: string | null; demo: boolean; filters: Filters;
  filtersOpen: boolean; toggleFilters: () => void; filterBar: ReactNode; trend: ReactNode; metricPicker: ReactNode;
}) {
  const settings = list(data, "institution_settings")[0];
  const timezone = String(settings?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);
  const effectiveFilters: Filters = { ...filters, staffId: staffId ?? filters.staffId };
  const scoped = scope(data, effectiveFilters), current = scope(data, { ...effectiveFilters, from: today, to: today });
  const subjects = subjectBreakdown(data, scoped);
  const handled = resolveStaffSubjectScope(data, staffId, name).handledSubjects;
  const targets = list(data, "syllabus_targets");
  const actual = syllabusProgress(data, scoped.progress, scoped.assignments);
  const planned = average(scoped.assignments.flatMap(assignment => {
    const target = targets.filter(row => row.staff_assignment_id === assignment.id && String(row.target_on) <= (filters.to ?? today)).sort((a, b) => String(b.target_on).localeCompare(String(a.target_on)))[0];
    return target ? [Number(target.target_completion)] : [];
  }));
  const overdue = scoped.progress.filter(row => row.target_on && String(row.target_on) < today && Number(row.completion) < 100);
  const deadlines = scoped.progress.filter(row => row.target_on && String(row.target_on) >= today && Number(row.completion) < 100).sort((a, b) => String(a.target_on).localeCompare(String(b.target_on))).slice(0, 4);
  const scheduled = current.scheduled.filter(row => row.status !== "cancelled");
  const pending = scoped.scheduled.filter(row => row.status !== "cancelled" && String(row.starts_at).slice(0, 10) <= today && !scoped.sessions.some(session => session.timetable_id === row.id));
  const events = [...list(data, "calendar_events"), ...scoped.scheduled.filter(row => row.status !== "cancelled").map(row => ({ ...row, event_type: "class", title: row.title, starts_at: row.starts_at }))].filter(row => inRange(row.starts_at, today, relativeDate(today, 60))).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at))).slice(0, 5);
  const schoolExams = scheduledSchoolExams(data, today, 60);
  const actions = [
    { title: "Attendance", detail: "Mark your class", href: "attendance", Icon: ClipboardCheck },
    { title: "Class session", detail: "Record the lesson", href: "class-sessions", Icon: ClipboardList },
    { title: "Syllabus", detail: "Track your coverage", href: "syllabus", Icon: BookOpen },
    { title: "Timetable", detail: "Plan your teaching", href: "timetable", Icon: CalendarDays },
    { title: "Ask AI assistant", detail: "Explore academic insights", href: "ai/assistant", Icon: Sparkles },
  ];
  return <div className="dashboard staff-dashboard">
    <header className="sd-welcome">
      <div className="sd-welcome-copy"><span className="sd-eyebrow">YOUR TEACHING WORKSPACE</span><h1>Dashboard</h1><p>Welcome back, {name.split(" ")[0]}. Here’s your teaching day at a glance.</p><span className="sd-date"><CalendarDays size={15} />{academicDate(new Date(), timezone, true)}</span></div>
      <div className="sd-welcome-actions"><Link className="button" href={`${base}/class-sessions?create=1`}><Plus size={17} />Record session</Link><button type="button" className="button sd-filter-toggle" aria-expanded={filtersOpen} aria-controls="staff-dashboard-filters" onClick={toggleFilters}><Layers size={16} />Filters</button></div>
    </header>
    {filtersOpen && <div id="staff-dashboard-filters" className="sd-filter-panel">{filterBar}</div>}

    <nav className="sd-actions" aria-label="Teaching quick actions">{actions.map(({ title, detail, href, Icon }) => <Link href={`${base}/${href}`} key={href}><span className="sd-action-icon"><Icon size={21} /></span><span><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight size={16} className="sd-action-arrow" /></Link>)}</nav>

    <section aria-labelledby="sd-overview-title" className="sd-section"><div className="sd-section-heading"><span className="sd-section-icon"><ChartNoAxesCombined size={19} /></span><div><h2 id="sd-overview-title">Your teaching overview</h2><p>A clear picture of your classes and students</p></div></div>
      <div className="sd-stats">{[
        { label: "Assigned batches", value: new Set(scoped.assignments.map(row => row.batch_id)).size, note: "Across your teaching allocation", Icon: Layers, href: "timetable" },
        { label: "Students", value: scoped.students.length, note: "In the selected academic scope", Icon: UsersRound, href: "students" },
        { label: "Attendance", value: percent(attendance(scoped.records, settings).rate), note: "Recorded attendance rate", Icon: ClipboardCheck, href: "attendance" },
        { label: "Completed today", value: current.sessions.length, note: "Sessions recorded for today", Icon: BookOpen, href: "class-sessions" },
      ].map(({ label, value, note, Icon, href }) => <Link className="sd-stat" href={`${base}/${href}`} key={label}><div><span>{label}</span><Icon size={20} /></div><strong>{value}</strong><small>{note}</small></Link>)}</div>
      <div className="sd-grid"><section className="panel sd-panel"><div className="sd-panel-heading"><span className="sd-panel-icon"><ChartNoAxesCombined size={20} /></span><div><h3>Subject performance</h3><p>Average finalized score and weighted syllabus progress</p></div></div>{handled.length > 0 && <div className="sd-subject-tags">{handled.map(subject => <span key={subject.id}>{subject.name}</span>)}</div>}{subjects.length ? <div className="subject-rows">{subjects.slice(0, 8).map(row => <div key={row.name}><span>{row.name}</span><AnimatedProgressBar percentage={row["Average score"] ?? 0} label={`${row.name} average score`} /><strong>{percent(row["Average score"])}</strong><small>{percent(row.Syllabus)} syllabus</small></div>)}</div> : <Empty title="Your subject insights will appear here" text="Record sessions or assessments to see progress." />}</section>
      <section className="panel sd-panel sd-panel-red" aria-labelledby="staff-upcoming-events">
        <div className="sd-panel-heading"><span className="sd-panel-icon"><CalendarDays size={20} /></span>
          <div><h3 id="staff-upcoming-events">Upcoming events</h3><p>School exams, classes, and deadlines</p></div>
          <Link className="text-link" href={`${base}/calendar`}>Calendar<ArrowUpRight size={14} /></Link>
        </div>
        {schoolExams.length || events.length ? <div className="event-rows">
          {schoolExams.map(exam => <div key={`school-exam/${exam.id}`} className="sd-exam-highlight">
            <span className="small-icon sd-exam-icon"><CalendarClock size={17} /></span>
            <div>
              <strong>{exam.when} · {exam.subject} exam</strong>
              <small>{exam.school} · {rowName(data, "classes", exam.classId)} · {academicDate(new Date(exam.examOn + "T12:00:00Z"), "UTC")}{exam.time && ` · ${exam.time}`}</small>
            </div>
            <span className="sd-exam-badge">School exam</span>
          </div>)}
          {events.map(row => <div key={row.id}>
            <span className="small-icon cobalt"><CalendarDays size={17} /></span>
            <div><strong>{String(row.title)}</strong><small>{academicDateTime(row.starts_at, timezone)}</small></div>
            <Status value={row.event_type} />
          </div>)}
        </div> : <Empty title="No upcoming events" text="New classes and academy dates will appear here." />}
      </section></div>
    </section>

    <section aria-labelledby="sd-attendance-title" className="sd-section"><div className="sd-section-heading"><span className="sd-section-icon"><ClipboardCheck size={19} /></span><div><h2 id="sd-attendance-title">Attendance & daily activity</h2><p>Follow participation and keep session records up to date</p></div></div><div className="sd-grid"><section className="panel sd-panel"><div className="sd-panel-heading"><span className="sd-panel-icon"><ChartNoAxesCombined size={20} /></span><div><h3>Academic trends</h3><p>Weekly trends for the selected academic scope</p></div>{metricPicker}</div>{trend}</section>
      <section className="panel sd-panel sd-today"><div className="sd-panel-heading"><span className="sd-panel-icon"><CalendarClock size={20} /></span><div><h3>Today at a glance</h3><p>Classes and work that need your attention</p></div></div><div className="snapshot">{[
        { label: "Scheduled classes", count: scheduled.length, href: "calendar", Icon: CalendarDays },
        { label: "Completed sessions", count: current.sessions.length, href: "class-sessions", Icon: ClipboardCheck },
        { label: "Pending session records", count: pending.length, href: "class-sessions", Icon: ClipboardList },
      ].map(({ label, count, href, Icon }) => <Link href={`${base}/${href}`} key={label}><span className="small-icon cobalt"><Icon size={17} /></span><span>{label}</span><strong>{count}</strong><ArrowUpRight size={15} /></Link>)}</div></section></div></section>

    <section aria-labelledby="sd-syllabus-title" className="sd-section"><div className="sd-section-heading"><span className="sd-section-icon"><BookOpen size={19} /></span><div><h2 id="sd-syllabus-title">Syllabus & next steps</h2><p>Keep your coverage and upcoming targets in focus</p></div></div><div className="sd-grid"><section className="panel sd-panel"><div className="sd-panel-heading"><span className="sd-panel-icon"><BookOpen size={20} /></span><div><h3>Teaching progress against target</h3><p>Weighted topic completion across assigned classes</p></div></div><div className="sd-progress"><div><span>Actual completion</span><strong>{percent(actual)}</strong><AnimatedProgressBar percentage={actual ?? 0} label="Actual syllabus completion" /></div><div><span>Planned completion</span><strong>{percent(planned)}</strong><AnimatedProgressBar percentage={planned ?? 0} label="Planned syllabus completion" /></div></div><Link className="sd-target-note" href={`${base}/syllabus`}><span>{overdue.length} topics past target</span><span>Review syllabus <ArrowUpRight size={15} /></span></Link></section>
      <section className="panel sd-panel sd-panel-red"><div className="sd-panel-heading"><span className="sd-panel-icon"><CalendarClock size={20} /></span><div><h3>Syllabus deadlines</h3><p>Upcoming targets in your syllabus</p></div></div>{deadlines.length ? <div className="event-rows">{deadlines.map(row => <div key={row.id}><span className="small-icon crimson"><BookOpen size={17} /></span><div><strong>{rowName(data, "topics", row.topic_id)}</strong><small>Target {academicDate(new Date(String(row.target_on).slice(0, 10) + "T12:00:00Z"), "UTC")}</small></div></div>)}</div> : <Empty title="No upcoming syllabus deadlines" text="Your next scheduled topic targets will appear here." />}</section></div></section>
    <StaffSyllabusTargets data={data} assignments={scoped.assignments.filter(a => a.staff_id === (staffId ?? list(data, "staff")[0]?.id))} />
    {demo && <p className="demo-foot">Northview Academy is a fictional institution. All records in this workspace are demonstration data.</p>}
  </div>;
}
