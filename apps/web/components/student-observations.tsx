"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, CalendarDays, Edit3, Plus, Search, Trash2, UsersRound } from "lucide-react";
import { label, list, rowName, type Data, type Item } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { eligibleRoster } from "./roster";
import { Modal, type RunCommand } from "./records";
import { Empty, Initials, Notice, PageHeading } from "./ui";

const ATTENTIVENESS_OPTIONS = [
  "highly_attentive",
  "attentive",
  "moderately_attentive",
  "requires_attention",
  "not_observed",
] as const;

const PARTICIPATION_OPTIONS = ["active", "moderate", "limited", "not_observed"] as const;

const UNDERSTANDING_OPTIONS = [
  "demonstrated_understanding",
  "requires_practice",
  "requires_revision",
  "not_assessed",
] as const;

export function StudentObservationsPage({
  data,
  base,
  staffId = null,
  userName = "",
  run,
  create = false,
}: {
  data: Data;
  base: string;
  staffId?: string | null;
  userName?: string;
  run: RunCommand;
  create?: boolean;
}) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);
  const staffScope = useMemo(
    () => resolveStaffSubjectScope(data, staffId, userName),
    [data, staffId, userName]
  );

  const allClasses = useMemo(() => {
    const raw = list(data, "classes");
    return [...raw].sort((a, b) => {
      const aAssigned = staffScope.assignedClassIds.has(a.id);
      const bAssigned = staffScope.assignedClassIds.has(b.id);
      if (aAssigned !== bAssigned) return aAssigned ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), undefined, { numeric: true });
    });
  }, [data, staffScope.assignedClassIds]);

  const allBatches = useMemo(() => {
    const raw = list(data, "batches");
    return [...raw].sort((a, b) => {
      const aAssigned = staffScope.assignedBatchIds.has(a.id);
      const bAssigned = staffScope.assignedBatchIds.has(b.id);
      if (aAssigned !== bAssigned) return aAssigned ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [data, staffScope.assignedBatchIds]);

  const subjectChoices = useMemo(() => {
    if (staffScope.handledSubjects.length > 0) {
      const handled = staffScope.handledSubjects.filter(s => !s.id.startsWith("name:"));
      if (handled.length > 0) return handled;
    }
    return list(data, "subjects").map(s => ({ id: s.id, name: String(s.name ?? "Subject") }));
  }, [data, staffScope.handledSubjects]);

  // Page filters
  const [filterClassId, setFilterClassId] = useState("");
  const [filterBatchId, setFilterBatchId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  // Modal state
  const [modalOpen, setModalOpen] = useState(Boolean(create));
  const [editingEntry, setEditingEntry] = useState<Item | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);

  // Form fields
  const defaultClassId = allClasses[0]?.id ?? "";
  const defaultBatchForClass = (clsId: string) =>
    allBatches.find(b => !clsId || b.class_id === clsId)?.id ?? "";

  const [formClassId, setFormClassId] = useState<string>(defaultClassId);
  const [formBatchId, setFormBatchId] = useState<string>(() => defaultBatchForClass(defaultClassId));
  const [formStudentId, setFormStudentId] = useState<string>("");
  const [formSubjectId, setFormSubjectId] = useState<string>(() => subjectChoices[0]?.id ?? "");
  const [formDate, setFormDate] = useState<string>(today);
  const [formAttentiveness, setFormAttentiveness] = useState<string>("attentive");
  const [formParticipation, setFormParticipation] = useState<string>("active");
  const [formUnderstanding, setFormUnderstanding] = useState<string>("demonstrated_understanding");
  const [formClasswork, setFormClasswork] = useState<boolean>(true);
  const [formNeedsSupport, setFormNeedsSupport] = useState<boolean>(false);
  const [formFollowUp, setFormFollowUp] = useState<boolean>(false);
  const [formRemarks, setFormRemarks] = useState<string>("");
  const [formError, setFormError] = useState<string>("");

  const formBatches = useMemo(
    () => allBatches.filter(b => !formClassId || b.class_id === formClassId),
    [allBatches, formClassId]
  );

  const formStudents = useMemo(() => {
    if (formBatchId) {
      return eligibleRoster(data, formBatchId, formDate);
    }
    const batchIdsForClass = new Set(formBatches.map(b => b.id));
    return list(data, "students")
      .filter(s => s.active !== false && (!formClassId || batchIdsForClass.has(String(s.batch_id))))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [data, formBatchId, formDate, formBatches, formClassId]);

  const effectiveStudentId = formStudents.some(s => s.id === formStudentId)
    ? formStudentId
    : (formStudents[0]?.id ?? "");

  function openAddModal() {
    const initialCls = allClasses[0]?.id ?? "";
    const initialBatch = defaultBatchForClass(initialCls);
    const initialRoster = initialBatch ? eligibleRoster(data, initialBatch, today) : [];
    setEditingEntry(null);
    setFormClassId(initialCls);
    setFormBatchId(initialBatch);
    setFormStudentId(initialRoster[0]?.id ?? "");
    setFormSubjectId(subjectChoices[0]?.id ?? "");
    setFormDate(today);
    setFormAttentiveness("attentive");
    setFormParticipation("active");
    setFormUnderstanding("demonstrated_understanding");
    setFormClasswork(true);
    setFormNeedsSupport(false);
    setFormFollowUp(false);
    setFormRemarks("");
    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(row: Item) {
    const studentObj = list(data, "students").find(s => s.id === row.student_id);
    const batchObj = allBatches.find(b => b.id === studentObj?.batch_id);
    setEditingEntry(row);
    setFormClassId(String(batchObj?.class_id ?? allClasses[0]?.id ?? ""));
    setFormBatchId(String(batchObj?.id ?? ""));
    setFormStudentId(String(row.student_id ?? ""));
    setFormSubjectId(String(row.subject_id ?? subjectChoices[0]?.id ?? ""));
    setFormDate(String(row.observed_on ?? today).slice(0, 10));
    setFormAttentiveness(String(row.attentiveness ?? "attentive"));
    setFormParticipation(String(row.participation ?? "active"));
    setFormUnderstanding(String(row.understanding ?? "demonstrated_understanding"));
    setFormClasswork(Boolean(row.completed_classwork));
    setFormNeedsSupport(Boolean(row.needs_support));
    setFormFollowUp(Boolean(row.follow_up));
    setFormRemarks(String(row.remarks ?? ""));
    setFormError("");
    setModalOpen(true);
  }

  async function handleSaveObservation(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (!effectiveStudentId) {
      setFormError("Please select a student from your class and batch.");
      return;
    }
    if (!formRemarks.trim()) {
      setFormError("Please enter an observation note so it reflects in Student Performance.");
      return;
    }

    setBusy(true);
    try {
      const id = String(editingEntry?.id ?? crypto.randomUUID());
      await run({
        operation: "save",
        module: "student-observations",
        id,
        create: !editingEntry,
        values: {
          student_id: effectiveStudentId,
          staff_id: staffScope.staff?.id ?? staffId ?? null,
          subject_id: formSubjectId || null,
          observed_on: formDate || today,
          attentiveness: formAttentiveness || null,
          participation: formParticipation || null,
          understanding: formUnderstanding || null,
          completed_classwork: formClasswork,
          needs_support: formNeedsSupport,
          follow_up: formFollowUp,
          remarks: formRemarks.trim(),
          session_id: editingEntry?.session_id ?? null,
        },
      });
      setModalOpen(false);
      setNotice({ success: "Observation note saved and reflected in Student Performance." });
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingEntry) return;
    setBusy(true);
    setNotice({});
    try {
      await run({
        operation: "delete",
        module: "student-observations",
        id: String(deletingEntry.id),
      });
      setDeletingEntry(null);
      setNotice({ success: "Observation record deleted." });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const observationRows = useMemo(() => {
    const sessionsMap = new Map(list(data, "class_sessions").map(s => [s.id, s]));
    const studentsMap = new Map(list(data, "students").map(s => [s.id, s]));
    const batchesMap = new Map(list(data, "batches").map(b => [b.id, b]));
    const assignmentsMap = new Map(list(data, "staff_assignments").map(a => [a.id, a]));
    const q = search.trim().toLowerCase();

    return list(data, "student_observations")
      .map(row => {
        const student = studentsMap.get(String(row.student_id));
        const session = row.session_id ? sessionsMap.get(String(row.session_id)) : undefined;
        const asgn = session?.staff_assignment_id ? assignmentsMap.get(String(session.staff_assignment_id)) : undefined;
        const batchId = String(student?.batch_id ?? asgn?.batch_id ?? "");
        const batch = batchesMap.get(batchId);
        const classId = String(batch?.class_id ?? "");
        const subjectId = String(row.subject_id ?? session?.subject_id ?? asgn?.subject_id ?? "");
        const obsDate = String(row.observed_on ?? session?.date ?? row.created_at ?? "").slice(0, 10);
        const studentName = String(student?.name ?? "Student");
        const batchName = String(batch?.name ?? "—");
        const className = classId ? rowName(data, "classes", classId) : "—";
        const subjectName = subjectId ? rowName(data, "subjects", subjectId) : "General";

        return {
          row,
          obsDate,
          studentName,
          admissionNumber: String(student?.admission_number ?? ""),
          classId,
          className,
          batchId,
          batchName,
          subjectName,
          isStandalone: !row.session_id,
          canModify: !row.session_id && (!row.staff_id || !staffScope.staff?.id || row.staff_id === staffScope.staff.id),
        };
      })
      .filter(item => {
        if (filterClassId && item.classId !== filterClassId) return false;
        if (filterBatchId && item.batchId !== filterBatchId) return false;
        if (q) {
          const hay = [
            item.studentName,
            item.admissionNumber,
            item.className,
            item.batchName,
            item.subjectName,
            item.row.remarks,
            item.row.attentiveness,
            item.row.participation,
            item.row.understanding,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.obsDate.localeCompare(a.obsDate));
  }, [data, filterClassId, filterBatchId, search, staffScope.staff?.id]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeading
        title="Student Observations"
        detail="Select students from your classes to record classroom notes and observations that reflect in Student Performance."
      >
        <Link className="button button-secondary" href={`${base}/student-performance`}>
          Student Performance
        </Link>
        <button type="button" className="button button-primary" onClick={openAddModal}>
          <Plus size={16} /> Add record
        </button>
      </PageHeading>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      <div className="stats-grid-3" style={{ marginBottom: 0 }}>
        <div className="stat-card animated-card tone-cobalt">
          <span className="feature-icon cobalt"><BookOpen size={19} /></span>
          <span className="stat-label">Observations Recorded</span>
          <strong>{observationRows.length}</strong>
          <span className="stat-note">Matching active filters</span>
        </div>
        <div className="stat-card animated-card tone-navy" style={{ animationDelay: "50ms" }}>
          <span className="feature-icon navy"><UsersRound size={19} /></span>
          <span className="stat-label">Completed Classwork</span>
          <strong>{observationRows.filter(item => item.row.completed_classwork === true).length}</strong>
          <span className="stat-note">Students marked complete</span>
        </div>
        <div className="stat-card animated-card tone-crimson" style={{ animationDelay: "100ms" }}>
          <span className="feature-icon crimson"><CalendarDays size={19} /></span>
          <span className="stat-label">Follow-up / Support</span>
          <strong>{observationRows.filter(item => item.row.needs_support === true || item.row.follow_up === true).length}</strong>
          <span className="stat-note">Flagged for attention</span>
        </div>
      </div>

      <section className="panel padded-panel">
        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <select
            aria-label="Filter by class"
            value={filterClassId}
            onChange={e => {
              const cls = e.target.value;
              setFilterClassId(cls);
              if (filterBatchId && !allBatches.some(b => b.id === filterBatchId && (!cls || b.class_id === cls))) {
                setFilterBatchId("");
              }
            }}
          >
            <option value="">All classes</option>
            {allClasses.map(c => (
              <option key={c.id} value={c.id}>
                {staffScope.assignedClassIds.has(c.id) ? `★ ${String(c.name)} (Assigned)` : String(c.name)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by batch"
            value={filterBatchId}
            onChange={e => setFilterBatchId(e.target.value)}
          >
            <option value="">All batches</option>
            {allBatches
              .filter(b => !filterClassId || b.class_id === filterClassId)
              .map(b => (
                <option key={b.id} value={b.id}>{String(b.name)}</option>
              ))}
          </select>

          <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#64748b" }} />
            <input
              type="text"
              aria-label="Search student observations"
              placeholder="Search student, subject, or note…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: "100%", paddingLeft: 30 }}
            />
          </div>
        </div>

        {observationRows.length > 0 ? (
          <>
            <div className="desktop-table-only table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Student</th>
                    <th>Class &amp; Batch</th>
                    <th>Subject</th>
                    <th>Ratings</th>
                    <th>Observation Note</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {observationRows.map(item => (
                    <tr key={item.row.id}>
                      <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{item.obsDate || "—"}</td>
                      <td>
                        <span className="person-cell">
                          <Initials name={item.studentName} />
                          <div>
                            <strong>{item.studentName}</strong>
                            {item.admissionNumber && (
                              <small style={{ display: "block", color: "#64748b" }}>{item.admissionNumber}</small>
                            )}
                          </div>
                        </span>
                      </td>
                      <td>{item.className} · {item.batchName}</td>
                      <td>
                        <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".78rem" }}>
                          {item.subjectName}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {Boolean(item.row.attentiveness) && (
                            <span className="tag">{label(item.row.attentiveness)}</span>
                          )}
                          {Boolean(item.row.participation) && (
                            <span className="tag">{label(item.row.participation)}</span>
                          )}
                          {Boolean(item.row.needs_support) && (
                            <span style={{ padding: "2px 7px", borderRadius: 999, fontSize: ".72rem", fontWeight: 700, background: "#fef2f2", color: "#dc2626" }}>
                              Needs support
                            </span>
                          )}
                          {Boolean(item.row.follow_up) && (
                            <span style={{ padding: "2px 7px", borderRadius: 999, fontSize: ".72rem", fontWeight: 700, background: "#fef3c7", color: "#b45309" }}>
                              Follow-up
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ maxWidth: 320 }}>
                        <span style={{ color: "#0f172a" }}>{item.row.remarks ? String(item.row.remarks) : "—"}</span>
                      </td>
                      <td>
                        <div className="row-field">
                          {item.canModify ? (
                            <>
                              <button
                                type="button"
                                className="text-link"
                                onClick={() => openEditModal(item.row)}
                              >
                                <Edit3 size={13} style={{ display: "inline", marginRight: 3 }} /> Edit
                              </button>
                              <button
                                type="button"
                                className="text-link"
                                style={{ color: "#dc2626" }}
                                onClick={() => setDeletingEntry(item.row)}
                              >
                                <Trash2 size={13} style={{ display: "inline", marginRight: 3 }} /> Delete
                              </button>
                            </>
                          ) : (
                            <small style={{ color: "#64748b" }}>From session</small>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards-only">
              {observationRows.map(item => (
                <div key={item.row.id} className="mobile-record-card">
                  <div className="mobile-record-card-head">
                    <span className="person-cell">
                      <Initials name={item.studentName} />
                      <div>
                        <strong>{item.studentName}</strong>
                        <small style={{ display: "block", color: "#64748b" }}>
                          {item.className} · {item.batchName}
                        </small>
                      </div>
                    </span>
                    <span className="tag">{item.subjectName}</span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                    <span style={{ fontSize: ".76rem", fontWeight: 700, color: "#475569" }}>
                      {item.obsDate || "—"}
                    </span>
                    {Boolean(item.row.attentiveness) && (
                      <span className="tag">{label(item.row.attentiveness)}</span>
                    )}
                    {Boolean(item.row.participation) && (
                      <span className="tag">{label(item.row.participation)}</span>
                    )}
                    {Boolean(item.row.needs_support) && (
                      <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: ".74rem", fontWeight: 700, background: "#fef2f2", color: "#dc2626" }}>
                        Needs support
                      </span>
                    )}
                    {Boolean(item.row.follow_up) && (
                      <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: ".74rem", fontWeight: 700, background: "#fef3c7", color: "#b45309" }}>
                        Follow-up
                      </span>
                    )}
                  </div>

                  <div style={{ padding: "8px 10px", borderRadius: 8, background: "#f8fafc", border: "1px solid #edf0f7", fontSize: ".86rem", color: "#0f172a" }}>
                    {item.row.remarks ? String(item.row.remarks) : "—"}
                  </div>

                  {item.canModify ? (
                    <div className="mobile-record-card-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openEditModal(item.row)}
                      >
                        <Edit3 size={14} /> Edit Note
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ color: "#dc2626", borderColor: "#fecaca" }}
                        onClick={() => setDeletingEntry(item.row)}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </div>
                  ) : (
                    <small style={{ color: "#64748b" }}>Recorded during class session</small>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <Empty
            title="No student observations recorded yet"
            text='Click "Add record" above to select a student from your classes and record a note for Student Performance.'
          />
        )}
      </section>

      {modalOpen && (
        <Modal
          title={editingEntry ? "Edit student observation" : "Add student observation"}
          close={() => !busy && setModalOpen(false)}
          style={{ maxWidth: 680 }}
        >
          <form onSubmit={handleSaveObservation} className="record-form">
            <div className="form-grid">
              <label>
                <span><UsersRound size={13} style={{ display: "inline", marginRight: 4 }} />Class</span>
                <select
                  aria-label="Class"
                  value={formClassId}
                  onChange={e => {
                    const cls = e.target.value;
                    setFormClassId(cls);
                    const nextBatch = defaultBatchForClass(cls);
                    setFormBatchId(nextBatch);
                    const nextRoster = nextBatch ? eligibleRoster(data, nextBatch, formDate) : [];
                    setFormStudentId(nextRoster[0]?.id ?? "");
                  }}
                  disabled={Boolean(editingEntry)}
                >
                  <option value="">All classes</option>
                  {allClasses.map(c => (
                    <option key={c.id} value={c.id}>
                      {staffScope.assignedClassIds.has(c.id) ? `★ ${String(c.name)} (Assigned)` : String(c.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Batch</span>
                <select
                  aria-label="Batch"
                  value={formBatchId}
                  onChange={e => {
                    const bId = e.target.value;
                    setFormBatchId(bId);
                    const nextRoster = bId ? eligibleRoster(data, bId, formDate) : [];
                    setFormStudentId(nextRoster[0]?.id ?? "");
                  }}
                  disabled={Boolean(editingEntry)}
                >
                  <option value="">All batches</option>
                  {formBatches.map(b => (
                    <option key={b.id} value={b.id}>{String(b.name)}</option>
                  ))}
                </select>
              </label>

              <label style={{ gridColumn: "1 / -1" }}>
                <span>Student *</span>
                <select
                  aria-label="Student"
                  value={effectiveStudentId}
                  onChange={e => setFormStudentId(e.target.value)}
                  disabled={Boolean(editingEntry)}
                >
                  {formStudents.length === 0 ? (
                    <option value="">No active students found in selected class/batch</option>
                  ) : (
                    formStudents.map(s => (
                      <option key={s.id} value={s.id}>
                        {String(s.name)} {s.admission_number ? `(${String(s.admission_number)})` : ""}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label>
                <span><BookOpen size={13} style={{ display: "inline", marginRight: 4 }} />Subject</span>
                <select
                  aria-label="Subject"
                  value={formSubjectId}
                  onChange={e => setFormSubjectId(e.target.value)}
                >
                  <option value="">General</option>
                  {subjectChoices.map(sub => (
                    <option key={sub.id} value={sub.id}>{sub.name}</option>
                  ))}
                </select>
              </label>

              <label>
                <span><CalendarDays size={13} style={{ display: "inline", marginRight: 4 }} />Date</span>
                <input
                  type="date"
                  aria-label="Observation date"
                  value={formDate}
                  max={today}
                  onChange={e => setFormDate(e.target.value)}
                />
              </label>

              <label>
                <span>Attentiveness</span>
                <select value={formAttentiveness} onChange={e => setFormAttentiveness(e.target.value)}>
                  {ATTENTIVENESS_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>{label(opt)}</option>
                  ))}
                </select>
              </label>

              <label>
                <span>Participation</span>
                <select value={formParticipation} onChange={e => setFormParticipation(e.target.value)}>
                  {PARTICIPATION_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>{label(opt)}</option>
                  ))}
                </select>
              </label>

              <label style={{ gridColumn: "1 / -1" }}>
                <span>Understanding</span>
                <select value={formUnderstanding} onChange={e => setFormUnderstanding(e.target.value)}>
                  {UNDERSTANDING_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>{label(opt)}</option>
                  ))}
                </select>
              </label>

              <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: 16, padding: "4px 0" }}>
                <label className="checkbox-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={formClasswork} onChange={e => setFormClasswork(e.target.checked)} />
                  <span>Completed classwork</span>
                </label>
                <label className="checkbox-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={formNeedsSupport} onChange={e => setFormNeedsSupport(e.target.checked)} />
                  <span>Needs support</span>
                </label>
                <label className="checkbox-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={formFollowUp} onChange={e => setFormFollowUp(e.target.checked)} />
                  <span>Follow-up required</span>
                </label>
              </div>

              <label style={{ gridColumn: "1 / -1" }}>
                <span>Observation note *</span>
                <textarea
                  aria-label="Observation note"
                  placeholder="Enter classroom note, strengths, or support remarks (this will appear in the student's Performance Report)…"
                  value={formRemarks}
                  onChange={e => setFormRemarks(e.target.value)}
                  rows={4}
                />
              </label>
            </div>

            {formError && <Notice type="error">{formError}</Notice>}

            <div className="form-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setModalOpen(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Saving…" : editingEntry ? "Save changes" : "Save record"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deletingEntry && (
        <Modal title="Delete observation record" close={() => !busy && setDeletingEntry(null)}>
          <div className="delete-confirm-box">
            <p>
              Are you sure you want to delete this observation note? It will also be removed from Student Performance.
            </p>
            <div className="form-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDeletingEntry(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-primary"
                style={{ background: "#dc2626", borderColor: "#dc2626" }}
                onClick={handleConfirmDelete}
                disabled={busy}
              >
                {busy ? "Deleting…" : "Confirm delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
