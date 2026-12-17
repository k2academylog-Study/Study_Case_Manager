"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import { CalendarPlus, ChevronLeft, ChevronRight, Clock, Lightbulb, Plus } from "lucide-react";
import { list, rowName, type Data, type Item, type Role } from "@/lib/catalog";
import { academicDateTime, dateKey, scope, syllabusProgress, type Filters } from "@/lib/metrics";
import {
  slotsForClass,
  TIMETABLE_WORKING_DAYS,
  addDaysYmd,
  filterTimetableEntriesForStaff,
  mondayOfWeek,
  slotForWallMinutes,
  teacherSubjectScope,
  timetableClassOptions,
  wallParts, weeklyEndDate, type FixedTimetableSlot,
} from "@/lib/timetable-slots";
import { FilterBar } from "./dashboard";
import { Modal, RecordForm, type RunCommand } from "./records";
import { Notice, PageHeading, Status } from "./ui";

function formatShortDate(ymd: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(ymd + "T12:00:00Z")
  );
}

function WeeklySlotForm({data, group, batchId, day, slot, run, close, saved}: {
  data: Data; group: {value:string; label:string}; batchId:string|null; day:string;
  slot:FixedTimetableSlot; run:RunCommand; close:()=>void; saved:()=>void;
}) {
  const [subjectId,setSubjectId]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const until=weeklyEndDate(data,day,batchId);
  const subjects=list(data,"subjects").slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  const batch=list(data,"batches").find(b=>b.id===batchId);
  const format=(date:string)=>new Date(date+"T12:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  return <Modal title="Schedule weekly class" close={()=>{if(!busy)close();}} style={{maxWidth:460}}>
    <form className="record-form" onSubmit={async e=>{
      e.preventDefault();
      if(!subjectId || !until || busy)return;
      setBusy(true);setError("");
      try {
        await run({operation:"weekly-slot", classId:group.value, batchId, subjectId, day, slot:slot.key});
        saved();
      } catch(err) {setError((err as Error).message);setBusy(false);}
    }}>
      <div>
        <strong>{group.label} · {batch ? String(batch.name) : "All batches"}</strong>
        <p>{new Date(day+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"long",timeZone:"UTC"})} · {slot.shortLabel}</p>
      </div>
      <label className="stack-field">Subject
        <select required autoFocus value={subjectId} onChange={e=>setSubjectId(e.target.value)}>
          <option value="">Select subject</option>
          {subjects.map(s=><option key={s.id} value={s.id}>{String(s.name)}</option>)}
        </select>
      </label>
      {!subjects.length && <Notice>Add a subject under Subjects &amp; Syllabus first.</Notice>}
      {until ? <small>Repeats weekly from {format(day)} through {format(until)}. Holidays are skipped.</small>
        : <Notice type="error">This date is outside the batch's academic year. Choose a different week or batch.</Notice>}
      {error && <Notice type="error">{error}</Notice>}
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button button-primary" disabled={busy||!subjectId||!until}>{busy?"Saving...":"Save schedule"}</button>
      </div>
    </form>
  </Modal>;
}

export function CalendarPage({
  data,
  role,
  base,
  timetable,
  run,
  staffId,
}: {
  data: Data;
  role: Role;
  base: string;
  timetable: boolean;
  run: RunCommand;
  staffId?: string | null;
}) {
  const zone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), zone);
  const [filters, setFilters] = useState<Filters>({});
  const [editing, setEditing] = useState<{ module: string; entry?: Item; defaults?: Record<string, unknown> } | null>(null);
  const [booking,setBooking]=useState<{day:string;slot:FixedTimetableSlot}|null>(null);
  const [selection, setSelection] = useState<{ module: string; entry: Item } | null>(null);
  const [notice, setNotice] = useState("");
  const [compactMobile, setCompactMobile] = useState(false);
  const [weekMonday, setWeekMonday] = useState(() => mondayOfWeek(today));
  const calendarRef = useRef<FullCalendar>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 640px)");
    const sync = (matches: boolean) => {
      setCompactMobile(matches);
      if (matches) calendarRef.current?.getApi().changeView("timeGridDay");
    };
    sync(mq.matches);
    const onChange = (e: MediaQueryListEvent) => sync(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const classOptions = timetableClassOptions(list(data, "classes"));
  const selectedClassOption = classOptions.find(opt =>
    opt.value === filters.classId || `class:${opt.label}` === filters.classId
  ) ?? (timetable ? classOptions[0] : undefined);
  const effectiveFilters: Filters = { ...filters, classId: selectedClassOption?.value };
  const scoped = scope(data, effectiveFilters);
  const currentStaffId = role === "staff" ? (staffId ?? list(data, "staff")[0]?.id ?? null) : null;
  const teacherSubjects =
    role === "staff" && currentStaffId ? teacherSubjectScope(data, currentStaffId).displayNames : [];
  const displayedScheduled =
    role === "staff" && currentStaffId
      ? filterTimetableEntriesForStaff(data, currentStaffId, scoped.scheduled)
      : scoped.scheduled;
  const assignmentIds = new Set(scoped.assignments.map(row => row.id));
  const batchIds = new Set(scoped.batches.map(row => row.id));
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone, dateStyle: "short", timeStyle: "short", hourCycle: "h23",
  });
  const toWall = (input: unknown) => formatter.format(new Date(String(input))).replace(" ", "T") + ":00Z";

  function entryClassName(item: Item) {
    if (item.class_id) {
      const label = rowName(data, "classes", item.class_id);
      if (label !== "—") return label;
    }
    if (item.staff_assignment_id) {
      const asgn = list(data, "staff_assignments").find(a => a.id === item.staff_assignment_id);
      const batch = list(data, "batches").find(b => b.id === asgn?.batch_id);
      if (batch?.class_id) {
        const label = rowName(data, "classes", batch.class_id);
        if (label !== "—") return label;
      }
    }
    return null;
  }

  function sessionTitle(row: Item) {
    const assignment = list(data, "staff_assignments").find(a => a.id === row.staff_assignment_id);
    const subject = list(data, "subjects").find(s => s.id === assignment?.subject_id)?.name;
    const title = String(row.title ?? "");
    return subject && !title.toLowerCase().includes(String(subject).toLowerCase()) ? `${subject} · ${title}` : title;
  }

  const schedule = displayedScheduled.map(row => {
    const cls = row.batch_id ? rowName(data,"batches",row.batch_id) : entryClassName(row);
    return {
      id: row.id,
      title: cls ? `${cls}: ${sessionTitle(row)}` : sessionTitle(row),
      start: toWall(row.starts_at),
      end: toWall(row.ends_at),
      color: row.status === "cancelled" ? "#94a3b8" : "var(--cobalt)",
      extendedProps: { module: "timetable", row },
    };
  });
  const general = list(data, "calendar_events")
    .filter(row => !row.batch_id || batchIds.has(String(row.batch_id)))
    .map(row => ({
      id: row.id,
      title: String(row.title),
      start: toWall(row.starts_at),
      end: toWall(row.ends_at),
      color: row.event_type === "holiday" ? "#bf3d54" : "#2563b1",
      extendedProps: { module: "calendar", row },
    }));
  const assessments = list(data, "assessments")
    .filter(row => assignmentIds.has(String(row.staff_assignment_id)))
    .map(row => ({
      id: row.id,
      title: String(row.title),
      start: String(row.assessment_on),
      allDay: true,
      color: "#167e63",
      extendedProps: { module: "assessment", row },
    }));
  const deadlines = list(data, "assignments")
    .filter(row => assignmentIds.has(String(row.staff_assignment_id)))
    .map(row => ({
      id: row.id,
      title: String(row.title) + " due",
      start: String(row.due_on),
      allDay: true,
      color: "#b36a10",
      extendedProps: { module: "assignment", row },
    }));
  const schoolExams = list(data, "school_exam_schedule")
    .filter(row => {
      if (!selectedClassOption) return true;
      if (selectedClassOption.value.startsWith("class:")) {
        return rowName(data, "classes", row.class_id) === selectedClassOption.label;
      }
      return String(row.class_id ?? "") === selectedClassOption.value;
    })
    .map(row => {
      const clsLabel = rowName(data, "classes", row.class_id);
      const timePart = typeof row.exam_time === "string" && row.exam_time.trim() ? row.exam_time.trim().slice(0, 5) : "";
      return {
        id: `school-exam-${row.id}`,
        title: `${String(row.subject_name)} Exam · ${String(row.school_name)}${clsLabel !== "—" ? ` (${clsLabel})` : ""}`,
        start: timePart ? `${String(row.exam_on)}T${timePart}:00` : String(row.exam_on),
        allDay: !timePart,
        color: "#7c3aed",
        backgroundColor: "#7c3aed",
        borderColor: "#6d28d9",
        textColor: "#ffffff",
        extendedProps: { module: "exam-schedule", row },
      };
    });

  const delayed = scoped.progress.filter(row => row.target_on && String(row.target_on) < today && Number(row.completion) < 100);
  function progressFor(id: unknown) {
    const planned = list(data, "syllabus_targets")
      .filter(r => r.staff_assignment_id === id && String(r.target_on) <= today)
      .sort((a, b) => String(b.target_on).localeCompare(String(a.target_on)))[0];
    const progress = syllabusProgress(
      data,
      scoped.progress.filter(r => r.staff_assignment_id === id),
      scoped.assignments.filter(r => r.id === id)
    );
    return { planned, progress };
  }
  const recommendations = [...Map.groupBy(delayed, row => row.staff_assignment_id)].slice(0, 6).map(([id, rows]) => {
    const allocation = scoped.assignments.find(item => item.id === id);
    const candidates = scoped.assignments.filter(item => {
      if (item.id === id || item.batch_id !== allocation?.batch_id || item.subject_id === allocation?.subject_id) return false;
      const status = progressFor(item.id);
      return status.planned && status.progress !== null && status.progress > Number(status.planned.target_completion);
    });
    const options = scoped.scheduled
      .filter(
        row =>
          row.status !== "cancelled" &&
          row.starts_at &&
          new Date(String(row.starts_at)) > new Date() &&
          candidates.some(item => item.id === row.staff_assignment_id)
      )
      .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
      .slice(0, 2);
    return { id, rows, options, ...progressFor(id) };
  });

  const weekDays = TIMETABLE_WORKING_DAYS.map((day, idx) => ({
    ...day,
    dateStr: addDaysYmd(weekMonday, idx),
  }));

  const slots = slotsForClass(selectedClassOption?.label);
  const weeklyEntries = new Map<string, Item[]>();
  for (const event of schedule) {
    if (!timetable || !weekDays.some(day => event.start.startsWith(day.dateStr))) continue;
    const row = event.extendedProps.row;
    const start = wallParts(row.starts_at, zone);
    if (!start) continue;
    const end = wallParts(row.ends_at, zone);
    if (!end) continue;
    const key = slotForWallMinutes(start.minutes, end.minutes, entryClassName(row));
    const group = start.dateStr + ":" + (key ?? "previous");
    const entries = weeklyEntries.get(group) ?? [];
    entries.push(row);
    weeklyEntries.set(group, entries);
  }

  return (
    <>
      <PageHeading
        title={timetable ? "Timetable" : "Academic calendar"}
        detail={
          timetable
            ? role === "staff" && teacherSubjects.length > 0
              ? `Your subjects · ${teacherSubjects.join(", ")} (${zone})`
              : `Select a class to view its available slots (${zone}).`
            : `Schedule and review academic activities in ${zone}.`
        }
      >
        {role === "admin" && (
          <>
            <button type="button" className="button button-secondary" onClick={() => setEditing({ module: "calendar" })}>
              Add calendar event
            </button>
            {!timetable && <button
              type="button"
              className="button button-primary"
              onClick={() =>
                setEditing({
                  module: "timetable",
                  defaults: selectedClassOption ? { class_id: selectedClassOption.value } : undefined,
                })
              }
            >
              <CalendarPlus size={17} /> {selectedClassOption ? `Schedule ${selectedClassOption.label}` : "Schedule class"}
            </button>}
          </>
        )}
      </PageHeading>

      <div className="section-tabs">
        <Link className={!timetable ? "selected" : ""} href={base + "/calendar"}>
          Calendar
        </Link>
        <Link className={timetable ? "selected" : ""} href={base + "/timetable"}>
          Timetable
        </Link>
      </div>

      <FilterBar
        data={data}
        filters={effectiveFilters}
        setFilters={setFilters}
        showClass={!timetable}
        dates={false}
        showStaff={role === "admin"}
      />
      {notice && <Notice type="success">{notice}</Notice>}

      {timetable && (
        <section className="panel padded-panel timetable-fixed-section" aria-label="Monday to Saturday fixed timetable">
          <div className="panel-head timetable-fixed-head">
            <div>
              <h2>
                Weekly Fixed Schedule (Monday – Saturday)
                {selectedClassOption ? ` · ${selectedClassOption.label}` : ""}
              </h2>
              <p>
                <Clock size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                {selectedClassOption?.gradeNumber ? slots.map(slot => slot.shortLabel.split(" · ")[1]).join(" · ") : "Classes 6–8 and 9–12 follow separate schedules."}
              </p>
            </div>
            <div className="timetable-week-nav">
              <button
                type="button"
                className="button button-secondary"
                aria-label="Previous week"
                onClick={() => setWeekMonday(prev => addDaysYmd(prev, -7))}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setWeekMonday(mondayOfWeek(today))}
              >
                {formatShortDate(weekMonday)} – {formatShortDate(addDaysYmd(weekMonday, 5))}
              </button>
              <button
                type="button"
                className="button button-secondary"
                aria-label="Next week"
                onClick={() => setWeekMonday(prev => addDaysYmd(prev, 7))}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          <div className="timetable-class-tabs" role="tablist" aria-label="Class timetable tabs">
            {classOptions.map(opt => {
              const isSelected = selectedClassOption?.value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={"timetable-class-tab " + (isSelected ? "active" : "")}
                  onClick={() => setFilters(prev => ({
                    ...prev, classId: opt.value, batchId: undefined, subjectId: undefined,
                  }))}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {role==="admin" && <p style={{marginBottom:12}}>
            Scheduling for <strong>{selectedClassOption?.label} · {filters.batchId ? String(list(data,"batches").find(b=>b.id===filters.batchId)?.name) : "All batches"}</strong>. Select a batch above to schedule it separately.
          </p>}
          <div className="timetable-fixed-grid">
            {weekDays.map(day => {
              const isToday = day.dateStr === today;
              return (
                <article key={day.dateStr} className={"timetable-day-card " + (isToday ? "is-today" : "")}>
                  <header className="timetable-day-head">
                    <strong>{day.name}</strong>
                    <span>{formatShortDate(day.dateStr)}</span>
                  </header>
                  <div className="timetable-day-slots">
                    {[...slots, { key: "previous", shortLabel: "Previous schedule" }].map(slot => {
                      const items = weeklyEntries.get(day.dateStr + ":" + slot.key) ?? [];
                      if (!("grades" in slot) && !items.length) return null;
                      return (
                        <div key={slot.key} className="timetable-slot-box">
                          <div className="timetable-slot-head">
                            <span>{slot.shortLabel}{!selectedClassOption?.gradeNumber && "grades" in slot ? ` · Classes ${slot.grades}` : ""}</span>
                            {role === "admin" && "grades" in slot && (
                              <button
                                type="button"
                                className="text-link timetable-slot-add"
                                aria-label={`Schedule ${day.name} ${slot.shortLabel}${selectedClassOption ? ` for ${selectedClassOption.label}` : ""}`}
                                onClick={() => setBooking({day:day.dateStr,slot})}
                              >
                                <Plus size={13} /> Add
                              </button>
                            )}
                          </div>
                          {items.length ? (
                            <div className="timetable-slot-items">
                              {items.map(item => {
                                const sParts = wallParts(item.starts_at, zone);
                                const eParts = wallParts(item.ends_at, zone);
                                const clsLabel = entryClassName(item);
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    className={"timetable-slot-entry " + (item.status === "cancelled" ? "is-cancelled" : "")}
                                    onClick={() => setSelection({ module: "timetable", entry: item })}
                                  >
                                    <strong>{sessionTitle(item)}</strong>
                                    <small>
                                      {sParts?.timeStr ?? ""}–{eParts?.timeStr ?? ""}
                                      {clsLabel ? ` · ${clsLabel}` : ""}
                                      {item.staff_assignment_id ? ` · ${rowName(data, "staff_assignments", item.staff_assignment_id)}` : item.batch_id ? " · "+rowName(data,"batches",item.batch_id) : " · All batches"}
                                    </small>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="timetable-slot-empty">Open slot</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel padded-panel">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center", marginBottom: 12, fontSize: ".78rem", color: "var(--muted)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 10, height: 10, borderRadius: 999, background: "var(--cobalt)", display: "inline-block" }} aria-hidden="true" />
            Class schedule
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 10, height: 10, borderRadius: 999, background: "#bf3d54", display: "inline-block" }} aria-hidden="true" />
            Holiday
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 10, height: 10, borderRadius: 999, background: "#167e63", display: "inline-block" }} aria-hidden="true" />
            Assessment
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 10, height: 10, borderRadius: 999, background: "#b36a10", display: "inline-block" }} aria-hidden="true" />
            Assignment due
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#5b21b6", fontWeight: 700, background: "#f3e8ff", border: "1px solid #d8b4fe", padding: "2px 9px", borderRadius: 999 }}>
            <i style={{ width: 10, height: 10, borderRadius: 999, background: "#7c3aed", display: "inline-block" }} aria-hidden="true" />
            School exam
          </span>
        </div>
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView={compactMobile ? "timeGridDay" : timetable ? "timeGridWeek" : "dayGridMonth"}
          initialDate={today}
          timeZone="UTC"
          firstDay={1}
          hiddenDays={timetable ? [0] : undefined}
          slotMinTime="05:00:00"
          slotMaxTime="21:00:00"
          businessHours={slots.map(slot => ({
            daysOfWeek: [1, 2, 3, 4, 5, 6],
            startTime: slot.startTime,
            endTime: slot.endTime,
          }))}
          nowIndicator
          headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay" }}
          buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day" }}
          height="auto"
          dayMaxEvents={compactMobile ? 2 : 3}
          events={timetable ? schedule : [...schedule, ...general, ...assessments, ...deadlines, ...schoolExams]}
          eventClick={event => {
            const { module, row } = event.event.extendedProps as { module: string; row: Item };
            setSelection({ module, entry: row });
          }}
        />
      </section>

      {(() => {
        const allEvents = (timetable ? schedule : [...schedule, ...general, ...assessments, ...deadlines, ...schoolExams])
          .slice()
          .sort((a, b) => String(a.start).localeCompare(String(b.start)))
          .slice(0, 12);
        return allEvents.length ? (
          <section className="panel padded-panel mobile-agenda-panel">
            <div className="panel-head">
              <div>
                <h2>Schedule agenda</h2>
                <p>Tap any event to inspect or edit full details.</p>
              </div>
            </div>
            <div className="mobile-agenda-list">
              {allEvents.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="mobile-agenda-item"
                  onClick={() => setSelection({ module: item.extendedProps.module, entry: item.extendedProps.row })}
                >
                  <i style={{ background: item.color }} aria-hidden="true" />
                  <div>
                    <strong>{item.title}</strong>
                    <small>{String(item.start).replace("T", " ").slice(0, 16)}</small>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null;
      })()}

      {!!recommendations.length && (
        <section className="panel padded-panel">
          <div className="panel-head">
            <div>
              <h2>
                <Lightbulb size={17} style={{ display: "inline", marginRight: 5 }} />
                Timetable recommendations
              </h2>
              <p>Review additional eligible teaching time for overdue syllabus topics.</p>
            </div>
          </div>
          {recommendations.map(({ id, rows, planned, progress, options }) => (
            <div key={String(id)}>
              <strong>{rowName(data, "staff_assignments", id)}</strong>
              <p>
                {rows.length} overdue {rows.length === 1 ? "item" : "items"}. Weighted progress {progress ?? "—"}%.{" "}
                {planned ? "Target " + planned.target_completion + "% as of " + planned.target_on + "." : ""} Review upcoming periods and confirm any schedule change.
              </p>
              {options.map(row => (
                <p key={row.id}>
                  <button className="text-link" onClick={() => setSelection({ module: "timetable", entry: row })}>
                    {String(row.title)} · {academicDateTime(row.starts_at, zone)}
                  </button>{" "}
                  · Another subject in this batch is ahead of target.
                </p>
              ))}
            </div>
          ))}
        </section>
      )}

      {selection &&
        (() => {
          const entry = selection.entry;
          const isSchoolExam = selection.module === "exam-schedule";
          const clsLabel = entryClassName(entry);
          const modalTitle = isSchoolExam
            ? `${String(entry.subject_name ?? "Subject")} exam`
            : String(entry.title ?? "");
          return (
            <Modal title={modalTitle} close={() => setSelection(null)}>
              <div className="record-form">
                {clsLabel && (
                  <p>
                    <strong>{clsLabel}</strong>
                  </p>
                )}
                {isSchoolExam ? (
                  <>
                    <p>
                      {String(entry.school_name ?? "")}
                    </p>
                    <p>
                      {String(entry.exam_on ?? "")}
                      {typeof entry.exam_time === "string" && entry.exam_time ? ` · ${entry.exam_time.slice(0, 5)}` : ""}
                    </p>
                    <Status value="school_exam" />
                  </>
                ) : (
                  <>
                    <p>
                      {entry.staff_assignment_id
                        ? rowName(data, "staff_assignments", entry.staff_assignment_id)
                        : entry.event_type
                          ? String(entry.event_type)
                          : entry.batch_id ? rowName(data,"batches",entry.batch_id) : "All batches"}
                    </p>
                    <p>{String(entry.starts_at ?? entry.assessment_on ?? entry.due_on ?? "")}</p>
                    {entry.status != null && <Status value={entry.status} />}
                  </>
                )}
                <div className="form-actions">
                  <button type="button" className="button button-secondary" onClick={() => setSelection(null)}>
                    Close
                  </button>
                  {role === "admin" && ["timetable", "calendar"].includes(selection.module) && (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        setEditing({ module: selection.module, entry });
                        setSelection(null);
                      }}
                    >
                      Edit event
                    </button>
                  )}
                </div>
              </div>
            </Modal>
          );
        })()}

      {booking && selectedClassOption && <WeeklySlotForm data={data} group={selectedClassOption}
        batchId={filters.batchId ?? null} day={booking.day} slot={booking.slot} run={run}
        close={()=>setBooking(null)} saved={()=>{
          setBooking(null);
          setFilters(prev=>({...prev,subjectId:undefined,staffId:undefined}));
          setNotice("Weekly timetable saved.");
        }} />}
      {editing && (
        <Modal
          title={editing.entry ? "Edit event" : editing.module === "timetable" ? "Schedule class" : "Add calendar event"}
          close={() => setEditing(null)}
        >
          <RecordForm
            module={editing.module}
            entry={editing.entry}
            defaults={editing.defaults}
            data={data}
            run={run}
            cancel={() => setEditing(null)}
            onDone={() => {
              setEditing(null);
              setNotice("Calendar updated.");
            }}
          />
        </Modal>
      )}
    </>
  );
}
