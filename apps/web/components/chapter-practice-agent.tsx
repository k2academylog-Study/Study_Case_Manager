"use client";

import { list, rowName, type Data } from "@/lib/catalog";
import { RecordTable } from "./records";
import { Empty, PageHeading } from "./ui";

export function ChapterPracticeAgent({ data, demo }: { data: Data; demo: boolean }) {
  const reminders = list(data, "chapter_practice_reminders").map(row => ({
    ...row, chapter: rowName(data, "chapters", row.chapter_id),
  }));
  return (
    <div className="panel-stack">
      <PageHeading title="Chapter Practice Agent" detail="Sends the assigned teacher an in-app reminder for the next step in each chapter." />
      <section className="panel padded-panel" aria-labelledby="chapter-practice-sequence">
        <div className="panel-head">
          <div>
            <h2 id="chapter-practice-sequence">Reminder sequence</h2>
            <p>{demo ? "This demo shows the reminder sequence." : "Saving attendance checks the selected chapters for reminders. The agent also checks for due reminders every 15 minutes."}</p>
          </div>
        </div>
        <ol className="simple-list">
          <li className="simple-item"><div><strong>Problem Solving</strong><small>When staff save the final completed topic or subtopic in the chapter.</small></div></li>
          <li className="simple-item"><div><strong>Activity</strong><small>Two calendar days after Problem Solving is recorded.</small></div></li>
          <li className="simple-item"><div><strong>Class Test</strong><small>After Activity is recorded. Logging the test closes the sequence.</small></div></li>
        </ol>
      </section>
      <section aria-labelledby="chapter-practice-reminders">
        <div className="panel-head"><h2 id="chapter-practice-reminders">Sent reminders</h2></div>
        {reminders.length
          ? <RecordTable data={data} items={reminders} columns={["chapter", "subject_id", "batch_id", "staff_id", "activity", "due_on", "created_at"]} filter={false} />
          : <div className="panel"><Empty title="No reminders sent yet" text="Sent reminders appear here with their chapter, batch, and staff recipient." /></div>}
      </section>
    </div>
  );
}
