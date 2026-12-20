"use client";

import { useMemo, useState } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Layers,
  List,
  RotateCcw,
  Search,
  UserX,
  Users,
  XCircle,
} from "lucide-react";
import {
  absentPeriodRange,
  buildAbsentEntries,
  filterAbsentEntries,
  groupAbsentByClass,
  shiftAbsentMonth,
  summarizeAbsentEntries,
  type AbsentEntry,
  type AbsentPeriodMode,
} from "@/lib/absent-list";
import { formatAbsenceAlert, getStudentAbsenceAlerts } from "@/lib/attendance-streaks";
import { list, type Data } from "@/lib/catalog";
import { relativeDate } from "@/lib/metrics";
import { downloadCsv } from "@/lib/spreadsheet";

interface AbsentListPanelProps {
  data: Data;
  todaysDate: string;
}

export function AbsentListPanel({ data, todaysDate }: AbsentListPanelProps) {
  const [period, setPeriod] = useState<AbsentPeriodMode>("day");
  const [anchorDate, setAnchorDate] = useState<string>(todaysDate);
  const [classId, setClassId] = useState<string>("");
  const [batchId, setBatchId] = useState<string>("");
  const [subjectId, setSubjectId] = useState<string>("");
  const [staffId, setStaffId] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [displayMode, setDisplayMode] = useState<"list" | "class">("list");
  const [collapsedClasses, setCollapsedClasses] = useState<Record<string, boolean>>({});

  const classes = useMemo(
    () =>
      [...list(data, "classes")].sort((a, b) =>
        String(a.name).localeCompare(String(b.name), undefined, { numeric: true }),
      ),
    [data],
  );
  const batches = useMemo(() => {
    const all = list(data, "batches");
    const filtered = classId ? all.filter(b => String(b.class_id ?? "") === classId) : all;
    return [...filtered].sort((a, b) =>
      String(a.name).localeCompare(String(b.name), undefined, { numeric: true }),
    );
  }, [classId, data]);
  const subjects = useMemo(
    () => [...list(data, "subjects")].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data],
  );
  const staffList = useMemo(
    () => [...list(data, "staff")].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data],
  );

  const absenceAlerts = useMemo(() => getStudentAbsenceAlerts(data, { day: todaysDate, today: todaysDate }), [data, todaysDate]);
  const allAbsentEntries = useMemo(() => buildAbsentEntries(data), [data]);
  const filteredEntries = useMemo(
    () =>
      filterAbsentEntries(allAbsentEntries, {
        period,
        anchorDate,
        classId: classId || undefined,
        batchId: batchId || undefined,
        subjectId: subjectId || undefined,
        staffId: staffId || undefined,
        search,
      }),
    [allAbsentEntries, anchorDate, batchId, classId, period, search, staffId, subjectId],
  );

  const summary = useMemo(() => summarizeAbsentEntries(filteredEntries), [filteredEntries]);
  const classGroups = useMemo(() => groupAbsentByClass(filteredEntries), [filteredEntries]);
  const rangeInfo = useMemo(() => absentPeriodRange(period, anchorDate), [anchorDate, period]);

  const hasExtraFilters = Boolean(classId || batchId || subjectId || staffId || search.trim());

  const resetFilters = () => {
    setPeriod("day");
    setAnchorDate(todaysDate);
    setClassId("");
    setBatchId("");
    setSubjectId("");
    setStaffId("");
    setSearch("");
  };

  const handleExportCsv = () => {
    if (!filteredEntries.length) return;
    downloadCsv(
      `absent-list-${period}-${anchorDate}`,
      ["Date", "Student", "Admission No.", "Class", "Batch", "Subject", "Staff", "Remarks"],
      filteredEntries.map(entry => [
        entry.date,
        entry.studentName,
        entry.admissionNumber || "—",
        entry.className,
        entry.batchName ? `Batch ${entry.batchName}` : "—",
        entry.subjectName,
        entry.staffName,
        entry.remarks || "—",
      ]),
    );
  };

  const renderTable = (rows: AbsentEntry[], hideClassColumn = false) => (
    <div className="table-scroll">
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Date</th>
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Student</th>
            {!hideClassColumn && (
              <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Class &amp; Batch</th>
            )}
            {hideClassColumn && (
              <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Batch</th>
            )}
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Subject</th>
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Staff</th>
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Status</th>
            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#475569" }}>Remarks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(entry => {
            const alert = absenceAlerts.get(entry.studentId);
            const alertMeta = alert ? formatAbsenceAlert(alert) : null;
            return (
              <tr
                key={entry.id}
                className={alertMeta ? "absence-alert-row" : undefined}
                style={{ borderBottom: "1px solid #f1f5f9" }}
              >
                <td style={{ padding: "10px 14px", fontSize: ".86rem", fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>
                  {entry.date}
                </td>
                <td style={{ padding: "10px 14px" }}>
                  <div className={alertMeta ? "absence-alert-name" : undefined} title={alertMeta?.title} style={{ fontWeight: 700, fontSize: ".9rem" }}>
                    {entry.studentName}
                  </div>
                  {entry.admissionNumber && (
                    <div style={{ fontSize: ".76rem", color: "#64748b" }}>#{entry.admissionNumber}</div>
                  )}
                </td>
                {!hideClassColumn ? (
                  <td style={{ padding: "10px 14px", fontSize: ".86rem", color: "#0f172a", whiteSpace: "nowrap" }}>
                    <strong>{entry.className}</strong>
                    {entry.batchName && entry.batchName !== "—" ? ` · Batch ${entry.batchName}` : ""}
                  </td>
                ) : (
                  <td style={{ padding: "10px 14px", fontSize: ".86rem", color: "#0f172a", whiteSpace: "nowrap" }}>
                    {entry.batchName && entry.batchName !== "—" ? `Batch ${entry.batchName}` : "—"}
                  </td>
                )}
                <td style={{ padding: "10px 14px" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      padding: "2px 8px",
                      borderRadius: 6,
                      background: "var(--cobalt-soft)",
                      color: "var(--cobalt-dark)",
                      fontWeight: 700,
                      fontSize: ".78rem",
                    }}
                  >
                    {entry.subjectName}
                  </span>
                </td>
                <td style={{ padding: "10px 14px", fontSize: ".85rem", color: "#475569" }}>
                  {entry.staffName}
                </td>
                <td style={{ padding: "10px 14px" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "3px 9px",
                      borderRadius: 999,
                      background: "#fef2f2",
                      color: "#b91c1c",
                      border: "1px solid #fecaca",
                      fontSize: ".76rem",
                      fontWeight: 700,
                    }}
                  >
                    <XCircle size={12} /> Absent
                  </span>
                </td>
                <td style={{ padding: "10px 14px", fontSize: ".83rem", color: "#64748b", maxWidth: 260, overflowWrap: "anywhere" }}>
                  {entry.remarks || "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Unified Absent List Control Card */}
      <div
        className="panel"
        style={{
          padding: "14px 16px",
          borderRadius: 13,
          border: "1px solid #fecaca",
          borderTop: "3px solid #dc2626",
          background: "linear-gradient(180deg, #fffafa 0%, #ffffff 52px)",
          display: "grid",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            paddingBottom: 12,
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569", display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Calendar size={14} style={{ color: "#dc2626" }} /> Absent period:
            </span>
            <div style={{ display: "inline-flex", background: "#f1f5f9", padding: 3, borderRadius: 8, border: "1px solid #e2e8f0", gap: 2 }}>
              {(["day", "week", "month", "all"] as const).map(mode => {
                const active = period === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPeriod(mode)}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 6,
                      border: "none",
                      fontSize: ".8rem",
                      fontWeight: 700,
                      textTransform: "capitalize",
                      cursor: "pointer",
                      background: active ? "#dc2626" : "transparent",
                      color: active ? "#ffffff" : "#64748b",
                    }}
                  >
                    {mode === "all" ? "All" : mode}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            {period === "day" && (
              <>
                <button type="button" className="button button-secondary" aria-label="Previous day" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(relativeDate(anchorDate, -1))}>
                  <ChevronLeft size={15} />
                </button>
                <input
                  type="date"
                  aria-label="Absent list date"
                  value={anchorDate}
                  onChange={e => e.target.value && setAnchorDate(e.target.value)}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
                />
                <button type="button" className="button button-secondary" aria-label="Next day" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(relativeDate(anchorDate, 1))}>
                  <ChevronRight size={15} />
                </button>
              </>
            )}
            {period === "week" && (
              <>
                <button type="button" className="button button-secondary" aria-label="Previous week" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(relativeDate(anchorDate, -7))}>
                  <ChevronLeft size={15} />
                </button>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: ".8rem", fontWeight: 600, color: "#475569" }}>
                  Week ending
                  <input
                    type="date"
                    aria-label="Absent list week ending date"
                    value={anchorDate}
                    onChange={e => e.target.value && setAnchorDate(e.target.value)}
                    style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
                  />
                </label>
                <button type="button" className="button button-secondary" aria-label="Next week" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(relativeDate(anchorDate, 7))}>
                  <ChevronRight size={15} />
                </button>
              </>
            )}
            {period === "month" && (
              <>
                <button type="button" className="button button-secondary" aria-label="Previous month" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(`${shiftAbsentMonth(anchorDate.slice(0, 7), -1)}-01`)}>
                  <ChevronLeft size={15} />
                </button>
                <input
                  type="month"
                  aria-label="Absent list month"
                  value={anchorDate.slice(0, 7)}
                  onChange={e => e.target.value && setAnchorDate(`${e.target.value}-01`)}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
                />
                <button type="button" className="button button-secondary" aria-label="Next month" style={{ padding: "5px 8px", minHeight: 32 }} onClick={() => setAnchorDate(`${shiftAbsentMonth(anchorDate.slice(0, 7), 1)}-01`)}>
                  <ChevronRight size={15} />
                </button>
              </>
            )}
            <span
              style={{
                fontSize: ".76rem",
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: 999,
                background: "#fef2f2",
                color: "#991b1b",
                border: "1px solid #fecaca",
              }}
            >
              {rangeInfo.label}
            </span>
          </div>
        </div>

        {/* Scope Filters + View Mode + Export */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <select
            aria-label="Filter absent list by class"
            value={classId}
            onChange={e => {
              setClassId(e.target.value);
              setBatchId("");
            }}
            style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
          >
            <option value="">All Classes</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>{String(c.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter absent list by batch"
            value={batchId}
            onChange={e => setBatchId(e.target.value)}
            style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
          >
            <option value="">{classId ? "All Batches in Class" : "All Batches"}</option>
            {batches.map(b => (
              <option key={b.id} value={b.id}>Batch {String(b.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter absent list by subject"
            value={subjectId}
            onChange={e => setSubjectId(e.target.value)}
            style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
          >
            <option value="">All Subjects</option>
            {subjects.map(s => (
              <option key={s.id} value={s.id}>{String(s.name)}</option>
            ))}
          </select>

          <select
            aria-label="Filter absent list by staff"
            value={staffId}
            onChange={e => setStaffId(e.target.value)}
            style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600 }}
          >
            <option value="">All Staff</option>
            {staffList.map(st => (
              <option key={st.id} value={st.id}>{String(st.name)}</option>
            ))}
          </select>

          <div style={{ position: "relative", flex: "1 1 180px", maxWidth: 260 }}>
            <Search size={14} style={{ position: "absolute", left: 9, top: 10, color: "#94a3b8" }} />
            <input
              type="text"
              placeholder="Search student, admission no…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: "100%", height: 34, padding: "0 10px 0 28px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".84rem" }}
            />
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
            <div style={{ display: "inline-flex", background: "#f1f5f9", padding: 3, borderRadius: 8, border: "1px solid #e2e8f0" }}>
              <button
                type="button"
                onClick={() => setDisplayMode("list")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "none",
                  fontSize: ".78rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: displayMode === "list" ? "#fff" : "transparent",
                  color: displayMode === "list" ? "var(--cobalt-dark)" : "#64748b",
                }}
              >
                <List size={13} /> List
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode("class")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "none",
                  fontSize: ".78rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: displayMode === "class" ? "#fff" : "transparent",
                  color: displayMode === "class" ? "var(--cobalt-dark)" : "#64748b",
                }}
              >
                <Layers size={13} /> Class-wise
              </button>
            </div>

            <button
              type="button"
              className="button button-secondary"
              disabled={filteredEntries.length === 0}
              onClick={handleExportCsv}
              style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 34, padding: "0 12px", fontSize: ".8rem" }}
            >
              <Download size={14} /> Export CSV
            </button>

            {hasExtraFilters && (
              <button
                type="button"
                onClick={resetFilters}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  height: 34,
                  padding: "0 10px",
                  borderRadius: 6,
                  border: "1px solid #fecaca",
                  background: "#fff5f5",
                  color: "#dc2626",
                  fontSize: ".8rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <RotateCcw size={13} /> Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid" style={{ gap: 13 }}>
        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #fff1f2 100%)",
            borderColor: "#fecdd3",
            borderLeft: "4px solid #dc2626",
          }}
        >
          <span className="feature-icon" style={{ background: "#ffe4e6", color: "#be123c" }}>
            <UserX size={18} />
          </span>
          <span className="stat-label" style={{ color: "#9f1239", textTransform: "uppercase", fontSize: ".73rem" }}>
            Absent Entries
          </span>
          <strong style={{ color: "#0f172a" }}>{summary.totalAbsences}</strong>
          <span className="stat-note">{rangeInfo.label}</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #fffbeb 100%)",
            borderColor: "#fde68a",
            borderLeft: "4px solid #d97706",
          }}
        >
          <span className="feature-icon" style={{ background: "#fef3c7", color: "#b45309" }}>
            <Users size={18} />
          </span>
          <span className="stat-label" style={{ color: "#92400e", textTransform: "uppercase", fontSize: ".73rem" }}>
            Absent Students
          </span>
          <strong style={{ color: "#0f172a" }}>{summary.uniqueStudents}</strong>
          <span className="stat-note">Unique students</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)",
            borderColor: "var(--cobalt-line)",
            borderLeft: "4px solid var(--cobalt-bright)",
          }}
        >
          <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
            <Layers size={18} />
          </span>
          <span className="stat-label" style={{ color: "var(--cobalt-dark)", textTransform: "uppercase", fontSize: ".73rem" }}>
            Classes Affected
          </span>
          <strong style={{ color: "#0f172a" }}>{summary.classesAffected}</strong>
          <span className="stat-note">With absent records</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #eef2ff 100%)",
            borderColor: "#c7d2fe",
            borderLeft: "4px solid #4f46e5",
          }}
        >
          <span className="feature-icon" style={{ background: "#e0e7ff", color: "#4338ca" }}>
            <Calendar size={18} />
          </span>
          <span className="stat-label" style={{ color: "#3730a3", textTransform: "uppercase", fontSize: ".73rem" }}>
            Sessions Affected
          </span>
          <strong style={{ color: "#0f172a" }}>{summary.sessionsAffected}</strong>
          <span className="stat-note">Completed class sessions</span>
        </div>
      </div>

      {/* Results: Flat List or Class-wise Grouped Cards */}
      {filteredEntries.length === 0 ? (
        <div
          className="panel"
          style={{
            padding: 36,
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            color: "#64748b",
          }}
        >
          <span className="feature-icon" style={{ background: "#ecfdf5", color: "#059669" }}>
            <Users size={22} />
          </span>
          <strong style={{ color: "#0f172a" }}>No absent students found</strong>
          <p style={{ margin: 0, fontSize: ".88rem" }}>
            There are no absent records matching the selected {period === "all" ? "filters" : `${period} (${rangeInfo.label})`}.
          </p>
        </div>
      ) : displayMode === "list" ? (
        <div className="panel" style={{ overflow: "hidden", borderRadius: 12, border: "1px solid #e2e8f0" }}>
          {renderTable(filteredEntries)}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {classGroups.map(group => {
            const collapsed = Boolean(collapsedClasses[group.classId]);
            const bodyId = `absent-class-group-${group.classId}`;
            return (
              <section key={group.classId} className="panel padded-panel" style={{ borderLeft: "4px solid #dc2626" }}>
                <div
                  className="panel-head"
                  style={{
                    marginBottom: collapsed ? 0 : 12,
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <h3 style={{ margin: 0, fontSize: "1.02rem", color: "#0f172a" }}>{group.className}</h3>
                    <span
                      style={{
                        fontSize: ".76rem",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "#fef2f2",
                        color: "#b91c1c",
                        border: "1px solid #fecaca",
                      }}
                    >
                      {group.totalAbsences} absent {group.totalAbsences === 1 ? "entry" : "entries"}
                    </span>
                    <span
                      style={{
                        fontSize: ".76rem",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "#fffbeb",
                        color: "#b45309",
                        border: "1px solid #fde68a",
                      }}
                    >
                      {group.uniqueStudents} {group.uniqueStudents === 1 ? "student" : "students"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    aria-expanded={!collapsed}
                    aria-controls={bodyId}
                    onClick={() =>
                      setCollapsedClasses(prev => ({
                        ...prev,
                        [group.classId]: !collapsed,
                      }))
                    }
                    style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", minHeight: 30, fontSize: ".78rem" }}
                  >
                    {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    {collapsed ? "Expand" : "Collapse"}
                  </button>
                </div>
                {!collapsed && <div id={bodyId}>{renderTable(group.entries, true)}</div>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
