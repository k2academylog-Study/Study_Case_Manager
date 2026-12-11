"use client";

import { useEffect, useMemo, useState } from "react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { attendance } from "@/lib/metrics";
import { demoStudentAcademicDetails, type StudentAcademicDetails } from "@/lib/psychologist-student-details";
import { scmFetch, scmJson } from "@/lib/scm-browser";
import { resolveAssignedStudents } from "./psychologist-portal";
import { RecordTable } from "./records";
import { Empty, Notice, PageHeading } from "./ui";

export function PsychologistStudentDetailsPage({ data, demo, psychologistId, accountId, initialStudentId }: {
  data: Data; demo: boolean; psychologistId?: string | null; accountId?: string; initialStudentId?: string;
}) {
  const students = useMemo(() => psychologistId
    ? resolveAssignedStudents(data, psychologistId, !demo).sort((a, b) => String(a.name).localeCompare(String(b.name)))
    : [], [data, demo, psychologistId]);
  const [studentId, setStudentId] = useState(initialStudentId ?? "");
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = students.filter(student => [student.name, student.admission_number].some(
    value => String(value ?? "").toLowerCase().includes(query)
  ));
  const student = matches.find(item => item.id === studentId);

  return (
    <div className="panel-stack">
      <PageHeading title="Student Details" detail="Review test results, school marks, and attendance for your assigned students." />
      {students.length ? (
        <div className="panel padded-panel form-grid">
          <label>
            Search students
            <input type="search" placeholder="Name or admission number" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <label>
            Student
            <select value={student?.id ?? ""} onChange={event => setStudentId(event.target.value)}>
              <option value="">{matches.length ? "Select a student" : "No matching students"}</option>
              {matches.map(item => (
                <option key={item.id} value={item.id}>
                  {[item.name, item.admission_number].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <div className="panel"><Empty title="No assigned students" text="Students appear here when they are assigned to you." /></div>
      )}
      {student && <StudentAcademicHistory key={student.id} data={data} student={student} demo={demo} accountId={accountId} />}
    </div>
  );
}

function StudentAcademicHistory({ data, student, demo, accountId }: {
  data: Data; student: Item; demo: boolean; accountId?: string;
}) {
  const [result, setResult] = useState<{ details: StudentAcademicDetails } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const demoDetails = useMemo(() => demo ? demoStudentAcademicDetails(data, student.id) : null, [data, demo, student.id]);
  const details = demoDetails ?? (result && "details" in result ? result.details : null);
  const batch = list(data, "batches").find(item => item.id === student.batch_id);
  const profile = [
    student.admission_number, batch && rowName(data, "classes", batch.class_id), batch?.name, student.school_name,
  ].filter(Boolean).join(" · ");

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await scmFetch("/api/psychology/student-details?student=" + encodeURIComponent(student.id), {
          signal: controller.signal,
          headers: accountId ? { "X-SCM-Account-Id": accountId } : undefined,
        });
        const payload = await scmJson<StudentAcademicDetails & { error?: string }>(response);
        if (!response.ok) throw new Error(payload.error ?? "Could not load the student’s records.");
        if (!controller.signal.aborted) setResult({ details: payload });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ error: error instanceof Error ? error.message : "Could not load the student’s records." });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [accountId, attempt, demo, student.id]);

  const summary = details && attendance(details.attendance, list(data, "institution_settings")[0]);
  const attendanceCounts = details ? ["present", "late", "absent", "excused"].map(status =>
    details.attendance.filter(row => row.status === status).length + " " + status
  ).join(" · ") : "";

  return (
    <div className="panel-stack">
      <div className="panel padded-panel">
        <h2>{String(student.name)}</h2>
        {profile && <p>{profile}</p>}
      </div>
      {details ? (
        <>
          <HistorySection data={data} title="Test results" items={details.tests} columns={["title", "date", "subject", "marks", "max_marks", "status"]} />
          <HistorySection data={data} title="School marks" items={details.schoolMarks} columns={["title", "date", "subject", "marks", "max_marks"]} />
          <HistorySection data={data} title="Attendance" items={details.attendance} columns={["date", "subject", "status", "attentive", "assignment_submitted", "remarks"]}
            description={details.attendance.length ? [summary?.rate == null ? "" : `${summary.rate}% attendance`, attendanceCounts].filter(Boolean).join(" · ") : undefined} />
        </>
      ) : result && "error" in result ? (
        <Notice type="error">
          <p>{result.error}</p>
          <button className="text-link" type="button" onClick={() => { setResult(null); setAttempt(value => value + 1); }}>Try again</button>
        </Notice>
      ) : <Notice>Loading student records…</Notice>}
    </div>
  );
}

function HistorySection({ data, title, items, columns, description }: {
  data: Data; title: string; items: Item[]; columns: string[]; description?: string;
}) {
  const headingId = "student-history-" + title.toLowerCase().replaceAll(" ", "-");
  return (
    <section aria-labelledby={headingId}>
      <div className="panel-head">
        <div>
          <h2 id={headingId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </div>
      {items.length
        ? <RecordTable data={data} items={items} columns={columns} filter={false} />
        : <div className="panel"><Empty title={`No ${title.toLowerCase()} recorded`} text="Records will appear here when they’re available." /></div>}
    </section>
  );
}
