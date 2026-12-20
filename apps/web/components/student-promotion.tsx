"use client";

import { useMemo, useState } from "react";
import {
  TrendingUp,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Info,
  Calendar,
  Layers,
  Users
} from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import type { RunCommand } from "./records";

interface StudentPromotionModalProps {
  data: Data;
  run: RunCommand;
  close: () => void;
  onSuccess: (message: string) => void;
}

export function StudentPromotionModal({
  data,
  run,
  close,
  onSuccess
}: StudentPromotionModalProps) {
  const allClasses = list(data, "classes");
  const allBatches = list(data, "batches");
  const allStudents = list(data, "students");
  const allAcademicYears = list(data, "academic_years");

  // Helper to extract grade number from class name (e.g. "Class 7" -> 7, "Grade 10" -> 10)
  const parseGradeNumber = (name: string): number => {
    const match = name.match(/\d+/);
    return match ? parseInt(match[0], 10) : 999;
  };

  // Sort classes by numerical grade ascending
  const sortedClasses = useMemo(() => {
    return [...allClasses].sort((a, b) => {
      const gA = parseGradeNumber(String(a.name));
      const gB = parseGradeNumber(String(b.name));
      if (gA !== gB) return gA - gB;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [allClasses]);

  // Academic Year options
  const latestAcademicYear = useMemo(() => {
    if (allAcademicYears.length === 0) return null;
    return [...allAcademicYears].sort((a, b) =>
      String(b.starts_on ?? "").localeCompare(String(a.starts_on ?? ""))
    )[0];
  }, [allAcademicYears]);

  // Calculate default next academic year string (e.g., "2026-2027" -> "2027-2028")
  const defaultNextYearName = useMemo(() => {
    if (!latestAcademicYear?.name) {
      const curYear = new Date().getFullYear();
      return `${curYear}-${curYear + 1}`;
    }
    const match = String(latestAcademicYear.name).match(/(\d{4})[^\d]+(\d{4})/);
    if (match) {
      const y1 = parseInt(match[1], 10) + 1;
      const y2 = parseInt(match[2], 10) + 1;
      return `${y1}-${y2}`;
    }
    return `${latestAcademicYear.name} (Next)`;
  }, [latestAcademicYear]);

  const [selectedYearMode, setSelectedYearMode] = useState<"existing" | "new">("existing");
  const [selectedYearId, setSelectedYearId] = useState<string>(
    latestAcademicYear ? String(latestAcademicYear.id) : ""
  );
  const [newYearName, setNewYearName] = useState<string>(defaultNextYearName);

  // Default class target mapping: Class i -> Class i + 1; highest class -> "graduate"
  const defaultClassMapping = useMemo(() => {
    const map: Record<string, string> = {}; // sourceClassId -> targetClassId | "graduate"
    for (let i = 0; i < sortedClasses.length; i++) {
      const current = sortedClasses[i];
      if (i < sortedClasses.length - 1) {
        map[String(current.id)] = String(sortedClasses[i + 1].id);
      } else {
        map[String(current.id)] = "graduate";
      }
    }
    return map;
  }, [sortedClasses]);

  const [classTargets, setClassTargets] = useState<Record<string, string>>(defaultClassMapping);

  // Active enrolled students grouped by class
  const classStudentsMap = useMemo(() => {
    const map: Record<string, Item[]> = {};
    for (const c of sortedClasses) map[String(c.id)] = [];

    const activeStudents = allStudents.filter(
      s => s.active !== false && s.academic_status !== "graduated"
    );

    for (const s of activeStudents) {
      const b = allBatches.find(batch => batch.id === s.batch_id);
      const classId = String(b?.class_id ?? s.class_id ?? "");
      if (classId && map[classId]) {
        map[classId].push(s);
      }
    }
    return map;
  }, [allStudents, allBatches, sortedClasses]);

  // Which classes have students
  const activeClassIds = useMemo(() => {
    return sortedClasses.filter(c => (classStudentsMap[String(c.id)]?.length ?? 0) > 0).map(c => String(c.id));
  }, [sortedClasses, classStudentsMap]);

  // Student action overrides: studentId -> "promote" | "graduate" | "retain"
  const [studentActions, setStudentActions] = useState<Record<string, "promote" | "graduate" | "retain">>({});
  // Student target batch override: studentId -> targetBatchId | "auto"
  const [studentBatchOverrides, setStudentBatchOverrides] = useState<Record<string, string>>({});
  // Expanded classes state in UI
  const [expandedClasses, setExpandedClasses] = useState<Set<string>>(new Set(activeClassIds));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggleClassExpand = (classId: string) => {
    setExpandedClasses(prev => {
      const next = new Set(prev);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  const handleClassTargetChange = (sourceClassId: string, newTarget: string) => {
    setClassTargets(prev => ({ ...prev, [sourceClassId]: newTarget }));
  };

  // Resolve target batch info for a student
  const resolveTargetBatch = (student: Item, sourceClassId: string) => {
    const target = classTargets[sourceClassId];
    if (!target || target === "graduate") return null;

    const sourceBatch = allBatches.find(b => b.id === student.batch_id);
    const sourceBatchName = String(sourceBatch?.name ?? "No batch").trim().toUpperCase();

    // Check if target class has matching batch
    const batchesInTargetClass = allBatches.filter(b => b.class_id === target);
    const matchingTargetBatch = batchesInTargetClass.find(
      b => sourceBatch?.is_class_roster || !sourceBatch ? Boolean(b.is_class_roster) : !b.is_class_roster && String(b.name).trim().toUpperCase() === sourceBatchName
    );

    return {
      batchId: matchingTargetBatch?.id ?? null,
      batchName: sourceBatchName,
      isAutoCreate: !matchingTargetBatch,
      availableBatches: batchesInTargetClass
    };
  };

  // Computations for summary metrics
  const summary = useMemo(() => {
    let toPromote = 0;
    let toGraduate = 0;
    let toRetain = 0;

    for (const c of sortedClasses) {
      const classId = String(c.id);
      const students = classStudentsMap[classId] ?? [];
      const classTarget = classTargets[classId];

      for (const s of students) {
        const studentId = String(s.id);
        const action = studentActions[studentId] ?? (classTarget === "graduate" ? "graduate" : "promote");
        if (action === "promote") toPromote++;
        else if (action === "graduate") toGraduate++;
        else if (action === "retain") toRetain++;
      }
    }

    return { toPromote, toGraduate, toRetain, total: toPromote + toGraduate + toRetain };
  }, [sortedClasses, classStudentsMap, classTargets, studentActions]);

  // Execute Promotion
  const handlePromoteSubmit = async () => {
    setError("");
    if (summary.total === 0) {
      setError("No students found to promote.");
      return;
    }

    setBusy(true);
    try {
      const promotionsList = [];

      for (const c of sortedClasses) {
        const classId = String(c.id);
        const students = classStudentsMap[classId] ?? [];
        const classTarget = classTargets[classId];

        for (const s of students) {
          const studentId = String(s.id);
          const action = studentActions[studentId] ?? (classTarget === "graduate" ? "graduate" : "promote");

          if (action === "retain") {
            promotionsList.push({
              student_id: studentId,
              action: "retain" as const
            });
          } else if (action === "graduate") {
            promotionsList.push({
              student_id: studentId,
              action: "graduate" as const
            });
          } else {
            // Promote
            const batchInfo = resolveTargetBatch(s, classId);
            const overriddenBatchId = studentBatchOverrides[studentId];

            promotionsList.push({
              student_id: studentId,
              action: "promote" as const,
              target_class_id: classTarget,
              target_batch_id: overriddenBatchId || (batchInfo?.batchId ? String(batchInfo.batchId) : null),
              target_batch_name: batchInfo?.batchName || "A"
            });
          }
        }
      }

      await run({
        operation: "promote",
        academic_year_id: selectedYearMode === "existing" ? selectedYearId || null : null,
        new_academic_year_name: selectedYearMode === "new" ? newYearName.trim() : undefined,
        promotions: promotionsList
      });

      onSuccess(
        `Promotion complete! ${summary.toPromote} student(s) promoted${
          summary.toGraduate > 0 ? `, ${summary.toGraduate} graduated` : ""
        }${summary.toRetain > 0 ? `, ${summary.toRetain} retained` : ""}.`
      );
      close();
    } catch (err) {
      setError((err as Error).message || "Failed to promote students.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      open
      className="modal"
      style={{
        maxWidth: 880,
        width: "min(880px, calc(100% - 24px))",
        maxHeight: "92dvh",
        display: "flex",
        flexDirection: "column",
        padding: 0,
        borderRadius: 14,
        overflow: "hidden",
        border: "1px solid #cbd5e1",
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)"
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "16px 20px",
          background: "#f8fafc",
          borderBottom: "1px solid #e2e8f0"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: "var(--cobalt-tint)",
              color: "var(--cobalt-dark)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            <TrendingUp size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 800, color: "#0f172a" }}>
              Promote Students · Academic Year Rollover
            </h2>
            <p style={{ margin: "2px 0 0 0", fontSize: ".82rem", color: "#64748b" }}>
              Advance students to their next grade level without altering previous attendance, marks, or profile records.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          className="icon-button"
          aria-label="Close dialog"
          style={{ cursor: "pointer" }}
        >
          &times;
        </button>
      </div>

      {/* Body scroll area */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "18px 20px",
          display: "flex",
          flexDirection: "column",
          gap: 16
        }}
      >
        {/* Info Banner */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 10,
            padding: "10px 14px",
            background: "#eff6ff",
            border: "1px solid #bfdbfe",
            borderRadius: 8,
            fontSize: ".83rem",
            color: "#1e40af",
            lineHeight: 1.45
          }}
        >
          <Info size={18} style={{ flexShrink: 0, marginTop: 1, color: "#3b82f6" }} />
          <div>
            <strong>How promotion works:</strong> Each student’s active enrollment will be updated to their new class and batch. All historical attendance logs, assessment scores, assignment submissions, and student observation records are permanently preserved and remain tied to the student profile.
          </div>
        </div>

        {/* Academic Year Selection Card */}
        <div
          style={{
            padding: "14px 16px",
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Calendar size={17} style={{ color: "var(--cobalt-dark)" }} />
            <h3 style={{ margin: 0, fontSize: ".92rem", fontWeight: 750, color: "#1e293b" }}>
              Target Academic Year
            </h3>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: ".86rem", fontWeight: 600, color: "#334155", cursor: "pointer" }}>
              <input
                type="radio"
                name="yearMode"
                checked={selectedYearMode === "existing"}
                onChange={() => setSelectedYearMode("existing")}
                style={{ accentColor: "var(--cobalt-dark)" }}
              />
              Select Academic Year:
            </label>

            {selectedYearMode === "existing" && (
              <select
                value={selectedYearId}
                onChange={e => setSelectedYearId(e.target.value)}
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 7,
                  border: "1px solid #cbd5e1",
                  background: "#fff",
                  fontSize: ".86rem",
                  fontWeight: 600,
                  color: "#0f172a"
                }}
              >
                {allAcademicYears.map(y => (
                  <option key={y.id} value={y.id}>
                    {String(y.name)} {y.starts_on ? `(${y.starts_on} - ${y.ends_on ?? "present"})` : ""}
                  </option>
                ))}
              </select>
            )}

            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: ".86rem", fontWeight: 600, color: "#334155", cursor: "pointer", marginLeft: 10 }}>
              <input
                type="radio"
                name="yearMode"
                checked={selectedYearMode === "new"}
                onChange={() => setSelectedYearMode("new")}
                style={{ accentColor: "var(--cobalt-dark)" }}
              />
              + Create New Academic Year:
            </label>

            {selectedYearMode === "new" && (
              <input
                type="text"
                value={newYearName}
                onChange={e => setNewYearName(e.target.value)}
                placeholder="e.g. 2027-2028"
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 7,
                  border: "1.5px solid var(--cobalt)",
                  background: "#fff",
                  fontSize: ".86rem",
                  fontWeight: 600,
                  color: "#0f172a",
                  width: 160
                }}
              />
            )}
          </div>
        </div>

        {/* Progression Table Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Layers size={17} style={{ color: "var(--cobalt)" }} />
            <h3 style={{ margin: 0, fontSize: ".94rem", fontWeight: 800, color: "#0f172a" }}>
              Class Progression & Student Placement
            </h3>
          </div>
          <span style={{ fontSize: ".8rem", color: "#64748b" }}>
            Total active students: <strong>{summary.total}</strong>
          </span>
        </div>

        {/* Class by Class Accordion */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {sortedClasses.map(c => {
            const classId = String(c.id);
            const students = classStudentsMap[classId] ?? [];
            const targetClassId = classTargets[classId];
            const targetClassObj = allClasses.find(cls => cls.id === targetClassId);
            const isExpanded = expandedClasses.has(classId);
            const isGraduatingClass = targetClassId === "graduate";

            return (
              <div
                key={classId}
                style={{
                  borderRadius: 10,
                  border: students.length > 0 ? "1.5px solid #cbd5e1" : "1px solid #e2e8f0",
                  background: students.length > 0 ? "#fff" : "#fafafa",
                  overflow: "hidden",
                  transition: "all 0.15s ease"
                }}
              >
                {/* Class Row Header */}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 14px",
                    background: students.length > 0 ? "#f8fafc" : "#f1f5f9",
                    cursor: students.length > 0 ? "pointer" : "default",
                    gap: 10
                  }}
                  onClick={() => students.length > 0 && toggleClassExpand(classId)}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {students.length > 0 && (
                      <span style={{ color: "#64748b" }}>
                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </span>
                    )}
                    <span style={{ fontWeight: 800, fontSize: ".92rem", color: "#1e293b" }}>
                      {String(c.name)}
                    </span>
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: ".74rem",
                        fontWeight: 700,
                        background: students.length > 0 ? "var(--cobalt-tint)" : "#e2e8f0",
                        color: students.length > 0 ? "var(--cobalt-dark)" : "#64748b"
                      }}
                    >
                      {students.length} student{students.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {/* Target Class Selection */}
                  <div
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                    onClick={e => e.stopPropagation()}
                  >
                    <ArrowRight size={15} style={{ color: "#64748b" }} />
                    <span style={{ fontSize: ".84rem", fontWeight: 600, color: "#475569" }}>
                      Promote to:
                    </span>
                    <select
                      value={targetClassId}
                      onChange={e => handleClassTargetChange(classId, e.target.value)}
                      style={{
                        height: 34,
                        padding: "0 10px",
                        borderRadius: 6,
                        border: isGraduatingClass ? "1.5px solid #10b981" : "1.5px solid var(--cobalt-bright)",
                        background: isGraduatingClass ? "#ecfdf5" : "#fff",
                        color: isGraduatingClass ? "#065f46" : "var(--cobalt-dark)",
                        fontWeight: 700,
                        fontSize: ".84rem",
                        cursor: "pointer"
                      }}
                    >
                      {sortedClasses
                        .filter(targetCls => targetCls.id !== c.id)
                        .map(targetCls => (
                          <option key={String(targetCls.id)} value={String(targetCls.id)}>
                            {String(targetCls.name)}
                          </option>
                        ))}
                      <option value="graduate">🎓 Graduate (Complete Schooling)</option>
                    </select>
                  </div>
                </div>

                {/* Students list inside class */}
                {isExpanded && students.length > 0 && (
                  <div style={{ padding: "10px 14px", borderTop: "1px solid #e2e8f0" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".83rem" }}>
                      <thead>
                        <tr style={{ textAlign: "left", color: "#64748b", borderBottom: "1px solid #e2e8f0" }}>
                          <th style={{ padding: "6px 8px" }}>Student</th>
                          <th style={{ padding: "6px 8px" }}>Current Batch</th>
                          <th style={{ padding: "6px 8px" }}>Target Placement</th>
                          <th style={{ padding: "6px 8px" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {students.map(s => {
                          const studentId = String(s.id);
                          const currentBatch = allBatches.find(b => b.id === s.batch_id);
                          const action = studentActions[studentId] ?? (isGraduatingClass ? "graduate" : "promote");
                          const batchInfo = resolveTargetBatch(s, classId);

                          return (
                            <tr key={studentId} style={{ borderBottom: "1px solid #f1f5f9" }}>
                              <td style={{ padding: "8px" }}>
                                <div style={{ display: "flex", flexDirection: "column" }}>
                                  <strong style={{ color: "#0f172a" }}>{String(s.name)}</strong>
                                  <span style={{ fontSize: ".74rem", color: "#64748b" }}>
                                    {String(s.admission_number ?? "")}
                                  </span>
                                </div>
                              </td>

                              <td style={{ padding: "8px" }}>
                                <span style={{ padding: "2px 7px", borderRadius: 4, background: "#f1f5f9", fontWeight: 600, color: "#334155" }}>
                                  {String(currentBatch?.name ?? "—")}
                                </span>
                              </td>

                              <td style={{ padding: "8px" }}>
                                {action === "retain" ? (
                                  <span style={{ color: "#d97706", fontWeight: 600, fontSize: ".78rem" }}>
                                    Retaining in {String(c.name)} ({String(currentBatch?.name ?? "No batch")})
                                  </span>
                                ) : action === "graduate" ? (
                                  <span style={{ color: "#059669", fontWeight: 700, fontSize: ".78rem" }}>
                                    🎓 Status: Graduated
                                  </span>
                                ) : (
                                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                    <span style={{ color: "var(--cobalt-dark)", fontWeight: 700 }}>
                                      {String(targetClassObj?.name ?? "Next Class")}
                                    </span>
                                    <span>&rarr;</span>
                                    {batchInfo?.availableBatches && (batchInfo.availableBatches.length > 1 || (batchInfo.isAutoCreate && batchInfo.availableBatches.length > 0)) ? (
                                      <select
                                        value={studentBatchOverrides[studentId] || batchInfo.batchId || ""}
                                        onChange={e =>
                                          setStudentBatchOverrides(prev => ({
                                            ...prev,
                                            [studentId]: e.target.value
                                          }))
                                        }
                                        style={{ height: 26, padding: "0 6px", fontSize: ".78rem", borderRadius: 4, border: "1px solid #cbd5e1" }}
                                      >
                                        {batchInfo.isAutoCreate && <option value="">{batchInfo.batchName} (new)</option>}
                                        {batchInfo.availableBatches.map(b => (
                                          <option key={String(b.id)} value={String(b.id)}>
                                            {String(b.name)}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span style={{ padding: "2px 6px", borderRadius: 4, background: "var(--cobalt-tint)", color: "var(--cobalt-dark)", fontSize: ".76rem", fontWeight: 700 }}>
                                        {batchInfo?.batchName ?? "No batch"}
                                        {batchInfo?.isAutoCreate && " (new)"}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>

                              <td style={{ padding: "8px" }}>
                                <select
                                  value={action}
                                  onChange={e =>
                                    setStudentActions(prev => ({
                                      ...prev,
                                      [studentId]: e.target.value as "promote" | "graduate" | "retain"
                                    }))
                                  }
                                  style={{
                                    height: 28,
                                    padding: "0 8px",
                                    borderRadius: 6,
                                    border:
                                      action === "promote"
                                        ? "1px solid var(--cobalt-bright)"
                                        : action === "graduate"
                                        ? "1px solid #10b981"
                                        : "1px solid #f59e0b",
                                    background:
                                      action === "promote"
                                        ? "var(--cobalt-soft)"
                                        : action === "graduate"
                                        ? "#f0fdf4"
                                        : "#fffbeb",
                                    color:
                                      action === "promote"
                                        ? "var(--cobalt-dark)"
                                        : action === "graduate"
                                        ? "#065f46"
                                        : "#b45309",
                                    fontWeight: 700,
                                    fontSize: ".78rem",
                                    cursor: "pointer"
                                  }}
                                >
                                  <option value="promote">Promote</option>
                                  <option value="graduate">Graduate</option>
                                  <option value="retain">Retain in class</option>
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {error && (
          <div
            style={{
              padding: "10px 14px",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: 8,
              color: "#b91c1c",
              fontSize: ".84rem",
              display: "flex",
              alignItems: "center",
              gap: 8
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "14px 20px",
          background: "#f8fafc",
          borderTop: "1px solid #e2e8f0",
          gap: 12
        }}
      >
        {/* Statistics Pills */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: ".8rem" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 9px",
              borderRadius: 6,
              background: "var(--cobalt-tint)",
              color: "var(--cobalt-dark)",
              fontWeight: 700
            }}
          >
            <TrendingUp size={13} /> {summary.toPromote} Promoted
          </span>
          {summary.toGraduate > 0 && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 9px",
                borderRadius: 6,
                background: "#ecfdf5",
                color: "#065f46",
                fontWeight: 700
              }}
            >
              <GraduationCap size={13} /> {summary.toGraduate} Graduating
            </span>
          )}
          {summary.toRetain > 0 && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 9px",
                borderRadius: 6,
                background: "#fffbeb",
                color: "#92400e",
                fontWeight: 700
              }}
            >
              ⏸️ {summary.toRetain} Retaining
            </span>
          )}
        </div>

        {/* Buttons */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={close}
            disabled={busy}
            style={{ cursor: busy ? "not-allowed" : "pointer" }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={handlePromoteSubmit}
            disabled={busy || summary.total === 0}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "var(--cobalt)",
              borderColor: "var(--cobalt)",
              padding: "8px 18px",
              fontWeight: 700,
              cursor: busy || summary.total === 0 ? "not-allowed" : "pointer"
            }}
          >
            <TrendingUp size={16} />
            {busy ? "Promoting..." : `Confirm & Promote (${summary.toPromote} Students)`}
          </button>
        </div>
      </div>
    </dialog>
  );
}
