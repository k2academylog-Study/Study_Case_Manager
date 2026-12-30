"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit2,
  FolderPlus,
  GraduationCap,
  Layers,
  Plus,
  PlusCircle,
  Trash2,
  Upload,
  UserRound,
  UsersRound,
  Sparkles,
  FileText
} from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { StaffSyllabusTargets } from "./staff-syllabus-targets";
import { deriveChapterStatus, deriveTopicStatus, resolveBatchSubjectPriorProgress } from "@/lib/syllabus-attendance";
import { scmPath } from "@/lib/scm-path";
import {
  parseSyllabusImportRows,
  readSpreadsheet,
  type SyllabusImportRow,
} from "@/lib/spreadsheet";
import { PageHeading, Empty, Status, Notice } from "./ui";
import { Modal, type RunCommand } from "./records";

function SyllabusTemplateLink() {
  return (
    <a className="button button-secondary" href={scmPath("/syllabus-template.csv")} download="syllabus-template.csv">
      <Download size={16} /> Download CSV template
    </a>
  );
}

export function SubjectsSyllabus({
  data,
  role,
  base,
  run,
  staffId = null,
}: {
  data: Data;
  role: string;
  base: string;
  run: RunCommand;
  staffId?: string | null;
}) {
  const admin = role === "admin";
  const staffScope = useMemo(
    () => (admin ? null : resolveStaffSubjectScope(data, staffId)),
    [admin, data, staffId]
  );
  const rawClasses = list(data, "classes");
  const classes = useMemo(() => {
    if (admin || !staffScope || staffScope.assignedClassIds.size === 0) return rawClasses;
    return [...rawClasses].sort((a, b) => {
      const aAssigned = staffScope.assignedClassIds.has(a.id);
      const bAssigned = staffScope.assignedClassIds.has(b.id);
      if (aAssigned && !bAssigned) return -1;
      if (!aAssigned && bAssigned) return 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [admin, rawClasses, staffScope]);
  const allBatches = list(data, "batches");
  const allSubjects = list(data, "subjects");
  const allStaffAssignments = list(data, "staff_assignments");
  const allCurricula = list(data, "syllabi");
  const allChapters = list(data, "chapters");
  const allTopics = list(data, "topics");
  const allSubtopics = list(data, "subtopics");
  const allAcademicYears = list(data, "academic_years");

  // Selection states
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id ?? "");
  const effectiveClassId = classes.some(c => c.id === selectedClassId) ? selectedClassId : (classes[0]?.id ?? "");
  const rawClassBatches = allBatches.filter(b => b.class_id === effectiveClassId);
  const classBatches = useMemo(() => {
    if (admin || !staffScope || staffScope.assignedBatchIds.size === 0) return rawClassBatches;
    return [...rawClassBatches].sort((a, b) => {
      const aAssigned = staffScope.assignedBatchIds.has(a.id);
      const bAssigned = staffScope.assignedBatchIds.has(b.id);
      if (aAssigned && !bAssigned) return -1;
      if (!aAssigned && bAssigned) return 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [admin, rawClassBatches, staffScope]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>(classBatches[0]?.id ?? "");

  // Update batch if current selected doesn't belong to selected class
  const activeBatch = classBatches.find(b => b.id === selectedBatchId) ?? classBatches[0];
  const effectiveBatchId = activeBatch?.id ?? "";

  // Academic year for this batch
  const academicYearId = activeBatch?.academic_year_id ?? allAcademicYears[0]?.id ?? "";

  // Filter curricula for selected class & academic year
  const classCurricula = allCurricula.filter(
    c => c.class_id === effectiveClassId && (c.academic_year_id === academicYearId || !academicYearId)
  );

  // Filter staff assignments for selected batch
  const batchAssignments = allStaffAssignments.filter(
    a => a.batch_id === effectiveBatchId && a.active !== false
  );
  const staffBatchAssignments = !admin && staffScope?.staff
    ? batchAssignments.filter(a => a.staff_id === staffScope.staff!.id)
    : batchAssignments;

  // Determine subjects visible in this class & batch
  const classSubjectIds = new Set([
    ...classCurricula.map(c => String(c.subject_id)),
    ...batchAssignments.map(a => String(a.subject_id))
  ]);

  const activeSubjects: Item[] = useMemo(() => {
    if (admin || !staffScope || (staffScope.handledSubjects.length === 0 && staffScope.assignments.length === 0)) {
      return allSubjects.filter(s => classSubjectIds.has(s.id));
    }
    const batchAssignedIds = new Set(staffBatchAssignments.map(a => String(a.subject_id)));
    const handledNames = new Set(staffScope.handledSubjectNames.map(name => name.toLowerCase()));
    const assignedAnyIds = new Set(staffScope.assignments.map(a => String(a.subject_id)));
    const matched: Item[] = [];
    const seen = new Set<string>();
    for (const sub of allSubjects) {
      const nameKey = String(sub.name ?? "").trim().toLowerCase();
      const inBatch = batchAssignedIds.has(sub.id);
      const inHandled = handledNames.has(nameKey);
      const inAnyAssignment = staffBatchAssignments.length === 0 && assignedAnyIds.has(sub.id);
      if (inBatch || inHandled || inAnyAssignment) {
        if (!seen.has(nameKey || sub.id)) {
          seen.add(nameKey || sub.id);
          matched.push(sub);
        }
      }
    }
    for (const h of staffScope.handledSubjects) {
      const nameKey = h.name.toLowerCase();
      if (!seen.has(nameKey)) {
        seen.add(nameKey);
        matched.push({ id: h.id, name: h.name });
      }
    }
    return matched;
  }, [admin, allSubjects, classSubjectIds, staffBatchAssignments, staffScope]);

  const availableOtherSubjects = allSubjects.filter(s => !classSubjectIds.has(s.id));

  // Selected subject
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const effectiveSubjectId = (activeSubjects.some(s => s.id === selectedSubjectId) ? selectedSubjectId : activeSubjects[0]?.id) ?? "";
  const currentSubject = activeSubjects.find(s => s.id === effectiveSubjectId) ?? allSubjects.find(s => s.id === effectiveSubjectId);

  const batchSubjectProgress = useMemo(
    () => resolveBatchSubjectPriorProgress(data, effectiveBatchId, effectiveSubjectId, null),
    [data, effectiveBatchId, effectiveSubjectId]
  );

  const topicSubtopicsLookup = useMemo(() => {
    const map: Record<string, Item[]> = {};
    for (const tp of allTopics) {
      map[tp.id] = allSubtopics.filter(st => st.topic_id === tp.id);
    }
    return map;
  }, [allTopics, allSubtopics]);

  // Active curriculum record for the selected subject + class + year
  const currentCurriculum = classCurricula.find(c => c.subject_id === effectiveSubjectId);

  // Active subject's chapters
  const currentChapters = allChapters
    .filter(c => c.syllabus_id === currentCurriculum?.id)
    .sort((a, b) => Number(a.position ?? 1) - Number(b.position ?? 1));

  // Expanded chapter tracking
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});

  // Modals state
  const [modalType, setModalType] = useState<"chapter" | "import-chapters" | "topic" | "subtopic" | "subject" | "delete" | null>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [parentContext, setParentContext] = useState<{ chapterId?: string; topicId?: string; subjectId?: string }>({});
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});
  const [busy, setBusy] = useState(false);

  // Import modal states
  const [importRows, setImportRows] = useState<SyllabusImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importError, setImportError] = useState("");

  // Form states for modals
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formMinutes, setFormMinutes] = useState(45);
  const [formWeight, setFormWeight] = useState(1);
  const [formPosition, setFormPosition] = useState(1);

  function openAddChapter() {
    setModalType("chapter");
    setEditingItem(null);
    setFormName("");
    setFormPosition(currentChapters.length + 1);
  }

  function openImportChapters() {
    setModalType("import-chapters");
    setImportRows([]);
    setImportFileName("");
    setImportError("");
  }

  async function handleChapterSpreadsheet(file?: File) {
    if (!file) return;
    setImportError("");
    try {
      const sheet = await readSpreadsheet(file);
      const nextPosition = currentChapters.reduce((max, row) => Math.max(max, Number(row.position ?? 0)), 0) + 1;
      const parsed = parseSyllabusImportRows(sheet, nextPosition, currentChapters);
      setImportRows(parsed);
      setImportFileName(file.name);
    } catch (err) {
      setImportRows([]);
      setImportFileName(file.name);
      setImportError((err as Error).message);
    }
  }

  async function handleImportChapters() {
    if (!importRows.length || busy) return;
    setBusy(true);
    setImportError("");
    setNotice({});
    try {
      const syllabusId = await ensureCurriculum();
      const chunkSize = 300;
      let chCount = 0;
      let topCount = 0;
      let subCount = 0;
      for (let i = 0; i < importRows.length; i += chunkSize) {
        const res = (await run({
          operation: "import-syllabus",
          syllabusId,
          rows: importRows.slice(i, i + chunkSize),
        })) as { created?: { chapters?: number; topics?: number; subtopics?: number } } | undefined;
        chCount += res?.created?.chapters ?? 0;
        topCount += res?.created?.topics ?? 0;
        subCount += res?.created?.subtopics ?? 0;
      }
      if (!chCount && !topCount && !subCount) {
        chCount = new Set(importRows.map(r => r.chapterName.toLowerCase())).size;
        topCount = new Set(importRows.filter(r => r.topicName).map(r => `${r.chapterName.toLowerCase()}:${r.topicName!.toLowerCase()}`)).size;
        subCount = new Set(importRows.filter(r => r.topicName && r.subtopicName).map(r => `${r.chapterName.toLowerCase()}:${r.topicName!.toLowerCase()}:${r.subtopicName!.toLowerCase()}`)).size;
      }
      setModalType(null);
      setNotice({
        success: `Imported into ${String(currentSubject?.name ?? "subject")}: ${chCount} ${chCount === 1 ? "chapter" : "chapters"}, ${topCount} ${topCount === 1 ? "topic" : "topics"}, ${subCount} ${subCount === 1 ? "subtopic" : "subtopics"}.`
      });
      setImportRows([]);
      setImportFileName("");
    } catch (err) {
      setImportError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openEditChapter(chap: Item) {
    setModalType("chapter");
    setEditingItem(chap);
    setFormName(String(chap.name ?? ""));
    setFormPosition(Number(chap.position ?? 1));
  }

  function openAddTopic(chapterId: string) {
    setModalType("topic");
    setEditingItem(null);
    setParentContext({ chapterId });
    setFormName("");
    setFormDesc("");
    setFormMinutes(45);
    setFormWeight(1);
  }

  function openEditTopic(topic: Item) {
    setModalType("topic");
    setEditingItem(topic);
    setParentContext({ chapterId: String(topic.chapter_id) });
    setFormName(String(topic.name ?? ""));
    setFormDesc(String(topic.description ?? ""));
    setFormMinutes(Number(topic.estimated_minutes ?? 45));
    setFormWeight(Number(topic.weight ?? 1));
  }

  function openAddSubtopic(topicId: string) {
    setModalType("subtopic");
    setEditingItem(null);
    setParentContext({ topicId });
    setFormName("");
    setFormDesc("");
    setFormMinutes(15);
  }

  function openEditSubtopic(sub: Item) {
    setModalType("subtopic");
    setEditingItem(sub);
    setParentContext({ topicId: String(sub.topic_id) });
    setFormName(String(sub.name ?? ""));
    setFormDesc(String(sub.description ?? ""));
    setFormMinutes(Number(sub.estimated_minutes ?? 15));
  }

  function openAddSubject() {
    setModalType("subject");
    setFormName("");
    setFormDesc("");
  }

  function confirmDelete(item: Item, moduleType: "chapters" | "topics" | "subtopics" | "curricula") {
    setNotice({});
    setModalType("delete");
    setEditingItem(item);
    setParentContext({ subjectId: moduleType });
  }

  function confirmSubjectRemoval(subject: Item, curriculum: Item | undefined, chapterCount: number) {
    const assigned = allStaffAssignments.some(a => a.subject_id === subject.id && a.active !== false &&
      classBatches.some(b => b.id === a.batch_id && b.academic_year_id === academicYearId));
    const reason = assigned || !curriculum
      ? "This subject has a teaching assignment. Review it in Teaching assignments before removing the subject."
      : chapterCount > 0 ? "Remove the chapters from this syllabus first. This protects their topics and progress." : "";
    confirmDelete({
      id: curriculum?.id ?? "", name: subject.name, reason,
      className: rowName(data, "classes", effectiveClassId),
      yearName: rowName(data, "academic_years", academicYearId),
    }, "curricula");
  }

  // Ensure curriculum exists when adding chapters
  async function ensureCurriculum(): Promise<string> {
    if (currentCurriculum?.id) return currentCurriculum.id;
    const curriculumId = crypto.randomUUID();
    const subName = currentSubject?.name ?? "Subject";
    const clsName = rowName(data, "classes", selectedClassId);
    await run({
      operation: "save",
      module: "curricula",
      id: curriculumId,
      create: true,
      values: {
        name: `${subName} Curriculum - ${clsName}`,
        academic_year_id: academicYearId,
        class_id: selectedClassId,
        subject_id: effectiveSubjectId
      }
    });
    return curriculumId;
  }

  async function handleSaveChapter(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim()) return;
    setBusy(true);
    setNotice({});
    try {
      const syllabusId = await ensureCurriculum();
      const id = editingItem?.id ?? crypto.randomUUID();
      await run({
        operation: "save",
        module: "chapters",
        id,
        create: !editingItem,
        values: {
          name: formName.trim(),
          syllabus_id: syllabusId,
          position: formPosition
        }
      });
      setModalType(null);
      setNotice({ success: editingItem ? "Chapter updated." : "Chapter created successfully." });
      setExpandedChapters(prev => ({ ...prev, [id]: true }));
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim() || !parentContext.chapterId) return;
    setBusy(true);
    setNotice({});
    try {
      const id = editingItem?.id ?? crypto.randomUUID();
      await run({
        operation: "save",
        module: "topics",
        id,
        create: !editingItem,
        values: {
          name: formName.trim(),
          chapter_id: parentContext.chapterId,
          description: formDesc.trim() || null,
          estimated_minutes: Number(formMinutes),
          weight: Number(formWeight)
        }
      });
      setModalType(null);
      setNotice({ success: editingItem ? "Topic updated." : "Topic added to chapter." });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSubtopic(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim() || !parentContext.topicId) return;
    setBusy(true);
    setNotice({});
    try {
      const id = editingItem?.id ?? crypto.randomUUID();
      await run({
        operation: "save",
        module: "subtopics",
        id,
        create: !editingItem,
        values: {
          name: formName.trim(),
          topic_id: parentContext.topicId,
          description: formDesc.trim() || null,
          estimated_minutes: Number(formMinutes)
        }
      });
      setModalType(null);
      setNotice({ success: editingItem ? "Subtopic updated." : "Subtopic added." });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim()) return;
    setBusy(true);
    setNotice({});
    try {
      const subjectId = crypto.randomUUID();
      await run({
        operation: "save",
        module: "subjects",
        id: subjectId,
        create: true,
        values: {
          name: formName.trim(),
          description: formDesc.trim() || null
        }
      });

      // Automatically create curriculum for this class
      if (selectedClassId && academicYearId) {
        const clsName = rowName(data, "classes", selectedClassId);
        await run({
          operation: "save",
          module: "curricula",
          id: crypto.randomUUID(),
          create: true,
          values: {
            name: `${formName.trim()} Curriculum - ${clsName}`,
            academic_year_id: academicYearId,
            class_id: selectedClassId,
            subject_id: subjectId
          }
        });
      }

      setSelectedSubjectId(subjectId);
      setModalType(null);
      setNotice({ success: `Subject "${formName.trim()}" added and configured for this class.` });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableExistingSubject(subjectId: string) {
    setBusy(true);
    setNotice({});
    try {
      const sub = allSubjects.find(s => s.id === subjectId);
      const clsName = rowName(data, "classes", selectedClassId);
      await run({
        operation: "save",
        module: "curricula",
        id: crypto.randomUUID(),
        create: true,
        values: {
          name: `${sub?.name ?? "Subject"} Curriculum - ${clsName}`,
          academic_year_id: academicYearId,
          class_id: selectedClassId,
          subject_id: subjectId
        }
      });
      setSelectedSubjectId(subjectId);
      setNotice({ success: `Subject "${sub?.name}" is now enabled for this class.` });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteItem() {
    if (!editingItem || !parentContext.subjectId || editingItem.reason || busy) return;
    setBusy(true);
    setNotice({});
    try {
      await run({
        operation: "delete",
        module: parentContext.subjectId,
        id: editingItem.id
      });
      setModalType(null);
      setNotice({ success: parentContext.subjectId === "curricula"
        ? `${editingItem.name} removed from ${editingItem.className}.` : "Item deleted successfully." });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function toggleChapter(id: string) {
    setExpandedChapters(prev => ({
      ...prev,
      [id]: prev[id] === undefined ? false : !prev[id]
    }));
  }

  return (
    <div className="subjects-syllabus-view">
      <PageHeading
        title="Subjects & Syllabus"
        detail="Select a class and batch to view subjects, manage chapters, and structure curriculum topics and subtopics."
      >
        {admin && <SyllabusTemplateLink />}
        {admin && (
          <button className="button button-primary" onClick={openAddSubject}>
            <Plus size={16} /> Add subject
          </button>
        )}
      </PageHeading>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      {/* Control Bar: Class & Batch Selectors */}
      <section className="panel padded-panel subject-control-panel">
        <div className="subject-control-grid">
          <label className="subject-select-label">
            <span className="subject-select-title">
              <GraduationCap size={16} /> Select Class
            </span>
            <select
              value={effectiveClassId}
              onChange={e => {
                const newClass = e.target.value;
                setSelectedClassId(newClass);
                const firstB = (!admin && staffScope
                  ? allBatches.find(b => b.class_id === newClass && staffScope.assignedBatchIds.has(b.id))
                  : undefined) ?? allBatches.find(b => b.class_id === newClass);
                setSelectedBatchId(firstB?.id ?? "");
              }}
            >
              {classes.map(c => (
                <option key={c.id} value={c.id}>
                  {String(c.name)}
                </option>
              ))}
            </select>
          </label>

          <label className="subject-select-label">
            <span className="subject-select-title">
              <UsersRound size={16} /> Batch (optional)
            </span>
            <select
              value={effectiveBatchId}
              onChange={e => setSelectedBatchId(e.target.value)}
              disabled={classBatches.length === 0}
            >
              {classBatches.length === 0 ? (
                <option value="">Set up an academic year</option>
              ) : (
                classBatches.map(b => (
                  <option key={b.id} value={b.id}>
                    {String(b.name)}
                  </option>
                ))
              )}
            </select>
          </label>

          <div className="subject-info-badge">
            <small>Academic Year</small>
            <strong>{rowName(data, "academic_years", academicYearId) || "Current Year"}</strong>
          </div>
        </div>
      </section>

      {!admin && staffScope?.staff && <StaffSyllabusTargets data={data} assignments={staffBatchAssignments} />}

      {/* Main Grid: Subjects on Left, Chapter/Topic Syllabus Tree on Right */}
      <div className="subject-syllabus-grid">
        {/* Left Column: Subjects for Selected Class & Batch */}
        <div className="subject-column">
          <div className="panel-head">
            <div>
              <h3>Subjects</h3>
              <p>
                {rowName(data, "classes", effectiveClassId)} · {rowName(data, "batches", effectiveBatchId)}
              </p>
            </div>
            {admin && (
              <button className="button button-ghost button-small" onClick={openAddSubject} title="Create new subject">
                <Plus size={16} />
              </button>
            )}
          </div>

          <div className="subject-cards-list">
            {activeSubjects.length === 0 ? (
              <div
                style={{
                  padding: "24px 16px",
                  borderRadius: "14px",
                  border: "1px dashed #cbd5e1",
                  background: "#ffffff",
                  textAlign: "center",
                  display: "grid",
                  justifyItems: "center",
                  gap: "8px",
                }}
              >
                <BookOpen size={24} style={{ color: "#94a3b8" }} />
                <p style={{ fontSize: "0.85rem", margin: 0 }}>No subjects linked to this class yet.</p>
                {admin && (
                  <button className="button button-secondary" style={{ padding: "7px 12px", fontSize: "0.82rem" }} onClick={openAddSubject}>
                    <Plus size={14} /> Add first subject
                  </button>
                )}
              </div>
            ) : (
              activeSubjects.map(sub => {
                const isSelected = sub.id === effectiveSubjectId;
                const assignment = staffBatchAssignments.find(a => a.subject_id === sub.id)
                  ?? (admin ? batchAssignments.find(a => a.subject_id === sub.id) : undefined);
                const teacherName = assignment
                  ? rowName(data, "staff", String(assignment.staff_id))
                  : !admin && staffScope?.staff
                    ? String(staffScope.staff.name)
                    : "Unassigned";
                const isUnassigned = teacherName === "Unassigned";
                const subCurriculum = classCurricula.find(c => c.subject_id === sub.id);
                const chaps = allChapters.filter(c => c.syllabus_id === subCurriculum?.id);
                const chapIds = new Set(chaps.map(c => c.id));
                const topCount = allTopics.filter(t => chapIds.has(String(t.chapter_id))).length;

                return (
                  <div
                    key={sub.id}
                    className={`subject-card ${isSelected ? "active" : ""}`}
                    style={{
                      background: isSelected
                        ? "linear-gradient(135deg, var(--surface) 0%, var(--cobalt-tint) 100%)"
                        : "#ffffff",
                    }}
                  >
                    <div className="subject-card-top">
                      <div className="subject-icon">
                        <BookOpen size={17} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        <span
                          className="subject-teacher-badge"
                          style={
                            isUnassigned
                              ? { background: "#fffbeb", color: "#b45309", border: "1px solid #fde68a" }
                              : { background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", border: "1px solid var(--cobalt-line)" }
                          }
                        >
                          <UserRound size={12} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "12ch" }}>
                            {teacherName}
                          </span>
                        </span>
                        <ChevronRight
                          size={16}
                          style={{
                            color: isSelected ? "var(--cobalt)" : "#94a3b8",
                            transform: isSelected ? "translateX(2px)" : "none",
                            transition: "transform 150ms ease, color 150ms ease",
                            flexShrink: 0,
                          }}
                        />
                      </div>
                    </div>

                    <button type="button" className="subject-name" aria-pressed={isSelected}
                      onClick={() => setSelectedSubjectId(sub.id)}>{String(sub.name)}</button>
                    {Boolean(sub.description) && (
                      <p className="subject-desc">{String(sub.description)}</p>
                    )}

                    <div className="subject-stats-bar">
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "3px 9px",
                          borderRadius: "999px",
                          background: chaps.length > 0 ? "var(--cobalt-tint)" : "#f1f5f9",
                          color: chaps.length > 0 ? "var(--cobalt-dark)" : "#64748b",
                        }}
                      >
                        {chaps.length} {chaps.length === 1 ? "Chapter" : "Chapters"}
                      </span>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "3px 9px",
                          borderRadius: "999px",
                          background: topCount > 0 ? "#dbeafe" : "#f1f5f9",
                          color: topCount > 0 ? "#1d4ed8" : "#64748b",
                        }}
                      >
                        {topCount} {topCount === 1 ? "Topic" : "Topics"}
                      </span>
                      {admin && (
                        <button type="button" className="icon-action-btn delete subject-delete"
                          title="Delete subject" aria-label={`Delete ${sub.name} from this class`}
                          disabled={busy} onClick={() => confirmSubjectRemoval(sub, subCurriculum, chaps.length)}>
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Other Available Subjects (can be enabled with 1-click) */}
            {admin && availableOtherSubjects.length > 0 && (
              <div className="other-subjects-section">
                <h4>Available In Catalogue</h4>
                <div className="other-subjects-list">
                  {availableOtherSubjects.map(sub => (
                    <div key={sub.id} className="other-subject-item">
                      <strong>{String(sub.name)}</strong>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                        onClick={() => handleEnableExistingSubject(sub.id)}
                        disabled={busy}
                        title="Add to this class curriculum"
                      >
                        <Plus size={14} /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Chapters -> Topics -> Subtopics Workspace */}
        <div className="syllabus-column">
          {currentSubject ? (
            <div className="panel padded-panel syllabus-detail-panel">
              <div className="panel-head syllabus-detail-head">
                <div>
                  <span className="role-tag">Syllabus Structure</span>
                  <h2>{String(currentSubject.name)}</h2>
                  <p>
                    Curriculum outline for {rowName(data, "classes", effectiveClassId)} ({rowName(data, "batches", effectiveBatchId)})
                  </p>
                </div>
                <div className="syllabus-head-actions">
                  {admin && (
                    <div className="row-field">
                      <button type="button" className="button button-secondary" onClick={openImportChapters}>
                        <Upload size={16} /> Import CSV / Excel
                      </button>
                      <button type="button" className="button button-primary" onClick={openAddChapter}>
                        <Plus size={16} /> Add chapter
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Chapters List */}
              <div className="chapter-hierarchy">
                {currentChapters.length === 0 ? (
                  <div className="empty-chapter-state">
                    <FolderPlus size={36} className="empty-state-icon" />
                    <h3>No chapters defined yet</h3>
                    <p>Start organizing the syllabus for {String(currentSubject.name)} by creating Chapter 1 or importing a spreadsheet.</p>
                    {admin && (
                      <div className="row-field" style={{ justifyContent: "center" }}>
                        <button type="button" className="button button-secondary" onClick={openImportChapters}>
                          <Upload size={16} /> Import CSV / Excel
                        </button>
                        <button type="button" className="button button-primary" onClick={openAddChapter}>
                          <Plus size={16} /> Create Chapter 1
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  currentChapters.map(chapter => {
                    const isOpen = expandedChapters[chapter.id] !== false; // open by default
                    const chapterTopics = allTopics.filter(t => t.chapter_id === chapter.id);
                    const chProgress = deriveChapterStatus(
                      chapterTopics,
                      topicSubtopicsLookup,
                      batchSubjectProgress.completedSubtopicIds,
                      batchSubjectProgress.inProgressSubtopicIds,
                      batchSubjectProgress.completedTopicIds,
                      batchSubjectProgress.inProgressTopicIds
                    );

                    return (
                      <div key={chapter.id} className={`chapter-card ${isOpen ? "open" : ""}`}>
                        {/* Chapter Header Bar */}
                        <div className="chapter-header" onClick={() => toggleChapter(chapter.id)}>
                          <div className="chapter-title-group">
                            <button className="chapter-toggle-btn" aria-label="Toggle chapter view">
                              {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                            </button>
                            <span className="chapter-pill">Chapter {String(chapter.position ?? 1)}</span>
                            <strong className="chapter-name">{String(chapter.name)}</strong>
                          </div>

                          <div className="chapter-actions-group" onClick={e => e.stopPropagation()}>
                            {chProgress.status === "completed" ? (
                              <span style={{ fontSize: ".74rem", fontWeight: 700, padding: "2px 9px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                                Completed
                              </span>
                            ) : chProgress.status === "in_progress" ? (
                              <span style={{ fontSize: ".74rem", fontWeight: 700, padding: "2px 9px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                                In Progress ({chProgress.completedTopics}/{chProgress.totalTopics})
                              </span>
                            ) : null}
                            <span className="chapter-count-badge">
                              {chapterTopics.length} {chapterTopics.length === 1 ? "topic" : "topics"}
                            </span>
                            {admin && (
                              <>
                                <button
                                  className="button button-secondary button-small"
                                  onClick={() => openAddTopic(chapter.id)}
                                >
                                  <Plus size={14} /> Add topic
                                </button>
                                <button
                                  className="icon-action-btn"
                                  onClick={() => openEditChapter(chapter)}
                                  title="Edit chapter"
                                >
                                  <Edit2 size={15} />
                                </button>
                                <button
                                  className="icon-action-btn delete"
                                  onClick={() => confirmDelete(chapter, "chapters")}
                                  title="Delete chapter"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Chapter Content: Topics and Subtopics */}
                        {isOpen && (
                          <div className="chapter-body">
                            {chapterTopics.length === 0 ? (
                              <div className="empty-topic-banner">
                                <p>No topics added to Chapter {String(chapter.position ?? 1)} yet.</p>
                                {admin && (
                                  <button
                                    className="button button-secondary button-small"
                                    onClick={() => openAddTopic(chapter.id)}
                                  >
                                    <Plus size={14} /> Add first topic
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="topic-list">
                                {chapterTopics.map(topic => {
                                  const topicSubtopics = allSubtopics.filter(s => s.topic_id === topic.id);
                                  const tpStatus = deriveTopicStatus(
                                    String(topic.id),
                                    topicSubtopics,
                                    batchSubjectProgress.completedSubtopicIds,
                                    batchSubjectProgress.inProgressSubtopicIds,
                                    batchSubjectProgress.completedTopicIds,
                                    batchSubjectProgress.inProgressTopicIds
                                  );

                                  return (
                                    <div key={topic.id} className="topic-item-card">
                                      {/* Topic Main Row */}
                                      <div className="topic-header-row">
                                        <div className="topic-info">
                                          <div className="topic-name-wrap">
                                            <span className="topic-bullet-dot" />
                                            <strong className="topic-name">{String(topic.name)}</strong>
                                            {tpStatus === "completed" && (
                                              <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "1px 8px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                                                Completed
                                              </span>
                                            )}
                                            {tpStatus === "in_progress" && (
                                              <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "1px 8px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                                                In Progress
                                              </span>
                                            )}
                                          </div>
                                          {Boolean(topic.description) && (
                                            <p className="topic-description">{String(topic.description)}</p>
                                          )}
                                          <div className="topic-meta-row">
                                            <span>
                                              <Clock size={12} /> {String(topic.estimated_minutes ?? 45)} mins
                                            </span>
                                            <span>•</span>
                                            <span>Weight: {String(topic.weight ?? 1)}</span>
                                            {topicSubtopics.length > 0 && (
                                              <>
                                                <span>•</span>
                                                <span>
                                                  {topicSubtopics.length} {topicSubtopics.length === 1 ? "subtopic" : "subtopics"}
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        {admin && (
                                          <div className="topic-actions">
                                            <button
                                              className="button button-ghost button-small"
                                              onClick={() => openAddSubtopic(topic.id)}
                                              title="Add subtopic"
                                            >
                                              <Plus size={13} /> Subtopic
                                            </button>
                                            <button
                                              className="icon-action-btn"
                                              onClick={() => openEditTopic(topic)}
                                              title="Edit topic"
                                            >
                                              <Edit2 size={14} />
                                            </button>
                                            <button
                                              className="icon-action-btn delete"
                                              onClick={() => confirmDelete(topic, "topics")}
                                              title="Delete topic"
                                            >
                                              <Trash2 size={14} />
                                            </button>
                                          </div>
                                        )}
                                      </div>

                                      {/* Nested Subtopics */}
                                      {topicSubtopics.length > 0 && (
                                        <div className="subtopic-nested-list">
                                          {topicSubtopics.map(sub => {
                                            const subDone = batchSubjectProgress.completedSubtopicIds.has(String(sub.id));
                                            const subProg = batchSubjectProgress.inProgressSubtopicIds.has(String(sub.id));
                                            return (
                                            <div key={sub.id} className="subtopic-row">
                                              <div className="subtopic-info">
                                                <span className="subtopic-arrow">↳</span>
                                                <span className="subtopic-name">{String(sub.name)}</span>
                                                <small className="subtopic-time">
                                                  ({String(sub.estimated_minutes ?? 15)}m)
                                                </small>
                                                {subDone && (
                                                  <span style={{ fontSize: ".68rem", fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                                                    Completed
                                                  </span>
                                                )}
                                                {!subDone && subProg && (
                                                  <span style={{ fontSize: ".68rem", fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                                                    In Progress
                                                  </span>
                                                )}
                                                {Boolean(sub.description) && (
                                                  <small className="subtopic-desc">
                                                    · {String(sub.description)}
                                                  </small>
                                                )}
                                              </div>
                                              {admin && (
                                                <div className="subtopic-actions">
                                                  <button
                                                    className="icon-action-btn-tiny"
                                                    onClick={() => openEditSubtopic(sub)}
                                                    title="Edit subtopic"
                                                  >
                                                    <Edit2 size={12} />
                                                  </button>
                                                  <button
                                                    className="icon-action-btn-tiny delete"
                                                    onClick={() => confirmDelete(sub, "subtopics")}
                                                    title="Delete subtopic"
                                                  >
                                                    <Trash2 size={12} />
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="panel padded-panel empty-selection-panel">
              <Empty
                title="Select a subject"
                text="Choose a subject from the left panel to review or manage its chapters, topics, and subtopics."
              />
            </div>
          )}
        </div>
      </div>

      {/* ===================== MODALS ===================== */}

      {/* Import Syllabus Modal (Chapters, Topics & Subtopics) */}
      {modalType === "import-chapters" && (
        <Modal
          title={`Import chapters, topics & subtopics · ${String(currentSubject?.name ?? "Subject")}`}
          close={() => setModalType(null)}
          style={{ maxWidth: 820, width: "min(820px, calc(100% - 20px))" }}
        >
          <div className="record-form">
            <Notice>
              Keep the four headings and replace the examples. Use one row per subtopic, repeating the chapter number, chapter name and topic.
              Leave Subtopics blank if the topic has none.
              Upload a CSV or Excel (.xlsx) file with as many rows as needed.
            </Notice>
            <div className="row-field">
              <SyllabusTemplateLink />
              <label className="button button-secondary upload-label">
                <Upload size={15} /> {importFileName ? "Choose another file" : "Select CSV / Excel file"}
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  aria-label="Import syllabus spreadsheet"
                  disabled={busy}
                  onChange={e => {
                    void handleChapterSpreadsheet(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {importFileName && <small style={{ color: "var(--muted)" }}>Selected file: {importFileName}</small>}
            {importError && <Notice type="error">{importError}</Notice>}
            {importRows.length > 0 && (() => {
              const uniqueChapters = new Set(importRows.map(r => r.chapterName.toLowerCase())).size;
              const uniqueTopics = new Set(importRows.filter(r => r.topicName).map(r => `${r.chapterName.toLowerCase()}:${r.topicName!.toLowerCase()}`)).size;
              const uniqueSubtopics = new Set(importRows.filter(r => r.topicName && r.subtopicName).map(r => `${r.chapterName.toLowerCase()}:${r.topicName!.toLowerCase()}:${r.subtopicName!.toLowerCase()}`)).size;
              return (
                <>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <span className="tag">{uniqueChapters} {uniqueChapters === 1 ? "chapter" : "chapters"}</span>
                    <span className="tag">{uniqueTopics} {uniqueTopics === 1 ? "topic" : "topics"}</span>
                    <span className="tag">{uniqueSubtopics} {uniqueSubtopics === 1 ? "subtopic" : "subtopics"}</span>
                  </div>
                  <div className="table-scroll" style={{ maxHeight: 280 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Chapter No</th>
                          <th>Chapter Name</th>
                          <th>Topics</th>
                          <th>Subtopics</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importRows.slice(0, 200).map((row, idx) => (
                          <tr key={idx}>
                            <td>{row.chapterPosition}</td>
                            <td><strong>{row.chapterName}</strong></td>
                            <td>{row.topicName ?? "—"}</td>
                            <td>{row.subtopicName ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {importRows.length > 200 && (
                    <small style={{ color: "var(--muted)" }}>
                      Showing first 200 of {importRows.length} rows in preview (all {importRows.length} rows will be imported).
                    </small>
                  )}
                </>
              );
            })()}
            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setModalType(null)} disabled={busy}>
                Cancel
              </button>
              <button
                className="button button-primary"
                type="button"
                disabled={busy || importRows.length === 0}
                onClick={() => void handleImportChapters()}
              >
                {busy ? "Importing…" : `Import ${importRows.length || ""} ${importRows.length === 1 ? "row" : "rows"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Chapter Modal */}
      {modalType === "chapter" && (
        <Modal
          title={editingItem ? "Edit Chapter" : "Add Chapter"}
          close={() => setModalType(null)}
        >
          <form onSubmit={handleSaveChapter} className="record-form">
            <div className="form-grid">
              <label>
                <span>Chapter Name *</span>
                <input
                  type="text"
                  placeholder="e.g. Chapter 1: Introduction to Algebra"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              <label>
                <span>Chapter Position / Order *</span>
                <input
                  type="number"
                  min={1}
                  value={formPosition}
                  onChange={e => setFormPosition(Number(e.target.value))}
                  required
                />
              </label>
            </div>

            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setModalType(null)}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save Chapter"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Topic Modal */}
      {modalType === "topic" && (
        <Modal
          title={editingItem ? "Edit Topic" : "Add Topic"}
          close={() => setModalType(null)}
        >
          <form onSubmit={handleSaveTopic} className="record-form">
            <div className="form-grid">
              <label>
                <span>Topic Name *</span>
                <input
                  type="text"
                  placeholder="e.g. Solving Linear Equations"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              <label>
                <span>Description (Optional)</span>
                <textarea
                  placeholder="Teaching objectives or syllabus details"
                  value={formDesc}
                  onChange={e => setFormDesc(e.target.value)}
                />
              </label>

              <label>
                <span>Estimated Minutes *</span>
                <input
                  type="number"
                  min={1}
                  value={formMinutes}
                  onChange={e => setFormMinutes(Number(e.target.value))}
                  required
                />
              </label>

              <label>
                <span>Topic Weight *</span>
                <input
                  type="number"
                  min={1}
                  value={formWeight}
                  onChange={e => setFormWeight(Number(e.target.value))}
                  required
                />
              </label>
            </div>

            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setModalType(null)}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save Topic"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Subtopic Modal */}
      {modalType === "subtopic" && (
        <Modal
          title={editingItem ? "Edit Subtopic" : "Add Subtopic"}
          close={() => setModalType(null)}
        >
          <form onSubmit={handleSaveSubtopic} className="record-form">
            <div className="form-grid">
              <label>
                <span>Subtopic Name *</span>
                <input
                  type="text"
                  placeholder="e.g. Variables and Constants on Both Sides"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              <label>
                <span>Description (Optional)</span>
                <textarea
                  placeholder="Specific skill or practice focus"
                  value={formDesc}
                  onChange={e => setFormDesc(e.target.value)}
                />
              </label>

              <label>
                <span>Estimated Minutes *</span>
                <input
                  type="number"
                  min={1}
                  value={formMinutes}
                  onChange={e => setFormMinutes(Number(e.target.value))}
                  required
                />
              </label>
            </div>

            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setModalType(null)}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save Subtopic"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Create Subject Modal */}
      {modalType === "subject" && (
        <Modal
          title="Add New Subject"
          close={() => setModalType(null)}
        >
          <form onSubmit={handleCreateSubject} className="record-form">
            <div className="form-grid">
              <label>
                <span>Subject Name *</span>
                <input
                  type="text"
                  placeholder="e.g. Physics, Economics, Geography"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              <label>
                <span>Description (Optional)</span>
                <textarea
                  placeholder="Course goals or description"
                  value={formDesc}
                  onChange={e => setFormDesc(e.target.value)}
                />
              </label>
            </div>

            <div className="form-actions">
              <button className="button button-secondary" type="button" onClick={() => setModalType(null)}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? "Creating…" : "Create & Add to Class"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {modalType === "delete" && editingItem && (
        <Modal
          title={parentContext.subjectId === "curricula" ? "Delete subject from class" : "Confirm Deletion"}
          close={() => { if (!busy) setModalType(null); }}
        >
          <div className="delete-confirm-box">
            {parentContext.subjectId === "curricula" ? <>
              <p>Remove <strong>{String(editingItem.name)}</strong> from <strong>{String(editingItem.className)}</strong> for {String(editingItem.yearName)}?</p>
              <p>This applies to all batches in this class. The subject stays in the catalogue and other classes.</p>
              {Boolean(editingItem.reason) && <Notice type="error">{String(editingItem.reason)}</Notice>}
            </> : <p>
              Are you sure you want to delete <strong>{String(editingItem.name)}</strong>?
            </p>}
            {notice.error && <Notice type="error">{notice.error}</Notice>}
            {parentContext.subjectId === "chapters" && (
              <small style={{ color: "#b91c1c", display: "block", marginTop: 8 }}>
                Warning: All topics and subtopics inside this chapter will also be removed.
              </small>
            )}
            {parentContext.subjectId === "topics" && (
              <small style={{ color: "#b91c1c", display: "block", marginTop: 8 }}>
                Warning: All subtopics inside this topic will also be removed.
              </small>
            )}
            <div className="form-actions" style={{ marginTop: 20 }}>
              <button className="button button-secondary" type="button" disabled={busy} onClick={() => setModalType(null)}>
                Cancel
              </button>
              <button
                className="button button-primary"
                style={{ background: "#dc2626", borderColor: "#dc2626" }}
                onClick={handleDeleteItem}
                disabled={busy || Boolean(editingItem.reason)}
              >
                {busy ? "Deleting…" : parentContext.subjectId === "curricula" ? "Delete from class" : "Delete permanently"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
