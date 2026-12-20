"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Download, Save, Upload } from "lucide-react";
import { list, type Data } from "@/lib/catalog";
import { dateKey } from "@/lib/metrics";
import { parseStandardNumber } from "@/lib/practice-mode";
import { scmFetch, scmJson } from "@/lib/scm-browser";
import {
  commonSchoolSubjects, demoSchoolMarks, importSchoolMarks, parseSchoolMark, schoolMarkKey, schoolSubjectKey,
  type SchoolExam, type SchoolMark, type SchoolMarksSheet,
} from "@/lib/school-marks";
import { downloadCsv, readSpreadsheet } from "@/lib/spreadsheet";
import type { RunCommand } from "./records";
import { Empty, Notice, PageHeading } from "./ui";
import styles from "./school-marks.module.css";

type PageProps = {
  data: Data;
  demo: boolean;
  staffId?: string | null;
  accountId?: string;
  run: RunCommand;
};

export function SchoolMarksPage({ data, demo, staffId, accountId, run }: PageProps) {
  const batches = list(data, "batches");
  const assigned = new Set(list(data, "staff_assignments")
    .filter(assignment => assignment.staff_id === staffId && assignment.active !== false)
    .map(assignment => assignment.batch_id));
  const available = batches.filter(batch => assigned.has(batch.id));
  const availableClasses = new Set(available.map(batch => batch.class_id));
  const classes = list(data, "classes")
    .flatMap(item => {
      const grade = parseStandardNumber(item.name);
      return grade && availableClasses.has(item.id) ? [{ id: item.id, name: String(item.name), grade }] : [];
    })
    .sort((a, b) => a.grade - b.grade);
  const [classId, setClassId] = useState("");
  const [batchId, setBatchId] = useState("");
  const selectedClass = classes.find(item => item.id === classId);
  const classBatches = available.filter(batch => batch.class_id === selectedClass?.id);
  const selectedBatch = classBatches.find(batch => batch.id === batchId) ?? classBatches.find(batch => batch.is_class_roster) ?? classBatches[0];
  const today = dateKey(new Date(), String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata"));

  return <>
    <PageHeading title="School Marks" detail="Record school exam results for students in your assigned classes and batches." />
    {classes.length === 0 ? <Empty title="No assigned classes" text="School Marks is available for your assignments in Classes 6 to 12." /> : <>
      <div className={`panel padded-panel ${styles.controls}`}>
        <label className="stack-field">Class
          <select value={selectedClass?.id ?? ""} onChange={event => {
            setClassId(event.target.value);
            setBatchId("");
          }}>
            <option value="">Select class</option>
            {classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="stack-field">Batch (optional)
          <select aria-label="Batch" value={selectedBatch?.id ?? ""} disabled={!selectedClass} onChange={event => setBatchId(event.target.value)}>
            {!classBatches.length && <option value="">Select class first</option>}
            {[...classBatches]
              .sort((a, b) => Number(Boolean(b.is_class_roster)) - Number(Boolean(a.is_class_roster)))
              .map(batch => {
                const year = list(data, "academic_years").find(item => item.id === batch.academic_year_id);
                const labelName = batch.is_class_roster ? "No batch" : `Batch ${String(batch.name)}`;
                return <option key={batch.id} value={batch.id}>{labelName}{year ? ` · ${year.name}` : ""}</option>;
              })}
          </select>
        </label>
      </div>
      {selectedClass && selectedBatch ? (
        <SchoolMarksBatch key={selectedBatch.id} data={data} demo={demo} accountId={accountId} run={run}
          batchId={selectedBatch.id} grade={selectedClass.grade} today={today} />
      ) : <Empty title="Select a class" text="The student roster and saved exams will appear here." />}
    </>}
  </>;
}

function SchoolMarksBatch({ data, demo, accountId, run, batchId, grade, today }:
  Omit<PageProps, "staffId"> & { batchId: string; grade: number; today: string }) {
  const [examId, setExamId] = useState("");
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState(false);
  const [response, setResponse] = useState<{ key: string; sheet?: SchoolMarksSheet; error?: string }>();
  const requestKey = examId + "/" + reload;

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ batchId, portal: "staff" });
    if (examId) params.set("examId", examId);
    const headers = new Headers();
    if (accountId) headers.set("X-SCM-Account-Id", accountId);

    async function load() {
      try {
        const result = await scmFetch(`/api/academic/school-marks?${params}`, { signal: controller.signal, headers });
        const sheet = await scmJson<SchoolMarksSheet & { error?: string }>(result, "Could not load school marks.");
        if (!result.ok) throw new Error(sheet.error ?? "Could not load school marks.");
        if (!controller.signal.aborted) setResponse({ key: requestKey, sheet });
      } catch (error) {
        if (!controller.signal.aborted) setResponse(old => ({ key: requestKey, sheet: old?.sheet, error: (error as Error).message }));
      }
    }
    void load();
    return () => controller.abort();
  }, [accountId, batchId, demo, examId, requestKey]);

  const sheet = demo ? demoSchoolMarks(data, batchId, grade, examId) : response?.sheet;
  const loading = !demo && requestKey !== response?.key;
  const error = !demo && !loading ? response?.error : undefined;
  const exam = sheet?.exams.find(item => item.id === examId);

  return <>
    <div className={`panel padded-panel ${styles.controls}`}>
      <label className="stack-field">School exam
        <select value={examId} onChange={event => { setSaved(false); setExamId(event.target.value); }}>
          <option value="">New school exam</option>
          {sheet?.exams.map(item => <option key={item.id} value={item.id}>{item.title} · {item.exam_on}</option>)}
        </select>
      </label>
    </div>
    {saved && <Notice type="success" onDismiss={() => setSaved(false)}>School marks saved.</Notice>}
    {loading ? <Notice>Loading school marks…</Notice> : error ? (
      <Notice type="error">{error} <button className="text-link" onClick={() => setReload(value => value + 1)}>Retry</button></Notice>
    ) : sheet && <SchoolMarksEditor key={requestKey} sheet={sheet} exam={exam} grade={grade} today={today}
      batchId={batchId} run={run} onSaved={id => {
        setExamId(id);
        setSaved(true);
        setReload(value => value + 1);
      }} />}
  </>;
}

