"use client";

import { useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { label, list, type Data, type Item } from "@/lib/catalog";
import { classRoster } from "@/lib/class-rosters";
import { dateKey } from "@/lib/metrics";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { eligibleRoster, WorkRoster } from "./roster";
import { Modal, type RunCommand } from "./records";
import { Empty, Notice, PageHeading, Status } from "./ui";

const TEST_TYPES = [
  "weekly_test",
  "unit_test",
  "quiz",
  "monthly_test",
  "revision_test",
  "model_examination",
  "term_examination",
  "assignment_assessment",
] as const;

type MarksTab = "tests" | "assignments";

type ResolvedMeta = {
  staffId: string;
  batchId: string;
  classId: string;
  subjectId: string;
  subjectName: string;
  batchName: string;
  className: string;
};

function parseInstructionsMeta(raw: unknown): { batch_id?: string; class_id?: string; subject_id?: string } {
  if (typeof raw !== "string" || !raw.startsWith("{")) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      batch_id: typeof parsed.batch_id === "string" ? parsed.batch_id : undefined,
      class_id: typeof parsed.class_id === "string" ? parsed.class_id : undefined,
      subject_id: typeof parsed.subject_id === "string" ? parsed.subject_id : undefined,
    };
  } catch {
    return {};
  }
}

