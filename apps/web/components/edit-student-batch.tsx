"use client";

import { useMemo, useState } from "react";
import { Check, Search, UsersRound } from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { Modal, type RunCommand } from "./records";

interface EditStudentBatchModalProps {
  data: Data;
  run: RunCommand;
  close: () => void;
  onSuccess: (message: string) => void;
  initialClassId?: string;
  initialBatchId?: string;
}

export function EditStudentBatchModal({
  data,
  run,
  close,
  onSuccess,
  initialClassId,
  initialBatchId,
}: EditStudentBatchModalProps) {
  const classes = useMemo(
    () => [...list(data, "classes")].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true })),
    [data],
  );
  const batches = useMemo(() => list(data, "batches"), [data]);
  const students = useMemo(
    () => [...list(data, "students")].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data],
  );

  const defaultClassId = useMemo(() => {
    if (initialClassId && classes.some(c => c.id === initialClassId)) return initialClassId;
    if (initialBatchId) {
      const b = batches.find(item => item.id === initialBatchId);
      if (b?.class_id) return String(b.class_id);
    }
    const classWithBatch = classes.find(c => batches.some(b => b.class_id === c.id));
    return classWithBatch?.id ?? classes[0]?.id ?? "";
  }, [batches, classes, initialBatchId, initialClassId]);

  const [selectedClassId, setSelectedClassId] = useState<string>(defaultClassId);

  const classBatches = useMemo(
    () =>
      batches
        .filter(b => b.class_id === selectedClassId)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true })),
    [batches, selectedClassId],
  );

  const [selectedBatchId, setSelectedBatchId] = useState<string>(() => {
    if (initialBatchId && batches.some(b => b.id === initialBatchId)) return initialBatchId;
    return batches.find(b => b.class_id === defaultClassId)?.id ?? "";
  });

  const effectiveBatchId = useMemo(() => {
    if (classBatches.some(b => b.id === selectedBatchId)) return selectedBatchId;
    return classBatches[0]?.id ?? "";
  }, [classBatches, selectedBatchId]);

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"available" | "all" | "in_batch">("available");
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const batchLookup = useMemo(() => new Map(batches.map(b => [String(b.id), b])), [batches]);

  const currentBatchCount = useMemo(
    () => students.filter(s => effectiveBatchId && String(s.batch_id ?? "") === effectiveBatchId).length,
    [effectiveBatchId, students],
  );

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter(student => {
      const inTargetBatch = Boolean(effectiveBatchId && String(student.batch_id ?? "") === effectiveBatchId);
      if (filterMode === "available" && inTargetBatch) return false;
      if (filterMode === "in_batch" && !inTargetBatch) return false;
      if (!q) return true;
      const name = String(student.name ?? "").toLowerCase();
      const admission = String(student.admission_number ?? "").toLowerCase();
      return name.includes(q) || admission.includes(q);
    });
  }, [effectiveBatchId, filterMode, search, students]);

  const selectableVisibleIds = useMemo(
    () =>
      filteredStudents
        .filter(s => !effectiveBatchId || String(s.batch_id ?? "") !== effectiveBatchId)
        .map(s => String(s.id)),
    [effectiveBatchId, filteredStudents],
  );

  const allVisibleSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every(id => selectedStudentIds.has(id));

  const toggleStudent = (studentId: string) => {
    setSelectedStudentIds(prev => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedStudentIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of selectableVisibleIds) next.delete(id);
      } else {
        for (const id of selectableVisibleIds) next.add(id);
      }
      return next;
    });
  };

  const currentStudentLocation = (student: Item) => {
    const bId = student.batch_id ? String(student.batch_id) : "";
    if (bId) {
      const b = batchLookup.get(bId);
      const clsName = b?.class_id ? rowName(data, "classes", b.class_id) : "";
      const bName = b?.name ? `Batch ${String(b.name)}` : rowName(data, "batches", bId);
      return clsName ? `${clsName} · ${bName}` : bName;
    }
    if (student.class_id) {
      return `${rowName(data, "classes", student.class_id)} · Unassigned batch`;
    }
    return "Unassigned";
  };

  const selectedClassName = selectedClassId ? rowName(data, "classes", selectedClassId) : "";
  const selectedBatchObj = effectiveBatchId ? batchLookup.get(effectiveBatchId) : undefined;
  const selectedBatchLabel = selectedBatchObj ? `Batch ${String(selectedBatchObj.name)}` : "";

  const handleClassChange = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    const firstBatch = batches.find(b => b.class_id === nextClassId)?.id ?? "";
    setSelectedBatchId(firstBatch);
    setSelectedStudentIds(new Set());
    setError("");
  };

  const handleBatchChange = (nextBatchId: string) => {
    setSelectedBatchId(nextBatchId);
    setSelectedStudentIds(new Set());
    setError("");
  };

  const handleSave = async () => {
    if (!effectiveBatchId || selectedStudentIds.size === 0 || busy) return;
    setBusy(true);
    setError("");
    try {
      const studentIds = [...selectedStudentIds];
      await run({
        operation: "assign-batch-students",
        batchId: effectiveBatchId,
        studentIds,
      });
      onSuccess(
        `Assigned ${studentIds.length} student${studentIds.length === 1 ? "" : "s"} to ${selectedClassName ? `${selectedClassName} · ` : ""}${selectedBatchLabel}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign students to the selected batch.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Edit student batch"
      close={() => !busy && close()}
      style={{ maxWidth: 820, width: "min(820px, calc(100% - 20px))", maxHeight: "92dvh" }}
    >
      <div style={{ display: "grid", gap: 14 }}>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: ".9rem" }}>
          Select a Class and Batch, then pick one or more students to add or move them into that batch.
        </p>

        {/* Step 1: Class & Target Batch selectors */}
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <label className="field" style={{ margin: 0 }}>
            <span>Class</span>
            <select
              aria-label="Target class"
              value={selectedClassId}
              onChange={e => handleClassChange(e.target.value)}
            >
              <option value="">Select Class</option>
              {classes.map(c => (
                <option key={c.id} value={c.id}>
                  {String(c.name)}
                </option>
              ))}
            </select>
          </label>

          <label className="field" style={{ margin: 0 }}>
            <span>Batch</span>
            <select
              aria-label="Target batch"
              value={effectiveBatchId}
              onChange={e => handleBatchChange(e.target.value)}
              disabled={!selectedClassId || classBatches.length === 0}
            >
              <option value="">
                {!selectedClassId
                  ? "Select Class first"
                  : classBatches.length === 0
                    ? "No batches in this class"
                    : "Select Batch"}
              </option>
              {classBatches.map(b => {
                const yr = b.academic_year_id ? rowName(data, "academic_years", b.academic_year_id) : "";
                return (
                  <option key={b.id} value={b.id}>
                    {yr ? `Batch ${String(b.name)} (${yr})` : `Batch ${String(b.name)}`}
                  </option>
                );
              })}
            </select>
          </label>
        </div>

        {/* Summary pills */}
        {effectiveBatchId && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "10px 14px",
              borderRadius: 10,
              background: "var(--cobalt-soft)",
              border: "1px solid var(--cobalt-line)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: ".88rem", color: "var(--cobalt-dark)", fontWeight: 700 }}>
              <UsersRound size={16} />
              <span>
                {selectedClassName} · {selectedBatchLabel}: {currentBatchCount} enrolled
              </span>
            </div>
            <span
              style={{
                fontSize: ".82rem",
                fontWeight: 700,
                padding: "3px 10px",
                borderRadius: 999,
                background: selectedStudentIds.size > 0 ? "var(--cobalt)" : "#ffffff",
                color: selectedStudentIds.size > 0 ? "#ffffff" : "#475569",
                border: "1px solid var(--cobalt-line)",
              }}
            >
              {selectedStudentIds.size} selected to add
            </span>
          </div>
        )}

        {/* Step 2: Search, filter & bulk toggle */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 220px" }}>
            <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              type="text"
              placeholder="Search student name or admission no."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                width: "100%",
                height: 36,
                padding: "0 10px 0 32px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: ".86rem",
              }}
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter students for batch assignment"
            style={{
              display: "inline-flex",
              background: "#f1f5f9",
              padding: 3,
              borderRadius: 8,
              border: "1px solid #e2e8f0",
            }}
          >
            {([
              ["available", "Other / Unassigned"],
              ["all", "All students"],
              ["in_batch", `In batch (${currentBatchCount})`],
            ] as const).map(([key, text]) => {
              const active = filterMode === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilterMode(key)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 6,
                    border: "none",
                    fontSize: ".78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: active ? "#ffffff" : "transparent",
                    color: active ? "var(--cobalt-dark)" : "#64748b",
                  }}
                >
                  {text}
                </button>
              );
            })}
          </div>

          {selectableVisibleIds.length > 0 && (
            <button
              type="button"
              className="button button-secondary"
              onClick={toggleAllVisible}
              style={{ height: 34, padding: "0 12px", fontSize: ".8rem" }}
            >
              {allVisibleSelected ? "Unselect visible" : `Select all (${selectableVisibleIds.length})`}
            </button>
          )}
        </div>

        {/* Step 3: Students checklist */}
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            maxHeight: 320,
            overflowY: "auto",
            background: "#ffffff",
          }}
        >
          {!effectiveBatchId ? (
            <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: ".88rem" }}>
              Select a Class that has at least one Batch (or create a Batch first using <strong>Add record</strong>).
            </div>
          ) : filteredStudents.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: ".88rem" }}>
              {students.length === 0
                ? "No students found in this institution yet."
                : filterMode === "available"
                  ? "All matching students are already assigned to this batch."
                  : "No matching students found."}
            </div>
          ) : (
            filteredStudents.map((student, idx) => {
              const sid = String(student.id);
              const inTargetBatch = String(student.batch_id ?? "") === effectiveBatchId;
              const checked = inTargetBatch || selectedStudentIds.has(sid);
              const location = currentStudentLocation(student);

              return (
                <label
                  key={sid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 14px",
                    borderTop: idx === 0 ? "none" : "1px solid #f1f5f9",
                    background: inTargetBatch
                      ? "#f0fdf4"
                      : selectedStudentIds.has(sid)
                        ? "#eff6ff"
                        : "#ffffff",
                    cursor: inTargetBatch ? "default" : "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={inTargetBatch}
                      onChange={() => toggleStudent(sid)}
                      aria-label={`Select student ${String(student.name)}`}
                      style={{ width: 16, height: 16, flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: ".9rem", color: "#0f172a" }}>
                        {String(student.name)}
                      </div>
                      <div style={{ fontSize: ".78rem", color: "#64748b" }}>
                        {student.admission_number ? `#${String(student.admission_number)}` : "No admission no."}
                      </div>
                    </div>
                  </div>

                  {inTargetBatch ? (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: ".75rem",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "#dcfce7",
                        color: "#15803d",
                        border: "1px solid #86efac",
                        flexShrink: 0,
                      }}
                    >
                      <Check size={12} /> In this batch
                    </span>
                  ) : (
                    <span
                      style={{
                        fontSize: ".75rem",
                        fontWeight: 600,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: location === "Unassigned" ? "#fef3c7" : "#f1f5f9",
                        color: location === "Unassigned" ? "#b45309" : "#475569",
                        border: location === "Unassigned" ? "1px solid #fcd34d" : "1px solid #e2e8f0",
                        flexShrink: 0,
                      }}
                    >
                      {location}
                    </span>
                  )}
                </label>
              );
            })
          )}
        </div>

        {error && (
          <p role="alert" style={{ margin: 0, color: "#b91c1c", fontSize: ".86rem", fontWeight: 600 }}>
            {error}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="button button-secondary" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={handleSave}
            disabled={busy || !effectiveBatchId || selectedStudentIds.size === 0}
          >
            {busy
              ? "Assigning students..."
              : `Assign ${selectedStudentIds.size || ""} student${selectedStudentIds.size === 1 ? "" : "s"} to batch`.trim()}
          </button>
        </div>
      </div>
    </Modal>
  );
}
