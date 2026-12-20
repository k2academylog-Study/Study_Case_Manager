"use client";

import { useMemo } from "react";
import { ClipboardCheck } from "lucide-react";
import type { Data } from "@/lib/catalog";
import { academicDate, type Filters } from "@/lib/metrics";
import { practiceCoverage } from "@/lib/practice-coverage";
import { Notice } from "./ui";

export function StaffPracticeCoverage({ data, filters, selectedStaffId, through }: {
  data: Data;
  filters: Filters;
  selectedStaffId: string;
  through: string;
}) {
  const { gaps, chapterCount, unlinkedSessions } = useMemo(() =>
    practiceCoverage(data, { ...filters, staffId: selectedStaffId || filters.staffId }, through),
    [data, filters, selectedStaffId, through]);
  const staffCount = new Set(gaps.map(row => row.staffId)).size;

  return <section className="panel dashboard-panel sa-practice" aria-labelledby="staff-practice-heading" style={{ marginBottom: 16 }}>
    <div className="panel-head">
      <div className="panel-title-group">
        <span className="feature-icon amber"><ClipboardCheck size={18} /></span>
        <div>
          <h2 id="staff-practice-heading">Practice Mode gaps</h2>
          <p>Activity check through {academicDate(new Date(through + "T12:00:00Z"), "UTC")}.</p>
        </div>
      </div>
      {gaps.length > 0 && <span className="status warn">
        {gaps.length} {gaps.length === 1 ? "chapter" : "chapters"} · {staffCount} {staffCount === 1 ? "teacher" : "teachers"}
      </span>}
    </div>
    {unlinkedSessions > 0 && <Notice>
      {unlinkedSessions === 1 ? "1 older practice session needs a chapter." : `${unlinkedSessions} older practice sessions need a chapter.`}
      {" "}Open the attendance entry to link its activities.
    </Notice>}
    {gaps.length ? <div className="table-scroll" role="region" aria-label="Missing practice activities" tabIndex={0}
      style={{ maxHeight: 420, overflowY: "auto" }}>
      <table>
        <thead><tr><th scope="col">Staff member</th><th scope="col">Class and batch</th><th scope="col">Subject</th>
          <th scope="col">Chapter</th><th scope="col">Missing activities</th></tr></thead>
        <tbody>{gaps.map(row => <tr key={row.key}>
          <td>{row.staffName}</td><td>{row.className} · {row.batchName}</td><td>{row.subjectName}</td>
          <td>{row.chapterName}</td><td>{row.missing.join(", ")}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className={chapterCount > 0 ? "sa-practice-note complete" : "sa-practice-note"}>
      {chapterCount > 0 ? "All required practice activities are recorded." : "No curriculum chapters linked to these teaching assignments."}
    </p>}
  </section>;
}