export function UploadMarksPage({
  data,
  demo = false,
  staffId = null,
  userName = "",
  run,
}: {
  data: Data;
  demo?: boolean;
  staffId?: string | null;
  userName?: string;
  run: RunCommand;
}) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), timezone);

  const staffScope = useMemo(
    () => resolveStaffSubjectScope(data, staffId, userName),
    [data, staffId, userName]
  );

  const subjectChoices = useMemo(() => {
    const catalogSubjects = list(data, "subjects");
    const handledNames = new Set(staffScope.handledSubjectNames.map(n => n.toLowerCase()));
    const direct = staffScope.handledSubjects.filter(s => !s.id.startsWith("name:"));
    if (direct.length > 0) return direct;
    return catalogSubjects
      .filter(s => handledNames.has(String(s.name ?? "").trim().toLowerCase()))
      .map(s => ({ id: s.id, name: String(s.name ?? "Subject") }));
  }, [data, staffScope.handledSubjectNames, staffScope.handledSubjects]);

  const handledSubjectIdSet = useMemo(() => new Set(subjectChoices.map(s => s.id)), [subjectChoices]);
  const handledSubjectNameSet = useMemo(
    () => new Set(staffScope.handledSubjectNames.map(n => n.toLowerCase())),
    [staffScope.handledSubjectNames]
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

  const assignmentsById = useMemo(
    () => new Map(list(data, "staff_assignments").map(a => [a.id, a])),
    [data]
  );
  const batchesById = useMemo(() => new Map(allBatches.map(b => [b.id, b])), [allBatches]);
  const classesById = useMemo(() => new Map(allClasses.map(c => [c.id, c])), [allClasses]);
  const subjectsById = useMemo(
    () => new Map(list(data, "subjects").map(s => [s.id, s])),
    [data]
  );

  const resolveWorkMeta = useMemo(() => {
    return (item: Item): ResolvedMeta => {
      const asgn = item.staff_assignment_id ? assignmentsById.get(String(item.staff_assignment_id)) : undefined;
      const meta = parseInstructionsMeta(item.instructions);
      const batchId = String(asgn?.batch_id ?? item.batch_id ?? meta.batch_id ?? "");
      const batch = batchId ? batchesById.get(batchId) : undefined;
      const classId = String(batch?.class_id ?? item.class_id ?? meta.class_id ?? "");
      const cls = classId ? classesById.get(classId) : undefined;
      const subjectId = String(asgn?.subject_id ?? item.subject_id ?? meta.subject_id ?? "");
      const subject = subjectId ? subjectsById.get(subjectId) : undefined;
      return {
        staffId: String(asgn?.staff_id ?? item.staff_id ?? ""),
        batchId,
        classId,
        subjectId,
        subjectName: String(subject?.name ?? "General"),
        batchName: String(batch?.name ?? "Unassigned batch"),
        className: String(cls?.name ?? ""),
      };
    };
  }, [assignmentsById, batchesById, classesById, subjectsById]);

  const isOwnedSubject = useMemo(() => {
    return (meta: ResolvedMeta): boolean => {
      if (subjectChoices.length === 0 && handledSubjectNameSet.size === 0) return false;
      if (meta.subjectId && handledSubjectIdSet.has(meta.subjectId)) return true;
      if (meta.subjectName && handledSubjectNameSet.has(meta.subjectName.toLowerCase())) return true;
      return Boolean(
        staffScope.staff?.id &&
          meta.staffId === staffScope.staff.id &&
          !meta.subjectId &&
          handledSubjectIdSet.size === 0
      );
    };
  }, [handledSubjectIdSet, handledSubjectNameSet, staffScope.staff?.id, subjectChoices.length]);

  const [tab, setTab] = useState<MarksTab>("tests");
  const [filterClassId, setFilterClassId] = useState("");
  const [filterBatchId, setFilterBatchId] = useState("");
  const [filterSubjectId, setFilterSubjectId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});

  const [activeRoster, setActiveRoster] = useState<{ kind: "marks" | "assignments"; parent: Item } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const defaultClassId = allClasses[0]?.id ?? "";

  const [formClassId, setFormClassId] = useState<string>(defaultClassId);
  const [formBatchId, setFormBatchId] = useState<string>("");
  const [formSubjectId, setFormSubjectId] = useState<string>(() => subjectChoices[0]?.id ?? "");
  const [formTitle, setFormTitle] = useState("");
  const [formType, setFormType] = useState<string>("unit_test");
  const [formDate, setFormDate] = useState(today);
  const [formMaxMarks, setFormMaxMarks] = useState("50");
  const [formPassMarks, setFormPassMarks] = useState("18");
  const [formInstructions, setFormInstructions] = useState("");

  const scopedAssessments = useMemo(() => {
    return list(data, "assessments")
      .map(item => ({ item, meta: resolveWorkMeta(item) }))
      .filter(({ meta }) => isOwnedSubject(meta))
      .sort((a, b) => String(b.item.assessment_on ?? "").localeCompare(String(a.item.assessment_on ?? "")));
  }, [data, isOwnedSubject, resolveWorkMeta]);

  const scopedAssignments = useMemo(() => {
    return list(data, "assignments")
      .map(item => ({ item, meta: resolveWorkMeta(item) }))
      .filter(({ meta }) => isOwnedSubject(meta))
      .sort((a, b) => String(b.item.assigned_on ?? "").localeCompare(String(a.item.assigned_on ?? "")));
  }, [data, isOwnedSubject, resolveWorkMeta]);

  const scoresByAssessment = useMemo(() => {
    const map = new Map<string, { total: number; evaluated: number; avgPct: number | null }>();
    const allScores = list(data, "assessment_scores");
    const assessmentMap = new Map(list(data, "assessments").map(a => [a.id, Number(a.max_marks ?? 0)]));
    const sums = new Map<string, number>();
    for (const s of allScores) {
      const aid = String(s.assessment_id ?? "");
      if (!aid) continue;
      const entry = map.get(aid) ?? { total: 0, evaluated: 0, avgPct: null };
      entry.total += 1;
      if (s.status === "evaluated" && s.marks !== null && s.marks !== undefined) {
        entry.evaluated += 1;
        sums.set(aid, (sums.get(aid) ?? 0) + Number(s.marks));
      }
      map.set(aid, entry);
    }
    for (const [aid, entry] of map.entries()) {
      const max = assessmentMap.get(aid) ?? 0;
      const sum = sums.get(aid) ?? 0;
      if (entry.evaluated > 0 && max > 0) {
        entry.avgPct = Math.round((sum / (entry.evaluated * max)) * 100);
      }
    }
    return map;
  }, [data]);

  const submissionsByAssignment = useMemo(() => {
    const map = new Map<string, { total: number; graded: number; avgPct: number | null }>();
    const allSubs = list(data, "assignment_submissions");
    const assignmentMap = new Map(list(data, "assignments").map(a => [a.id, Number(a.max_marks ?? 0)]));
    const sums = new Map<string, number>();
    for (const s of allSubs) {
      const aid = String(s.assignment_id ?? "");
      if (!aid) continue;
      const entry = map.get(aid) ?? { total: 0, graded: 0, avgPct: null };
      entry.total += 1;
      if (s.status === "evaluated" && s.marks !== null && s.marks !== undefined) {
        entry.graded += 1;
        sums.set(aid, (sums.get(aid) ?? 0) + Number(s.marks));
      }
      map.set(aid, entry);
    }
    for (const [aid, entry] of map.entries()) {
      const max = assignmentMap.get(aid) ?? 0;
      const sum = sums.get(aid) ?? 0;
      if (entry.graded > 0 && max > 0) {
        entry.avgPct = Math.round((sum / (entry.graded * max)) * 100);
      }
    }
    return map;
  }, [data]);

  const filterRows = <T extends { item: Item; meta: ResolvedMeta }>(rows: T[]) => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ item, meta }) => {
      if (filterClassId && meta.classId !== filterClassId) return false;
      if (filterBatchId && meta.batchId !== filterBatchId) return false;
      if (filterSubjectId && meta.subjectId !== filterSubjectId) return false;
      if (q) {
        const hay = `${item.title ?? ""} ${meta.subjectName} ${meta.batchName} ${meta.className}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const visibleTests = useMemo(
    () => filterRows(scopedAssessments),
    [scopedAssessments, filterClassId, filterBatchId, filterSubjectId, search]
  );
  const visibleAssignments = useMemo(
    () => filterRows(scopedAssignments),
    [scopedAssignments, filterClassId, filterBatchId, filterSubjectId, search]
  );

  const availableFilterBatches = useMemo(
    () => (filterClassId ? allBatches.filter(b => b.class_id === filterClassId) : allBatches),
    [allBatches, filterClassId]
  );

  const formNamedBatches = useMemo(
    () => (formClassId ? allBatches.filter(b => b.class_id === formClassId && !b.is_class_roster) : []),
    [allBatches, formClassId]
  );

  const totalEvaluatedScores = useMemo(() => {
    let total = 0;
    for (const { item } of scopedAssessments) {
      total += scoresByAssessment.get(item.id)?.evaluated ?? 0;
    }
    for (const { item } of scopedAssignments) {
      total += submissionsByAssignment.get(item.id)?.graded ?? 0;
    }
    return total;
  }, [scopedAssessments, scopedAssignments, scoresByAssessment, submissionsByAssignment]);

  const openCreateModal = () => {
    const clsId = filterClassId || allClasses[0]?.id || "";
    const batId = filterBatchId && allBatches.some(b => b.id === filterBatchId && b.class_id === clsId && !b.is_class_roster)
      ? filterBatchId
      : "";
    const subId = filterSubjectId || subjectChoices[0]?.id || "";
    setFormClassId(clsId);
    setFormBatchId(batId);
    setFormSubjectId(subId);
    setFormTitle("");
    setFormType("unit_test");
    setFormDate(today);
    setFormMaxMarks("50");
    setFormPassMarks("18");
    setFormInstructions("");
    setNotice({});
    setCreateOpen(true);
  };

  async function handleCreateTest(e: React.FormEvent) {
    e.preventDefault();
    if (!formSubjectId) {
      setNotice({ error: "Select one of your assigned subjects to create a test." });
      return;
    }
    const effectiveBatchId = formBatchId
      || classRoster(data, formClassId)?.id
      || allBatches.find(b => !formClassId || b.class_id === formClassId)?.id
      || "";
    if (!effectiveBatchId) {
      setNotice({ error: "Choose a class with an academic year." });
      return;
    }
    const maxMarksNum = Number(formMaxMarks);
    const passMarksNum = Number(formPassMarks);
    if (!Number.isFinite(maxMarksNum) || maxMarksNum <= 0) {
      setNotice({ error: "Maximum marks must be greater than 0." });
      return;
    }
    if (!Number.isFinite(passMarksNum) || passMarksNum < 0 || passMarksNum > maxMarksNum) {
      setNotice({ error: "Passing marks must be between 0 and maximum marks." });
      return;
    }

    const matchingAssignment =
      list(data, "staff_assignments").find(
        a =>
          a.active !== false &&
          a.batch_id === effectiveBatchId &&
          a.subject_id === formSubjectId &&
          (!staffScope.staff?.id || a.staff_id === staffScope.staff.id)
      ) ??
      list(data, "staff_assignments").find(
        a => a.active !== false && a.batch_id === effectiveBatchId && a.subject_id === formSubjectId
      );

    const id = crypto.randomUUID();
    const values: Record<string, unknown> = {
      title: formTitle.trim(),
      staff_assignment_id: matchingAssignment?.id ?? "",
      batch_id: effectiveBatchId,
      subject_id: formSubjectId,
      staff_id: staffScope.staff?.id ?? "",
      assessment_type: formType,
      assessment_on: formDate,
      max_marks: maxMarksNum,
      pass_marks: passMarksNum,
      instructions: formInstructions.trim(),
    };

    setBusy(true);
    setNotice({});
    try {
      await run({
        operation: "save",
        module: "assessments",
        id,
        create: true,
        values,
      });
      setCreateOpen(false);
      setTab("tests");
      setNotice({ success: "Test created. Enter student marks below." });
      const optimisticParent: Item = {
        id,
        ...values,
        staff_assignment_id: matchingAssignment?.id ?? id,
      };
      setActiveRoster({ kind: "marks", parent: optimisticParent });
    } catch (err) {
      setNotice({ error: err instanceof Error ? err.message : "Could not create test." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-stack">
      <PageHeading
        title="Upload Marks"
        detail="Upload test marks and class session assignment marks for your assigned subjects. All uploaded scores reflect directly in student performance and admin reports."
      >
        <button
          type="button"
          className="button button-primary"
          onClick={openCreateModal}
          disabled={subjectChoices.length === 0}
        >
          <Plus size={16} />
          <span>New Test</span>
        </button>
      </PageHeading>

      {subjectChoices.length === 0 ? (
        <Notice type="error">
          No subjects are assigned to your staff profile yet. Ask your administrator to assign your subjects in Teaching Assignments or Staff Profiles before uploading marks.
        </Notice>
      ) : (
        <div
          className="panel"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "13px 16px",
            background: "linear-gradient(135deg, var(--cobalt-soft) 0%, #eff5ff 100%)",
            borderColor: "var(--cobalt-line)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span
              className="small-icon"
              style={{
                background: "var(--cobalt)",
                color: "#fff",
                boxShadow: "0 4px 10px rgba(29, 78, 216, 0.25)",
              }}
            >
              <BookOpen size={16} />
            </span>
            <span style={{ fontSize: "0.86rem", fontWeight: 650, color: "var(--navy)" }}>
              Your subject scope:
            </span>
            {subjectChoices.map(sub => (
              <span
                key={sub.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 12px",
                  borderRadius: "999px",
                  background: "#ffffff",
                  border: "1px solid var(--cobalt-line)",
                  color: "var(--cobalt-dark)",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  boxShadow: "0 2px 6px rgba(29, 78, 216, 0.08)",
                }}
              >
                {sub.name}
              </span>
            ))}
          </div>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "0.78rem",
              fontWeight: 600,
              color: "var(--muted)",
              background: "rgba(255,255,255,0.75)",
              padding: "4px 10px",
              borderRadius: "999px",
              border: "1px solid var(--line)",
            }}
          >
            <ShieldCheck size={14} style={{ color: "#059669" }} />
            Subject isolation enforced
          </span>
        </div>
      )}

      {notice.error && (
        <Notice type="error" onDismiss={() => setNotice({})}>
          {notice.error}
        </Notice>
      )}
      {notice.success && (
        <Notice type="success" onDismiss={() => setNotice({})}>
          {notice.success}
        </Notice>
      )}

      {/* Colorful KPI Summary Cards */}
      <div
        className="stats-grid-3"
        style={{ marginBottom: 0 }}
      >
        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)",
            borderColor: "var(--cobalt-line)",
            borderLeft: "4px solid var(--cobalt)",
            boxShadow: "0 6px 18px rgba(29, 78, 216, 0.08)",
          }}
        >
          <span
            className="feature-icon"
            style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}
          >
            <Award size={19} />
          </span>
          <span className="stat-label" style={{ color: "var(--navy)" }}>
            Tests in Your Subjects
          </span>
          <strong style={{ color: "var(--cobalt-dark)" }}>{scopedAssessments.length}</strong>
          <span className="stat-note">Unit tests, quizzes &amp; term exams</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)",
            borderColor: "#cbe0ff",
            borderLeft: "4px solid #2563eb",
            boxShadow: "0 6px 18px rgba(37, 99, 235, 0.08)",
            animationDelay: "60ms",
          }}
        >
          <span
            className="feature-icon"
            style={{ background: "#dbeafe", color: "#1d4ed8" }}
          >
            <ClipboardCheck size={19} />
          </span>
          <span className="stat-label" style={{ color: "#1e3a8a" }}>
            Session Assignments
          </span>
          <strong style={{ color: "#1d4ed8" }}>{scopedAssignments.length}</strong>
          <span className="stat-note">Homework &amp; class session tasks</span>
        </div>

        <div
          className="stat-card animated-card"
          style={{
            background: "linear-gradient(145deg, #ffffff 0%, #ecfdf5 100%)",
            borderColor: "#bdeed3",
            borderLeft: "4px solid #10b981",
            boxShadow: "0 6px 18px rgba(16, 185, 129, 0.08)",
            animationDelay: "120ms",
          }}
        >
          <span
            className="feature-icon"
            style={{ background: "#d1fae5", color: "#047857" }}
          >
            <CheckCircle2 size={19} />
          </span>
          <span className="stat-label" style={{ color: "#065f46" }}>
            Marks Uploaded
          </span>
          <strong style={{ color: "#059669" }}>{totalEvaluatedScores}</strong>
          <span className="stat-note">Student scores visible to Admin</span>
        </div>
      </div>

      {/* Tabs, Filters & Table */}
      <div className="panel padded-panel" style={{ display: "grid", gap: "14px", marginBottom: 0 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            role="tablist"
            aria-label="Marks upload category"
            style={{
              display: "inline-flex",
              flexWrap: "wrap",
              gap: "4px",
              background: "var(--surface)",
              padding: "4px",
              borderRadius: "10px",
              border: "1px solid var(--cobalt-line)",
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "tests"}
              onClick={() => setTab("tests")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                padding: "8px 14px",
                borderRadius: "7px",
                border: "none",
                fontSize: "0.85rem",
                fontWeight: 700,
                background: tab === "tests" ? "#ffffff" : "transparent",
                color: tab === "tests" ? "var(--cobalt-dark)" : "#475569",
                boxShadow: tab === "tests" ? "0 2px 6px rgba(29, 78, 216, 0.12)" : "none",
                transition: "all 150ms ease",
              }}
            >
              <Award size={15} />
              <span>Test / Exam Marks ({scopedAssessments.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "assignments"}
              onClick={() => setTab("assignments")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                padding: "8px 14px",
                borderRadius: "7px",
                border: "none",
                fontSize: "0.85rem",
                fontWeight: 700,
                background: tab === "assignments" ? "#ffffff" : "transparent",
                color: tab === "assignments" ? "#1d4ed8" : "#475569",
                boxShadow: tab === "assignments" ? "0 2px 6px rgba(37, 99, 235, 0.12)" : "none",
                transition: "all 150ms ease",
              }}
            >
              <ClipboardCheck size={15} />
              <span>Class Session Assignment Marks ({scopedAssignments.length})</span>
            </button>
          </div>

          <div
            className="mobile-filter-grid"
            style={{
              flex: "1 1 380px",
              maxWidth: "680px",
            }}
          >
            <label className="search-field">
              <Search size={15} />
              <input
                type="search"
                placeholder="Search test or assignment..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>

            <select
              value={filterClassId}
              onChange={e => {
                setFilterClassId(e.target.value);
                setFilterBatchId("");
              }}
              aria-label="Filter by class"
            >
              <option value="">All classes</option>
              {allClasses.map(c => (
                <option key={c.id} value={c.id}>
                  {String(c.name)}
                </option>
              ))}
            </select>

            <select
              value={filterBatchId}
              onChange={e => setFilterBatchId(e.target.value)}
              aria-label="Filter by batch"
            >
              <option value="">All batches</option>
              {availableFilterBatches.map(b => (
                <option key={b.id} value={b.id}>
                  {String(b.name)}
                </option>
              ))}
            </select>

            {subjectChoices.length > 1 && (
              <select
                value={filterSubjectId}
                onChange={e => setFilterSubjectId(e.target.value)}
                aria-label="Filter by subject"
              >
                <option value="">All my subjects</option>
                {subjectChoices.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Table for Tests */}
        {tab === "tests" && (
          visibleTests.length === 0 ? (
            <Empty
              title="No tests found"
              text={
                subjectChoices.length === 0
                  ? "No subjects are assigned to you yet."
                  : "Create a test using the New Test button to start uploading student marks for your subject."
              }
            />
          ) : (
            <>
              <div className="desktop-table-only table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Test / Exam</th>
                      <th>Subject</th>
                      <th>Class &amp; Batch</th>
                      <th>Date</th>
                      <th>Max / Pass</th>
                      <th>Marks Progress</th>
                      <th style={{ textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTests.map(({ item, meta }) => {
                      const stats = scoresByAssessment.get(item.id);
                      const eligibleCount = item.staff_assignment_id
                        ? eligibleRoster(data, item).length
                        : 0;
                      const evaluated = stats?.evaluated ?? 0;
                      return (
                        <tr key={item.id}>
                          <td>
                            <div style={{ fontWeight: 700, color: "var(--ink)" }}>
                              {String(item.title ?? "Untitled test")}
                            </div>
                            <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                              {label(String(item.assessment_type ?? "unit_test"))}
                            </div>
                          </td>
                          <td>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                padding: "3px 10px",
                                borderRadius: "999px",
                                background: "var(--cobalt-tint)",
                                border: "1px solid var(--cobalt-line)",
                                color: "var(--cobalt-dark)",
                                fontSize: "0.76rem",
                                fontWeight: 700,
                              }}
                            >
                              {meta.subjectName}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{meta.batchName}</div>
                            {meta.className && (
                              <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>{meta.className}</div>
                            )}
                          </td>
                          <td>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                              <CalendarDays size={13} style={{ color: "var(--muted)" }} />
                              {String(item.assessment_on ?? "—")}
                            </span>
                          </td>
                          <td>
                            <strong>{Number(item.max_marks ?? 0)}</strong>
                            <span style={{ color: "var(--muted)" }}> / {Number(item.pass_marks ?? 0)} pass</span>
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                              <Status value={evaluated > 0 ? "evaluated" : "pending"} />
                              <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                                {evaluated}
                                {eligibleCount > 0 ? ` / ${eligibleCount}` : ""} graded
                                {stats?.avgPct !== null && stats?.avgPct !== undefined ? ` · Avg ${stats.avgPct}%` : ""}
                              </span>
                            </div>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: "7px 12px", fontSize: "0.8rem" }}
                              onClick={() => setActiveRoster({ kind: "marks", parent: item })}
                            >
                              <FileCheck2 size={14} />
                              <span>{evaluated > 0 ? "Edit Marks" : "Upload Marks"}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards-only">
                {visibleTests.map(({ item, meta }) => {
                  const stats = scoresByAssessment.get(item.id);
                  const eligibleCount = item.staff_assignment_id
                    ? eligibleRoster(data, item).length
                    : 0;
                  const evaluated = stats?.evaluated ?? 0;
                  return (
                    <div key={item.id} className="mobile-record-card">
                      <div className="mobile-record-card-head">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 750, fontSize: "0.95rem", color: "var(--ink)" }}>
                            {String(item.title ?? "Untitled test")}
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                            {label(String(item.assessment_type ?? "unit_test"))}
                          </div>
                        </div>
                        <span className="tag">{meta.subjectName}</span>
                      </div>

                      <div className="mobile-record-card-meta">
                        <div>
                          <small>Class &amp; Batch</small>
                          <strong>{meta.className ? `${meta.className} · ${meta.batchName}` : meta.batchName}</strong>
                        </div>
                        <div>
                          <small>Test Date</small>
                          <strong>{String(item.assessment_on ?? "—")}</strong>
                        </div>
                        <div>
                          <small>Max / Pass</small>
                          <strong>{Number(item.max_marks ?? 0)} / {Number(item.pass_marks ?? 0)} pass</strong>
                        </div>
                        <div>
                          <small>Graded</small>
                          <strong>
                            {evaluated}{eligibleCount > 0 ? ` / ${eligibleCount}` : ""}
                            {stats?.avgPct != null ? ` (${stats.avgPct}%)` : ""}
                          </strong>
                        </div>
                      </div>

                      <div className="mobile-record-card-actions">
                        <Status value={evaluated > 0 ? "evaluated" : "pending"} />
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => setActiveRoster({ kind: "marks", parent: item })}
                        >
                          <FileCheck2 size={15} />
                          <span>{evaluated > 0 ? "Edit Marks" : "Upload Marks"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )
        )}

        {/* Table for Class Session Assignments */}
        {tab === "assignments" && (
          visibleAssignments.length === 0 ? (
            <Empty
              title="No class session assignments found"
              text="Assign class work in Class Sessions for your subject to grade student submissions and upload marks here."
            />
          ) : (
            <>
              <div className="desktop-table-only table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Assignment</th>
                      <th>Subject</th>
                      <th>Class &amp; Batch</th>
                      <th>Assigned / Due</th>
                      <th>Max Marks</th>
                      <th>Grading Progress</th>
                      <th style={{ textAlign: "right" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAssignments.map(({ item, meta }) => {
                      const stats = submissionsByAssignment.get(item.id);
                      const eligibleCount = item.staff_assignment_id
                        ? eligibleRoster(data, item).length
                        : 0;
                      const graded = stats?.graded ?? 0;
                      const maxMarks =
                        item.max_marks !== null && item.max_marks !== undefined && Number(item.max_marks) > 0
                          ? Number(item.max_marks)
                          : 20;
                      return (
                        <tr key={item.id}>
                          <td>
                            <div style={{ fontWeight: 700, color: "var(--ink)" }}>
                              {String(item.title ?? "Untitled assignment")}
                            </div>
                            {Boolean(item.description) && (
                              <div
                                style={{
                                  fontSize: "0.76rem",
                                  color: "var(--muted)",
                                  maxWidth: "28ch",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {String(item.description)}
                              </div>
                            )}
                          </td>
                          <td>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                padding: "3px 10px",
                                borderRadius: "999px",
                                background: "#eff6ff",
                                border: "1px solid #bfdbfe",
                                color: "#1d4ed8",
                                fontSize: "0.76rem",
                                fontWeight: 700,
                              }}
                            >
                              {meta.subjectName}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{meta.batchName}</div>
                            {meta.className && (
                              <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>{meta.className}</div>
                            )}
                          </td>
                          <td>
                            <div>{String(item.assigned_on ?? "—")}</div>
                            <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                              Due {String(item.due_on ?? "—")}
                            </div>
                          </td>
                          <td>
                            <strong>{maxMarks}</strong>
                            {!item.max_marks && (
                              <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}> (default)</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                              <Status value={graded > 0 ? "evaluated" : "pending"} />
                              <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                                {graded}
                                {eligibleCount > 0 ? ` / ${eligibleCount}` : ""} graded
                                {stats?.avgPct !== null && stats?.avgPct !== undefined ? ` · Avg ${stats.avgPct}%` : ""}
                              </span>
                            </div>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: "7px 12px", fontSize: "0.8rem" }}
                              onClick={() => setActiveRoster({ kind: "assignments", parent: item })}
                            >
                              <CheckCircle2 size={14} />
                              <span>{graded > 0 ? "Edit Marks" : "Upload Marks"}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards-only">
                {visibleAssignments.map(({ item, meta }) => {
                  const stats = submissionsByAssignment.get(item.id);
                  const eligibleCount = item.staff_assignment_id
                    ? eligibleRoster(data, item).length
                    : 0;
                  const graded = stats?.graded ?? 0;
                  const maxMarks =
                    item.max_marks !== null && item.max_marks !== undefined && Number(item.max_marks) > 0
                      ? Number(item.max_marks)
                      : 20;
                  return (
                    <div key={item.id} className="mobile-record-card">
                      <div className="mobile-record-card-head">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 750, fontSize: "0.95rem", color: "var(--ink)" }}>
                            {String(item.title ?? "Untitled assignment")}
                          </div>
                          {Boolean(item.description) && (
                            <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                              {String(item.description)}
                            </div>
                          )}
                        </div>
                        <span
                          className="tag"
                          style={{ background: "#eff6ff", borderColor: "#bfdbfe", color: "#1d4ed8" }}
                        >
                          {meta.subjectName}
                        </span>
                      </div>

                      <div className="mobile-record-card-meta">
                        <div>
                          <small>Class &amp; Batch</small>
                          <strong>{meta.className ? `${meta.className} · ${meta.batchName}` : meta.batchName}</strong>
                        </div>
                        <div>
                          <small>Assigned / Due</small>
                          <strong>{String(item.assigned_on ?? "—")} → {String(item.due_on ?? "—")}</strong>
                        </div>
                        <div>
                          <small>Max Marks</small>
                          <strong>{maxMarks}{!item.max_marks ? " (default)" : ""}</strong>
                        </div>
                        <div>
                          <small>Graded</small>
                          <strong>
                            {graded}{eligibleCount > 0 ? ` / ${eligibleCount}` : ""}
                            {stats?.avgPct != null ? ` (${stats.avgPct}%)` : ""}
                          </strong>
                        </div>
                      </div>

                      <div className="mobile-record-card-actions">
                        <Status value={graded > 0 ? "evaluated" : "pending"} />
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => setActiveRoster({ kind: "assignments", parent: item })}
                        >
                          <CheckCircle2 size={15} />
                          <span>{graded > 0 ? "Edit Marks" : "Upload Marks"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )
        )}
      </div>

      {/* Create Test Modal */}
      {createOpen && (
        <Modal
          title="Create Test & Upload Marks"
          close={() => {
            if (!busy) setCreateOpen(false);
          }}
        >
          <form className="record-form" onSubmit={handleCreateTest}>
            <p style={{ margin: 0, fontSize: "0.88rem" }}>
              Create a test for your assigned subject and enter student scores right away.
            </p>

            <div className="form-grid">
              <label>
                <span>Subject *</span>
                <select
                  required
                  value={formSubjectId}
                  onChange={e => setFormSubjectId(e.target.value)}
                >
                  {subjectChoices.map(sub => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Class *</span>
                <select
                  value={formClassId}
                  onChange={e => {
                    const nextClass = e.target.value;
                    setFormClassId(nextClass);
                    setFormBatchId("");
                  }}
                >
                  <option value="">Select class</option>
                  {allClasses.map(c => (
                    <option key={c.id} value={c.id}>
                      {String(c.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Batch (optional)</span>
                <select
                  value={formBatchId}
                  onChange={e => setFormBatchId(e.target.value)}
                  disabled={!formClassId}
                >
                  <option value="">{formClassId ? "No batch" : "Select class first"}</option>
                  {formNamedBatches.map(b => (
                    <option key={b.id} value={b.id}>
                      Batch {String(b.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Test Title *</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Kinematics Unit Test 1"
                  value={formTitle}
                  onChange={e => setFormTitle(e.target.value)}
                />
              </label>

              <label>
                <span>Type</span>
                <select
                  value={formType}
                  onChange={e => setFormType(e.target.value)}
                >
                  {TEST_TYPES.map(t => (
                    <option key={t} value={t}>
                      {label(t)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Test Date *</span>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={e => setFormDate(e.target.value)}
                />
              </label>

              <label>
                <span>Max Marks *</span>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  required
                  value={formMaxMarks}
                  onChange={e => setFormMaxMarks(e.target.value)}
                />
              </label>

              <label>
                <span>Pass Marks *</span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  required
                  value={formPassMarks}
                  onChange={e => setFormPassMarks(e.target.value)}
                />
              </label>
            </div>

            <label className="stack-field">
              <span>Syllabus / Instructions (optional)</span>
              <textarea
                rows={2}
                placeholder="Optional chapter coverage or grading note"
                value={formInstructions}
                onChange={e => setFormInstructions(e.target.value)}
              />
            </label>

            <div className="form-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Creating..." : "Create & Enter Marks"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Marks / Assignment Grading Roster Modal */}
      {activeRoster && (
        <WorkRoster
          kind={activeRoster.kind}
          parent={activeRoster.parent}
          data={data}
          demo={demo}
          run={run}
          close={() => setActiveRoster(null)}
        />
      )}
    </div>
  );
}
