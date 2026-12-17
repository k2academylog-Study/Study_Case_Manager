"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  Filter,
  Search,
  UsersRound,
} from "lucide-react";
import { list, type Data } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import { practiceModeTracker } from "@/lib/practice-coverage";
import { downloadCsv } from "@/lib/spreadsheet";
import {
  buildSyllabusTrackerData,
  shiftAnchorDate,
  type TrackerPeriod,
} from "@/lib/syllabus-tracker";
import { AnimatedProgressBar } from "./motion";
import type { RunCommand } from "./records";
import { SyllabusTrackerPlans } from "./syllabus-tracker-plans";
import { Empty, Initials, Notice, PageHeading } from "./ui";

export function SyllabusTracker({ data, run }: { data: Data; run: RunCommand }) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const [period, setPeriod] = useState<TrackerPeriod>("day");
  const [anchorDate, setAnchorDate] = useState<string>(today);
  const [allDates, setAllDates] = useState<boolean>(false);
  const [classId, setClassId] = useState<string>("");
  const [batchId, setBatchId] = useState<string>("");
  const [staffId, setStaffId] = useState<string>("");
  const [subjectId, setSubjectId] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [modeFilter, setModeFilter] = useState<"all" | "pending" | "completed">("all");
  const [completedCollapsed, setCompletedCollapsed] = useState<boolean>(false);
  const [modeTrackerCollapsed, setModeTrackerCollapsed] = useState<boolean>(false);

  const classes = useMemo(
    () => list(data, "classes").slice().sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true })),
    [data]
  );
  const batches = useMemo(
    () =>
      list(data, "batches")
        .filter(b => !classId || b.class_id === classId)
        .slice()
        .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data, classId]
  );
  const staffList = useMemo(
    () =>
      list(data, "staff")
        .filter(s => s.active !== false)
        .slice()
        .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data]
  );
  const subjects = useMemo(
    () => list(data, "subjects").slice().sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data]
  );

  const tracker = useMemo(
    () =>
      buildSyllabusTrackerData(
        data,
        { period, anchorDate, allDates, classId, batchId, staffId, subjectId, search },
        timezone
      ),
    [data, period, anchorDate, allDates, classId, batchId, staffId, subjectId, search, timezone]
  );

  const modeTracker = useMemo(
    () =>
      practiceModeTracker(
        data,
        { classId, batchId, staffId, subjectId, search },
        allDates ? "9999-12-31" : tracker.range.to
      ),
    [data, classId, batchId, staffId, subjectId, search, allDates, tracker.range.to]
  );

  const visibleModeRows = useMemo(() => {
    if (modeFilter === "completed") return modeTracker.rows.filter(r => r.allConducted);
    if (modeFilter === "pending") return modeTracker.rows.filter(r => !r.allConducted);
    return modeTracker.rows;
  }, [modeFilter, modeTracker.rows]);

  const modeCompletedCount = modeTracker.rows.filter(r => r.allConducted).length;
  const modePendingCount = modeTracker.rows.length - modeCompletedCount;
  const completedChaptersTotal = tracker.completedSyllabus.filter(r => r.chapterCompleted).length;
  const completedTopicsTotal = tracker.completedSyllabus.reduce((sum, r) => sum + r.completedTopicsCount, 0);

  const hasFilters = Boolean(classId || batchId || staffId || subjectId || search.trim() || allDates);

  function exportCsv() {
    const columns = [
      "Date",
      "Staff",
      "Subject",
      "Class",
      "Batch",
      "Duration (mins)",
      "Chapters",
      "Completed Topics",
      "Completed Subtopics",
      "In Progress Topics",
      "In Progress Subtopics",
      "Notes",
    ];
    const rows = tracker.entries.map(e => [
      e.date,
      e.staffName,
      e.subjectName,
      e.className,
      e.batchName,
      e.durationMinutes,
      e.chapters.join("; "),
      e.completedTopics.join("; "),
      e.completedSubtopics.join("; "),
      e.inProgressTopics.join("; "),
      e.inProgressSubtopics.join("; "),
      e.notes,
    ]);
    downloadCsv(`syllabus-tracker-${period}-${anchorDate}`, columns, rows);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeading
        title="Syllabus tracker"
        detail="Plan weekly and monthly syllabus coverage and compare targets with staff teaching records."
      >
        <button
          type="button"
          className="button button-secondary"
          onClick={exportCsv}
          disabled={tracker.entries.length === 0}
        >
          <Download size={15} /> Export CSV
        </button>
      </PageHeading>

      {/* Period Switcher + Filters */}
      <section className="panel padded-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div
            role="tablist"
            aria-label="Syllabus tracker period"
            style={{
              display: "inline-flex",
              background: "#f1f5f9",
              padding: 3,
              borderRadius: 8,
              border: "1px solid #e2e8f0",
            }}
          >
            {([
              ["day", "Day wise"],
              ["week", "Week wise"],
              ["month", "Month wise"],
            ] as const).map(([key, label]) => {
              const active = !allDates && period === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setPeriod(key);
                    setAllDates(false);
                  }}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    fontSize: ".84rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: active ? "#ffffff" : "transparent",
                    color: active ? "var(--cobalt)" : "#64748b",
                    boxShadow: active ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                  }}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={allDates}
              onClick={() => setAllDates(prev => !prev)}
              style={{
                padding: "6px 14px",
                borderRadius: 6,
                border: "none",
                fontSize: ".84rem",
                fontWeight: 700,
                cursor: "pointer",
                background: allDates ? "#ffffff" : "transparent",
                color: allDates ? "var(--cobalt)" : "#64748b",
                boxShadow: allDates ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
              }}
            >
              All dates
            </button>
          </div>

          {!allDates && (
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                className="button button-ghost"
                aria-label="Previous period"
                onClick={() => setAnchorDate(shiftAnchorDate(period, anchorDate, -1))}
                style={{ padding: "6px 10px" }}
              >
                <ChevronLeft size={16} />
              </button>

              {period === "month" ? (
                <input
                  type="month"
                  aria-label="Select month"
                  value={anchorDate.slice(0, 7)}
                  onChange={e => e.target.value && setAnchorDate(`${e.target.value}-01`)}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".85rem", fontWeight: 600 }}
                />
              ) : (
                <input
                  type="date"
                  aria-label="Select date"
                  value={anchorDate}
                  onChange={e => e.target.value && setAnchorDate(e.target.value)}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".85rem", fontWeight: 600 }}
                />
              )}

              <button
                type="button"
                className="button button-ghost"
                aria-label="Next period"
                onClick={() => setAnchorDate(shiftAnchorDate(period, anchorDate, 1))}
                style={{ padding: "6px 10px" }}
              >
                <ChevronRight size={16} />
              </button>

              <button
                type="button"
                className="button button-secondary"
                onClick={() => setAnchorDate(today)}
                style={{ padding: "5px 12px", fontSize: ".8rem" }}
              >
                Today
              </button>

              <span style={{ fontSize: ".84rem", fontWeight: 700, color: "var(--cobalt-dark)", background: "var(--cobalt-soft)", padding: "5px 11px", borderRadius: 999 }}>
                {tracker.range.label}
              </span>
            </div>
          )}
        </div>

        {/* 4-Dimension Scope Filters: Class, Batch, Staff, Subject + Search */}
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>
            <Filter size={14} /> Filters:
          </span>

          <select
            aria-label="Filter by class"
            value={classId}
            onChange={e => {
              const nextClass = e.target.value;
              setClassId(nextClass);
              if (batchId && !list(data, "batches").some(b => b.id === batchId && (!nextClass || b.class_id === nextClass))) {
                setBatchId("");
              }
            }}
          >
            <option value="">All classes</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>{String(c.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter by batch"
            value={batchId}
            onChange={e => setBatchId(e.target.value)}
          >
            <option value="">All batches</option>
            {batches.map(b => (
              <option key={b.id} value={b.id}>{String(b.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter by staff"
            value={staffId}
            onChange={e => setStaffId(e.target.value)}
          >
            <option value="">All staff</option>
            {staffList.map(s => (
              <option key={s.id} value={s.id}>{String(s.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter by subject"
            value={subjectId}
            onChange={e => setSubjectId(e.target.value)}
          >
            <option value="">All subjects</option>
            {subjects.map(sub => (
              <option key={sub.id} value={sub.id}>{String(sub.name)}</option>
            ))}
          </select>

          <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 280 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#64748b" }} />
            <input
              type="text"
              aria-label="Search chapter, topic, subtopic, or teacher"
              placeholder="Search chapter, topic, subtopic…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: "100%", paddingLeft: 30 }}
            />
          </div>

          {hasFilters && (
            <button
              type="button"
              className="button button-ghost"
              onClick={() => {
                setClassId("");
                setBatchId("");
                setStaffId("");
                setSubjectId("");
                setSearch("");
                setAllDates(false);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      <SyllabusTrackerPlans key={`${period}/${tracker.range.from}/${allDates}`} data={data}
        period={allDates || period === "day" ? null : period} range={tracker.range}
        classId={classId} batchId={batchId} subjectId={subjectId} run={run} />

      {/* Period Summary KPIs */}
      <div className="stats-grid" style={{ marginBottom: 0 }}>
        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)",
            borderColor: "var(--cobalt-line)",
            borderLeft: "4px solid var(--cobalt)",
            boxShadow: "0 6px 16px rgba(29, 78, 216, 0.08)",
          }}
        >
          <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
            <CalendarDays size={20} />
          </span>
          <span className="stat-label" style={{ color: "var(--navy)" }}>
            Teaching logs ({allDates ? "All" : period})
          </span>
          <strong style={{ color: "var(--cobalt-dark)" }}>{tracker.kpis.sessionsLogged}</strong>
          <span className="stat-note">
            {tracker.kpis.activeTeachers} active {tracker.kpis.activeTeachers === 1 ? "teacher" : "teachers"} logged
          </span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #ecfdf5 100%)",
            borderColor: "#bdeed3",
            borderLeft: "4px solid #10b981",
            boxShadow: "0 6px 16px rgba(16, 185, 129, 0.08)",
            animationDelay: "50ms",
          }}
        >
          <span className="feature-icon" style={{ background: "#d1fae5", color: "#047857" }}>
            <CheckCircle2 size={20} />
          </span>
          <span className="stat-label" style={{ color: "#065f46" }}>
            Completed items logged
          </span>
          <strong style={{ color: "#059669" }}>{tracker.kpis.completedEntries}</strong>
          <span className="stat-note">Topics &amp; subtopics completed in period</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #fffbeb 100%)",
            borderColor: "#fde68a",
            borderLeft: "4px solid #f59e0b",
            boxShadow: "0 6px 16px rgba(245, 158, 11, 0.08)",
            animationDelay: "100ms",
          }}
        >
          <span className="feature-icon" style={{ background: "#fef3c7", color: "#b45309" }}>
            <Clock size={20} />
          </span>
          <span className="stat-label" style={{ color: "#92400e" }}>
            In progress items
          </span>
          <strong style={{ color: "#d97706" }}>{tracker.kpis.inProgressEntries}</strong>
          <span className="stat-note">Taught, pending full completion</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)",
            borderColor: "#bfdbfe",
            borderLeft: "4px solid #2563eb",
            boxShadow: "0 6px 16px rgba(37, 99, 235, 0.08)",
            animationDelay: "150ms",
          }}
        >
          <span className="feature-icon" style={{ background: "#dbeafe", color: "#1d4ed8" }}>
            <BookOpen size={20} />
          </span>
          <span className="stat-label" style={{ color: "#1e40af" }}>
            Weighted syllabus progress
          </span>
          <strong style={{ color: "#1d4ed8" }}>
            {tracker.kpis.overallCompletion === null ? "—" : `${tracker.kpis.overallCompletion}%`}
          </strong>
          <span className="stat-note">
            {tracker.summaries.length} scoped teaching {tracker.summaries.length === 1 ? "assignment" : "assignments"}
          </span>
        </div>
      </div>

      {/* Daily Teaching Feed (every day teachers record what they taught) */}
      <section className="panel padded-panel">
        <div className="panel-head" style={{ marginBottom: 14 }}>
          <div>
            <h2>Daily teaching log</h2>
            <p>
              Topics and subtopics entered daily by teachers across attendance and class sessions
              {!allDates ? ` · ${tracker.range.label}` : " · All recorded dates"}
            </p>
          </div>
          {!allDates && tracker.entries.length === 0 && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setAllDates(true)}
            >
              Show all dates
            </button>
          )}
        </div>

        {tracker.dayGroups.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {tracker.dayGroups.map(group => (
              <div key={group.date} style={{ border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden" }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 14px",
                    background: "#f8fafc",
                    borderBottom: "1px solid #e2e8f0",
                  }}
                >
                  <strong style={{ fontSize: ".92rem", color: "#0f172a" }}>{group.label}</strong>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: ".76rem", fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)" }}>
                      {group.entries.length} {group.entries.length === 1 ? "session" : "sessions"}
                    </span>
                    {group.completedCount > 0 && (
                      <span style={{ fontSize: ".76rem", fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                        {group.completedCount} completed
                      </span>
                    )}
                    {group.inProgressCount > 0 && (
                      <span style={{ fontSize: ".76rem", fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                        {group.inProgressCount} in progress
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column" }}>
                  {group.entries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      style={{
                        padding: "12px 14px",
                        borderTop: idx > 0 ? "1px solid #f1f5f9" : "none",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        background: "#ffffff",
                      }}
                    >
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                          <span className="person-cell">
                            <Initials name={entry.staffName} />
                            <strong>{entry.staffName}</strong>
                          </span>
                          <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".78rem" }}>
                            {entry.subjectName}
                          </span>
                          <span style={{ padding: "2px 8px", borderRadius: 6, background: "#f1f5f9", color: "#1e293b", fontWeight: 600, fontSize: ".78rem" }}>
                            {entry.className} · {entry.batchName}
                          </span>
                          {entry.chapters.map(ch => (
                            <span key={ch} style={{ padding: "2px 8px", borderRadius: 6, background: "#eff6ff", color: "#1d4ed8", fontWeight: 600, fontSize: ".76rem" }}>
                              {ch}
                            </span>
                          ))}
                          {entry.revision && (
                            <span style={{ padding: "2px 7px", borderRadius: 999, background: "#f1f5f9", color: "#475569", fontWeight: 600, fontSize: ".72rem" }}>
                              Revision
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: ".78rem", color: "#64748b", display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Clock size={13} /> {entry.durationMinutes} mins
                        </span>
                      </div>

                      {(entry.completedTopics.length > 0 || entry.completedSubtopics.length > 0) && (
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: ".76rem", fontWeight: 700, color: "#15803d" }}>Completed:</span>
                          {entry.completedTopics.map(tp => (
                            <span key={`ct-${tp}`} style={{ fontSize: ".76rem", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#dcfce7", color: "#166534", border: "1px solid #bbf7d0" }}>
                              Topic: {tp}
                            </span>
                          ))}
                          {entry.completedSubtopics.map(st => (
                            <span key={`cs-${st}`} style={{ fontSize: ".76rem", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0" }}>
                              {st}
                            </span>
                          ))}
                        </div>
                      )}

                      {(entry.inProgressTopics.length > 0 || entry.inProgressSubtopics.length > 0) && (
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: ".76rem", fontWeight: 700, color: "#b45309" }}>Taught · In Progress (not finished in day):</span>
                          {entry.inProgressTopics.map(tp => (
                            <span key={`it-${tp}`} style={{ fontSize: ".76rem", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" }}>
                              Topic: {tp}
                            </span>
                          ))}
                          {entry.inProgressSubtopics.map(st => (
                            <span key={`is-${st}`} style={{ fontSize: ".76rem", fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#fffbeb", color: "#b45309", border: "1px solid #fcd34d" }}>
                              {st}
                            </span>
                          ))}
                        </div>
                      )}

                      {entry.completedTopics.length === 0 &&
                        entry.completedSubtopics.length === 0 &&
                        entry.inProgressTopics.length === 0 &&
                        entry.inProgressSubtopics.length === 0 && (
                          <p style={{ margin: 0, fontSize: ".8rem", color: "#64748b" }}>
                            {entry.notes ? entry.notes : "Attendance recorded without topic selection."}
                          </p>
                        )}

                      {entry.notes &&
                        (entry.completedTopics.length > 0 ||
                          entry.completedSubtopics.length > 0 ||
                          entry.inProgressTopics.length > 0 ||
                          entry.inProgressSubtopics.length > 0) && (
                          <small style={{ color: "#475569", fontSize: ".78rem" }}>
                            <strong>Notes:</strong> {entry.notes}
                          </small>
                        )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="No teaching entries for this period"
            text="Try switching between Day wise, Week wise, Month wise, or All dates, or adjust your Class, Batch, Staff, and Subject filters."
          />
        )}
      </section>

      {/* Overall Syllabus Progress by Teacher, Subject, Class & Batch */}
      <section className="panel padded-panel">
        <div className="panel-head" style={{ marginBottom: 12 }}>
          <div>
            <h2>Syllabus coverage by teacher &amp; subject</h2>
            <p>Cumulative chapter and topic completion across selected filters</p>
          </div>
          <span className="feature-icon cobalt"><UsersRound size={18} /></span>
        </div>

        {tracker.summaries.length > 0 ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Staff member</th>
                  <th>Subject</th>
                  <th>Class &amp; Batch</th>
                  <th>Sessions ({allDates ? "All" : period})</th>
                  <th>Chapters completed</th>
                  <th>Topics covered</th>
                  <th>Syllabus progress</th>
                </tr>
              </thead>
              <tbody>
                {tracker.summaries.map(row => (
                  <tr key={row.assignmentId}>
                    <td>
                      <span className="person-cell">
                        <Initials name={row.staffName} />
                        <strong>{row.staffName}</strong>
                      </span>
                    </td>
                    <td>
                      <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".8rem" }}>
                        {row.subjectName}
                      </span>
                    </td>
                    <td>{row.className} · {row.batchName}</td>
                    <td>{row.sessionsInPeriod}</td>
                    <td>
                      <strong>{row.completedChapters}</strong> / {row.totalChapters}
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700, color: "#15803d" }}>
                          {row.completedTopics} / {row.totalTopics}
                        </span>
                        {row.inProgressTopics > 0 && (
                          <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                            {row.inProgressTopics} in progress
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ minWidth: 160 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <AnimatedProgressBar
                            percentage={row.completionPercent ?? 0}
                            label={`${row.staffName} ${row.subjectName} syllabus completion`}
                          />
                        </div>
                        <strong style={{ fontSize: ".82rem", minWidth: 38, textAlign: "right" }}>
                          {row.completionPercent === null ? "—" : `${row.completionPercent}%`}
                        </strong>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No matching teaching allocations" text="Adjust the Class, Batch, Staff, or Subject filters above." />
        )}
      </section>

      {/* Completed Syllabus by Class, Batch & Subject */}
      <section className="panel padded-panel" aria-labelledby="completed-syllabus-heading">
        <div className="panel-head" style={{ marginBottom: completedCollapsed ? 0 : 12, flexWrap: "wrap", gap: 10 }}>
          <div>
            <h2 id="completed-syllabus-heading">Completed syllabus</h2>
            <p>Completed chapters, topics, and subtopics grouped by Class, Batch, and Subject</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: ".78rem", fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: "#dcfce7", color: "#15803d", border: "1px solid #bbf7d0" }}>
              {completedChaptersTotal} {completedChaptersTotal === 1 ? "chapter" : "chapters"} completed
            </span>
            <span style={{ fontSize: ".78rem", fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0" }}>
              {completedTopicsTotal} {completedTopicsTotal === 1 ? "topic" : "topics"} completed
            </span>
            <button
              type="button"
              className="button button-secondary"
              aria-expanded={!completedCollapsed}
              aria-controls="completed-syllabus-body"
              onClick={() => setCompletedCollapsed(prev => !prev)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 11px",
                fontSize: ".8rem",
              }}
            >
              {completedCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
              {completedCollapsed ? "Expand" : "Collapse"}
            </button>
          </div>
        </div>

        {!completedCollapsed && (
          <div id="completed-syllabus-body">
            {tracker.completedSyllabus.length > 0 ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Class &amp; Batch</th>
                      <th>Subject</th>
                      <th>Staff member</th>
                      <th>Chapter</th>
                      <th>Completed items</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tracker.completedSyllabus.map(row => (
                      <tr key={row.key}>
                        <td>
                          <strong>{row.className}</strong> · {row.batchName}
                        </td>
                        <td>
                          <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".8rem" }}>
                            {row.subjectName}
                          </span>
                        </td>
                        <td>{row.staffName}</td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <strong style={{ color: "#0f172a" }}>{row.chapterName}</strong>
                            <span
                              style={{
                                alignSelf: "flex-start",
                                fontSize: ".72rem",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: 999,
                                background: row.chapterCompleted ? "#dcfce7" : "#eff6ff",
                                color: row.chapterCompleted ? "#15803d" : "#1d4ed8",
                                border: row.chapterCompleted ? "1px solid #86efac" : "1px solid #bfdbfe",
                              }}
                            >
                              {row.chapterCompleted
                                ? "Chapter completed"
                                : `${row.completedTopicsCount} / ${row.totalTopics} topics completed`}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {row.completedTopicNames.map(topicName => (
                              <span
                                key={`t-${topicName}`}
                                style={{
                                  fontSize: ".75rem",
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: 999,
                                  background: "#dcfce7",
                                  color: "#166534",
                                  border: "1px solid #bbf7d0",
                                }}
                              >
                                {topicName}
                              </span>
                            ))}
                            {row.completedSubtopicNames.map(subName => (
                              <span
                                key={`s-${subName}`}
                                style={{
                                  fontSize: ".75rem",
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: 999,
                                  background: "#ecfdf5",
                                  color: "#047857",
                                  border: "1px solid #a7f3d0",
                                }}
                              >
                                {subName}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title="No completed syllabus items yet"
                text="Completed chapters, topics, and subtopics will appear here by Class, Batch, and Subject once recorded."
              />
            )}
          </div>
        )}
      </section>

      {/* Mode Tracker: Practice Modes Conducted per Chapter by Class, Batch & Subject */}
      <section className="panel padded-panel" aria-labelledby="mode-tracker-heading">
        <div className="panel-head" style={{ marginBottom: modeTrackerCollapsed ? 0 : 12, flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="feature-icon amber"><ClipboardCheck size={18} /></span>
            <div>
              <h2 id="mode-tracker-heading">Mode tracker</h2>
              <p>Check whether all required practice modes have been conducted for each chapter by Class, Batch, and Subject</p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div
              role="tablist"
              aria-label="Filter mode tracker status"
              style={{
                display: "inline-flex",
                background: "#f1f5f9",
                padding: 3,
                borderRadius: 8,
                border: "1px solid #e2e8f0",
              }}
            >
              {([
                ["all", `All (${modeTracker.rows.length})`],
                ["pending", `Pending (${modePendingCount})`],
                ["completed", `All conducted (${modeCompletedCount})`],
              ] as const).map(([key, label]) => {
                const active = modeFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setModeFilter(key);
                      if (modeTrackerCollapsed) setModeTrackerCollapsed(false);
                    }}
                    style={{
                      padding: "5px 11px",
                      borderRadius: 6,
                      border: "none",
                      fontSize: ".78rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: active ? "#ffffff" : "transparent",
                      color: active ? "var(--cobalt-dark)" : "#64748b",
                      boxShadow: active ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="button button-secondary"
              aria-expanded={!modeTrackerCollapsed}
              aria-controls="mode-tracker-body"
              onClick={() => setModeTrackerCollapsed(prev => !prev)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 11px",
                fontSize: ".8rem",
              }}
            >
              {modeTrackerCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
              {modeTrackerCollapsed ? "Expand" : "Collapse"}
            </button>
          </div>
        </div>

        {!modeTrackerCollapsed && (
          <div id="mode-tracker-body">
            {modeTracker.unlinkedSessions > 0 && (
              <Notice>
                {modeTracker.unlinkedSessions === 1
                  ? "1 older practice session is not linked to a chapter."
                  : `${modeTracker.unlinkedSessions} older practice sessions are not linked to a chapter.`}
                {" "}Open the attendance record to link its practice activities to a chapter.
              </Notice>
            )}

            {visibleModeRows.length > 0 ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Class &amp; Batch</th>
                      <th>Subject</th>
                      <th>Staff member</th>
                      <th>Chapter</th>
                      <th>Practice modes</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleModeRows.map(row => {
                      const conductedSet = new Set(row.conducted);
                      return (
                        <tr key={row.key}>
                          <td>
                            <strong>{row.className}</strong> · {row.batchName}
                          </td>
                          <td>
                            <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".8rem" }}>
                              {row.subjectName}
                            </span>
                          </td>
                          <td>{row.staffName}</td>
                          <td><strong>{row.chapterName}</strong></td>
                          <td>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                              {row.required.map(mode => {
                                const done = conductedSet.has(mode);
                                return (
                                  <span
                                    key={mode}
                                    style={{
                                      fontSize: ".73rem",
                                      fontWeight: 700,
                                      padding: "2px 8px",
                                      borderRadius: 999,
                                      background: done ? "#dcfce7" : "#fef2f2",
                                      color: done ? "#15803d" : "#b91c1c",
                                      border: done ? "1px solid #86efac" : "1px solid #fecaca",
                                    }}
                                  >
                                    {done ? "✓ " : "○ "}
                                    {mode}
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                          <td>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                padding: "3px 10px",
                                borderRadius: 999,
                                fontSize: ".76rem",
                                fontWeight: 700,
                                whiteSpace: "nowrap",
                                background: row.allConducted
                                  ? "#dcfce7"
                                  : row.conducted.length > 0
                                    ? "#fef3c7"
                                    : "#fef2f2",
                                color: row.allConducted
                                  ? "#15803d"
                                  : row.conducted.length > 0
                                    ? "#b45309"
                                    : "#b91c1c",
                                border: row.allConducted
                                  ? "1px solid #86efac"
                                  : row.conducted.length > 0
                                    ? "1px solid #fcd34d"
                                    : "1px solid #fecaca",
                              }}
                            >
                              {row.allConducted
                                ? `All conducted (${row.conducted.length}/${row.required.length})`
                                : row.conducted.length > 0
                                  ? `Partial (${row.conducted.length}/${row.required.length})`
                                  : `Not started (0/${row.required.length})`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title="No chapter practice mode records in this scope"
                text="Practice mode tracking appears for active teaching assignments with curriculum chapters."
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