function SchoolMarksEditor({ sheet, exam, grade, today, batchId, run, onSaved }:
  { sheet: SchoolMarksSheet; exam?: SchoolExam; grade: number; today: string; batchId: string; run: RunCommand; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(exam?.title ?? "");
  const [date, setDate] = useState(exam?.exam_on ?? today);
  const [maximum, setMaximum] = useState(String(exam?.max_marks ?? 100));
  const [school, setSchool] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});
  const [busy, setBusy] = useState(false);
  const originalMarks = new Map(sheet.marks.map(mark => [schoolMarkKey(mark.student_id, mark.subject), String(mark.marks)]));
  const cleanSchool = (value: string | null | undefined) => {
    const trimmed = typeof value === "string" ? value.trim() : "";
    return trimmed || null;
  };
  const schools = [...new Set(sheet.students.map(student => cleanSchool(student.school_name)).filter((name): name is string => Boolean(name)))].sort((a, b) => a.localeCompare(b));
  const students = sheet.students.filter(student =>
    !school || (school === "missing" ? cleanSchool(student.school_name) === null : cleanSchool(student.school_name) === school.slice(7))
  );
  const seniorSubjects = new Map(sheet.students.flatMap(student => student.subjects.map(name => [schoolSubjectKey(name), name])));
  const subjects = grade <= 10 ? commonSchoolSubjects : [...seniorSubjects.values()].sort((a, b) => a.localeCompare(b));
  const canEnterMarks = students.some(student => student.subjects.length > 0);
  const editCount = Object.keys(draft).length;

  function maxMarks() {
    const value = parseSchoolMark(maximum, 1000);
    if (value === 0) throw new Error("Maximum marks must be greater than zero.");
    return value;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setNotice({});
    setBusy(true);
    try {
      const max = maxMarks();
      const rows: SchoolMark[] = [];
      for (const student of sheet.students) {
        for (const subject of student.subjects) {
          const key = schoolMarkKey(student.id, subject);
          if (!Object.hasOwn(draft, key) || draft[key] === (originalMarks.get(key) ?? "")) continue;
          try {
            rows.push({ student_id: student.id, subject, marks: draft[key] === "" ? null : parseSchoolMark(draft[key], max) });
          } catch (error) {
            throw new Error(`${student.name} · ${subject}. ${(error as Error).message}`);
          }
        }
      }
      if (!rows.length) throw new Error("Enter or change at least one mark.");
      const examTitle = title.trim();
      if (!examTitle) throw new Error("Enter a school exam name.");
      if (!exam && sheet.exams.some(item => item.exam_on === date && item.title.toLowerCase() === examTitle.toLowerCase())) {
        throw new Error("An exam with this name and date already exists. Select it under School exam.");
      }
      const result = await run({
        operation: "school-marks",
        exam: { batch_id: batchId, title: examTitle, exam_on: date, max_marks: max },
        rows,
      }) as { id?: string } | undefined;
      if (!result?.id) throw new Error("Could not confirm the save. Reload the exam before trying again.");
      onSaved(result.id);
    } catch (error) {
      setNotice({ error: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function upload(file?: File) {
    if (!file || busy) return;
    setNotice({});
    setBusy(true);
    try {
      const imported = importSchoolMarks(await readSpreadsheet(file), students, maxMarks());
      setDraft(previous => ({ ...previous, ...imported }));
      setNotice({ success: `${Object.keys(imported).length} marks imported for review. Select Save marks to record them.` });
    } catch (error) {
      setNotice({ error: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return <form className={styles.form} onSubmit={save}>
    <div className={`panel padded-panel ${styles.controls}`}>
      <label className="stack-field">Exam name
        <input value={title} onChange={event => setTitle(event.target.value)} maxLength={160} placeholder="e.g. Quarterly exam" readOnly={Boolean(exam)} required />
      </label>
      <label className="stack-field">Exam date
        <input type="date" value={date} onChange={event => setDate(event.target.value)} readOnly={Boolean(exam)} required />
      </label>
      <label className="stack-field">Maximum marks per subject
        <input type="number" min="0.01" max="1000" step="0.01" value={maximum} onChange={event => setMaximum(event.target.value)} readOnly={Boolean(exam)} required />
      </label>
    </div>

    {notice.error && <Notice type="error">{notice.error}</Notice>}
    {notice.success && <Notice type="success">{notice.success}</Notice>}

    <section className="panel">
      <div className={styles.rosterHeader}>
        <div><h2>Student roster</h2><p>{students.length} {students.length === 1 ? "student" : "students"}</p></div>
        <div className={styles.rosterActions}>
          <label className="stack-field">School
            <select value={school} onChange={event => setSchool(event.target.value)}>
              <option value="">All schools</option>
              {schools.map(name => <option key={name} value={`school:${name}`}>{name}</option>)}
              {sheet.students.some(student => cleanSchool(student.school_name) === null) && <option value="missing">School not recorded</option>}
            </select>
          </label>
          <button type="button" className="button button-secondary" disabled={busy || !canEnterMarks} onClick={() =>
            downloadCsv("school-marks-template", ["Admission number", "Student", "School", ...subjects],
              students.map(student => [student.admission_number, student.name, cleanSchool(student.school_name) ?? ""]))}>
            <Download size={16} /> CSV template
          </button>
          <label className="button button-secondary upload-label" aria-disabled={busy || !canEnterMarks}>
            <Upload size={16} /> Import marks
            <input aria-label="Import school marks" type="file" accept=".csv,.xlsx" disabled={busy || !canEnterMarks}
              onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void upload(file); }} />
          </label>
        </div>
      </div>
      {students.length === 0 ? <Empty title="No students in this roster" text="Select a class or school with active enrolled students." /> :
        <div className="table-scroll" role="region" tabIndex={0} aria-label="School marks entry">
          <table className={styles.marks}>
            <thead><tr>
              <th scope="col">Student</th><th scope="col">School</th>
              {subjects.map(subject => <th scope="col" key={subject}>{subject}</th>)}
              {subjects.length === 0 && <th scope="col">Subjects</th>}
            </tr></thead>
            <tbody>{students.map(student => {
              const eligible = new Set(student.subjects.map(schoolSubjectKey));
              return <tr key={student.id}>
                <th scope="row">{student.name}<small>{student.admission_number}</small></th>
                <td>{cleanSchool(student.school_name) ?? "School not recorded"}</td>
                {eligible.size === 0 ? <td colSpan={Math.max(1, subjects.length)}>No subjects recorded</td> :
                  subjects.map(subject => {
                    const key = schoolMarkKey(student.id, subject);
                    return <td key={subject}>{eligible.has(schoolSubjectKey(subject)) ? (
                      <input aria-label={`${student.name}, ${subject}, ${student.admission_number}`} inputMode="decimal"
                        value={draft[key] ?? originalMarks.get(key) ?? ""} disabled={busy}
                        onChange={event => {
                          const value = event.target.value;
                          setDraft(previous => ({ ...previous, [key]: value }));
                        }} />
                    ) : <span aria-label="Subject not taken">—</span>}</td>;
                  })}
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </section>
    <div className={styles.save}>
      <button className="button button-primary" type="submit" disabled={busy || editCount === 0}>
        <Save size={16} /> {busy ? "Working…" : "Save marks"}
      </button>
    </div>
  </form>;
}
