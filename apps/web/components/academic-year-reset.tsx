"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ShieldCheck, Trash2 } from "lucide-react";
import type { Item } from "@/lib/catalog";
import { Modal, type RunCommand } from "./records";

interface AcademicYearResetProps {
  academicYears: Item[];
  run: RunCommand;
  onPurged?: (message: string) => void;
}

type PurgeResponse = {
  success?: boolean;
  academicYearName?: string;
  totalDeleted?: number;
};

export function AcademicYearReset({ academicYears, run, onPurged }: AcademicYearResetProps) {
  const sortedYears = useMemo(
    () =>
      [...academicYears].sort((a, b) =>
        String(b.starts_on ?? "").localeCompare(String(a.starts_on ?? "")),
      ),
    [academicYears],
  );

  const [selectedYearId, setSelectedYearId] = useState<string>(() => sortedYears[0]?.id ?? "");
  const effectiveYearId = useMemo(() => {
    if (sortedYears.some(y => y.id === selectedYearId)) return selectedYearId;
    return sortedYears[0]?.id ?? "";
  }, [selectedYearId, sortedYears]);

  const selectedYear = useMemo(
    () => sortedYears.find(y => y.id === effectiveYearId) ?? null,
    [effectiveYearId, sortedYears],
  );

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const yearName = String(selectedYear?.name ?? "").trim();
  const yearRange =
    selectedYear?.starts_on && selectedYear?.ends_on
      ? `${String(selectedYear.starts_on).slice(0, 10)} to ${String(selectedYear.ends_on).slice(0, 10)}`
      : "";
  const canConfirm = Boolean(yearName) && confirmText.trim() === yearName && !busy;

  const openModal = () => {
    setError("");
    setSuccessMsg("");
    setConfirmText("");
    setConfirmOpen(true);
  };

  const closeModal = () => {
    if (busy) return;
    setConfirmOpen(false);
    setConfirmText("");
    setError("");
  };

  const handlePurge = async () => {
    if (!selectedYear || !canConfirm) return;
    setBusy(true);
    setError("");
    try {
      const res = (await run({
        operation: "purge-academic-year",
        academicYearId: selectedYear.id,
        confirmYearName: confirmText.trim(),
      })) as PurgeResponse | undefined;
      const total = typeof res?.totalDeleted === "number" ? res.totalDeleted : null;
      const summary =
        total !== null
          ? `Deleted ${total} operational record${total === 1 ? "" : "s"} for ${yearName}. Students, staff, syllabus chapters/topics, and Psychologist Portal records were preserved.`
          : `Deleted operational records for ${yearName}. Students, staff, syllabus chapters/topics, and Psychologist Portal records were preserved.`;
      setConfirmOpen(false);
      setConfirmText("");
      setSuccessMsg(summary);
      onPurged?.(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete academic year data.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="panel padded-panel panel-accent-crimson"
      style={{ marginTop: 14 }}
      aria-labelledby="academic-year-reset-heading"
    >
      <div className="panel-head">
        <div>
          <h2 id="academic-year-reset-heading">Reset academic year data</h2>
          <p>
            Permanently delete operational records for a selected academic year while preserving students, staff, syllabus chapters, and the Psychologist Portal.
          </p>
        </div>
        <span
          className="feature-icon"
          style={{
            background: "rgba(220, 38, 38, 0.1)",
            color: "#b91c1c",
            border: "1px solid rgba(220, 38, 38, 0.22)",
          }}
        >
          <Trash2 size={20} />
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gap: 12,
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          marginBottom: 14,
        }}
      >
        <div
          style={{
            padding: "12px 14px",
            borderRadius: 10,
            background: "rgba(254, 242, 242, 0.72)",
            border: "1px solid rgba(239, 68, 68, 0.2)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontWeight: 700,
              fontSize: ".88rem",
              color: "#991b1b",
              marginBottom: 6,
            }}
          >
            <AlertTriangle size={16} />
            Deleted for selected year
          </div>
          <p style={{ margin: 0, fontSize: ".84rem", color: "#7f1d1d", lineHeight: 1.5 }}>
            Class sessions, attendance records, timetable entries, topic progress &amp; syllabus tracker plans, practice reminders, assignments &amp; submissions, assessments &amp; scores, school exams &amp; marks, class observations, calendar events, notifications, interventions, and academic reports.
          </p>
        </div>

        <div
          style={{
            padding: "12px 14px",
            borderRadius: 10,
            background: "rgba(236, 253, 245, 0.72)",
            border: "1px solid rgba(16, 185, 129, 0.22)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontWeight: 700,
              fontSize: ".88rem",
              color: "#065f46",
              marginBottom: 6,
            }}
          >
            <ShieldCheck size={16} />
            Excluded &amp; preserved
          </div>
          <p style={{ margin: 0, fontSize: ".84rem", color: "#064e3b", lineHeight: 1.5 }}>
            All student profiles &amp; enrollments, all staff accounts &amp; assignments, all subjects, classes, batches, syllabi, chapters, topics &amp; subtopics, and 100% of Psychologist Portal assessments, stress logs, guidance reports &amp; follow-ups.
          </p>
        </div>
      </div>

      {sortedYears.length === 0 ? (
        <p style={{ color: "var(--muted)", margin: 0 }}>
          No academic years are available for this institution yet.
        </p>
      ) : (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "flex-end",
          }}
        >
          <label className="field" style={{ flex: "1 1 260px", maxWidth: 380, margin: 0 }}>
            <span>Academic year to delete</span>
            <select
              value={effectiveYearId}
              onChange={event => {
                setSelectedYearId(event.target.value);
                setSuccessMsg("");
                setError("");
              }}
              aria-label="Academic year to delete"
            >
              {sortedYears.map(year => {
                const start = year.starts_on ? String(year.starts_on).slice(0, 10) : "";
                const end = year.ends_on ? String(year.ends_on).slice(0, 10) : "";
                const label = start && end ? `${String(year.name)} (${start} to ${end})` : String(year.name);
                return (
                  <option key={year.id} value={year.id}>
                    {label}
                  </option>
                );
              })}
            </select>
          </label>

          <button
            type="button"
            className="button"
            onClick={openModal}
            disabled={!selectedYear || busy}
            style={{
              background: "#dc2626",
              color: "#ffffff",
              borderColor: "#b91c1c",
              boxShadow: "0 3px 9px rgba(220, 38, 38, 0.22)",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Trash2 size={16} />
            Delete academic year data
          </button>
        </div>
      )}

      {successMsg && (
        <p
          role="status"
          style={{
            marginTop: 12,
            marginBottom: 0,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(16, 185, 129, 0.1)",
            border: "1px solid rgba(16, 185, 129, 0.25)",
            color: "#065f46",
            fontSize: ".88rem",
            fontWeight: 600,
          }}
        >
          {successMsg}
        </p>
      )}

      {confirmOpen && selectedYear && (
        <Modal title={`Delete data for ${yearName}`} close={closeModal}>
          <div style={{ display: "grid", gap: 14 }}>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: 10,
                background: "rgba(254, 242, 242, 0.85)",
                border: "1px solid rgba(239, 68, 68, 0.26)",
                color: "#7f1d1d",
                fontSize: ".9rem",
                lineHeight: 1.5,
              }}
            >
              <strong>Permanent action:</strong> This will permanently erase all operational teaching, attendance, timetable, assessment, assignment, marks, exam schedule, calendar, notification, and report records for academic year <strong>{yearName}</strong>
              {yearRange ? ` (${yearRange})` : ""}.
              <br />
              <span style={{ display: "inline-block", marginTop: 6 }}>
                Students, staff, subject chapters/topics/subtopics, and all Psychologist Portal data will <strong>not</strong> be deleted.
              </span>
            </div>

            <label className="field" style={{ margin: 0 }}>
              <span>
                Type <strong>{yearName}</strong> to confirm permanent deletion
              </span>
              <input
                type="text"
                value={confirmText}
                onChange={event => setConfirmText(event.target.value)}
                placeholder={yearName}
                autoFocus
              />
            </label>

            {error && (
              <p
                role="alert"
                style={{
                  margin: 0,
                  color: "#b91c1c",
                  fontSize: ".88rem",
                  fontWeight: 600,
                }}
              >
                {error}
              </p>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="button button-secondary" onClick={closeModal} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="button"
                onClick={handlePurge}
                disabled={!canConfirm}
                style={{
                  background: canConfirm ? "#dc2626" : "#fca5a5",
                  color: "#ffffff",
                  borderColor: canConfirm ? "#b91c1c" : "#fca5a5",
                  cursor: canConfirm ? "pointer" : "not-allowed",
                }}
              >
                {busy ? "Deleting year data..." : `Delete ${yearName} data`}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
