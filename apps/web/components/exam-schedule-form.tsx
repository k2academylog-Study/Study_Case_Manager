"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { list, type Data, type Item } from "@/lib/catalog";
import { examSubjectsForClass, schoolKey, schoolNameSuggestions } from "@/lib/exam-schedule";
import type { RunCommand } from "./records";
import { Notice } from "./ui";

type ExamSlot = { date: string; time: string };
const emptySlot: ExamSlot = { date: "", time: "" };

export function ExamScheduleForm({ data, entry, base, run, cancel, onDone }: {
  data: Data; entry?: Item; base: string; run: RunCommand; cancel: () => void; onDone: (count: number) => void;
}) {
  const schools = schoolNameSuggestions(data);
  const classes = list(data, "classes").filter(row => row.id === entry?.class_id || examSubjectsForClass(row.name).length);
  const originalSubject = String(entry?.subject_name ?? "");
  const [school, setSchool] = useState(() => schools.find(name => schoolKey(name) === schoolKey(entry?.school_name)) ?? "");
  const [classId, setClassId] = useState(String(entry?.class_id ?? ""));
  const [subject, setSubject] = useState(originalSubject);
  const [slots, setSlots] = useState<Record<string, ExamSlot>>({});
  const [editedSlot, setEditedSlot] = useState<ExamSlot>(() => ({
    date: String(entry?.exam_on ?? ""),
    time: String(entry?.exam_time ?? ""),
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const requestIds = useRef(new Map<string, string>());
  const subjects = examSubjectsForClass(classes.find(row => row.id === classId)?.name);
  const subjectOptions = entry && classId === entry.class_id && originalSubject && !subjects.includes(originalSubject)
    ? [...subjects, originalSubject] : subjects;

  function selectClass(id: string) {
    setClassId(id);
    if (entry) {
      const options = examSubjectsForClass(classes.find(row => row.id === id)?.name);
      setSubject(id === entry.class_id ? originalSubject : options.includes(subject) ? subject : options[0] ?? "");
    } else {
      setSlots({});
    }
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !school || !classId) return;
    setError("");
    setSaving(true);
    try {
      if (entry) {
        await run({ operation: "save", module: "exam-schedule", id: entry.id, create: false, values: {
          school_name: school, class_id: classId, subject_name: subject,
          exam_on: editedSlot.date, exam_time: editedSlot.time || null,
        } });
        onDone(1);
        return;
      }

      const missingDate = subjects.find(name => slots[name]?.time && !slots[name]?.date);
      if (missingDate) throw new Error(`Enter an exam date for ${missingDate}.`);
      const exams = subjects.flatMap(name => {
        const slot = slots[name];
        if (!slot?.date) return [];
        const key = JSON.stringify([school, classId, name, slot.date, slot.time]);
        const id = requestIds.current.get(key) ?? crypto.randomUUID();
        requestIds.current.set(key, id);
        return [{ id, subject: name, date: slot.date, time: slot.time || null }];
      });
      if (!exams.length) throw new Error("Enter a date for at least one subject.");
      await run({ operation: "save-exam-timetable", school, classId, exams });
      onDone(exams.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the exam schedule.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      {schools.length === 0 && (
        <Notice>Add a school name in <Link className="text-link" href={base + "/students"}>Students</Link> before scheduling exams.</Notice>
      )}
      <div className="form-grid">
        <label>
          School name
          <select required value={school} disabled={saving} onChange={event => {
            setSchool(event.target.value);
            setError("");
          }}>
            <option value="">Select a school</option>
            {schools.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          Class
          <select required value={classId} disabled={saving} onChange={event => selectClass(event.target.value)}>
            <option value="">Select a class</option>
            {classes.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}
          </select>
        </label>
      </div>
      {entry ? (
        <div className="form-grid">
          <label>
            Subject
            <select required value={subject} disabled={saving} onChange={event => setSubject(event.target.value)}>
              <option value="">Select a subject</option>
              {subjectOptions.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>
            Exam date
            <input type="date" required value={editedSlot.date} disabled={saving} onChange={event => setEditedSlot({ ...editedSlot, date: event.target.value })} />
          </label>
          <label>
            Start time (optional)
            <input type="time" step={1} value={editedSlot.time} disabled={saving} onChange={event => setEditedSlot({ ...editedSlot, time: event.target.value })} />
          </label>
        </div>
      ) : subjects.length > 0 && (
        <>
          <p className="muted">Enter dates for the subjects you want to schedule.</p>
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">Subject</th><th scope="col">Exam date</th><th scope="col">Start time (optional)</th></tr></thead>
              <tbody>
                {subjects.map(name => {
                  const slot = slots[name] ?? emptySlot;
                  return (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td><input type="date" aria-label={name + " exam date"} value={slot.date} disabled={saving} onChange={event => setSlots({ ...slots, [name]: { ...slot, date: event.target.value } })} /></td>
                      <td><input type="time" aria-label={name + " start time"} value={slot.time} disabled={saving} onChange={event => setSlots({ ...slots, [name]: { ...slot, time: event.target.value } })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error && <Notice type="error">{error}</Notice>}
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={cancel} disabled={saving}>Cancel</button>
        <button className="button button-primary" disabled={saving || !school || !classId}>
          {saving ? "Saving…" : entry ? "Save exam" : "Save exams"}
        </button>
      </div>
    </form>
  );
}
