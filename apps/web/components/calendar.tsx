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
  TIMETABLE_FIXED_SLOTS,
  TIMETABLE_WORKING_DAYS,
  addDaysYmd,
  filterTimetableEntriesForStaff,
  mondayOfWeek,
  slotForWallMinutes,
  teacherSubjectScope,
  timetableClassOptions,
  wallParts,
  type FixedTimetableSlotKey,
} from "@/lib/timetable-slots";
import { FilterBar } from "./dashboard";
import { Modal, RecordForm, type RunCommand } from "./records";
import { Notice, PageHeading, Status } from "./ui";

function formatShortDate(ymd: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(ymd + "T12:00:00Z")
  );
}

export function CalendarPage({
  data,
  role,
  base,
  timetable,
  run,
}: {
  data: Data;
  role: Role;
  base: string;
  timetable: boolean;
  run: RunCommand;
}) {
  const zone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const today = dateKey(new Date(), zone);
  const [filters, setFilters] = useState<Filters>({});
  const [virtualClass, setVirtualClass] = useState("");
  const [editing, setEditing] = useState<{ module: string; entry?: Item; defaults?: Record<string, unknown> } | null>(null);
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
  const selectedClassOption = filters.classId
    ? classOptions.find(opt => opt.existingId === filters.classId || opt.value === filters.classId)
    : virtualClass
      ? classOptions.find(opt => opt.value === virtualClass || `class:${opt.label}` === virtualClass)
      : undefined;
  const effectiveFilters: Filters =
    selectedClassOption?.existingId && !filters.classId
      ? { ...filters, classId: selectedClassOption.existingId }
      : filters;
  const scoped = scope(data, effectiveFilters);
  const currentStaffId = role === "staff" ? (list(data, "staff")[0]?.id ?? null) : null;
  const teacherSubjects =
    role === "staff" && currentStaffId ? teacherSubjectScope(data, currentStaffId).displayNames : [];
  const roleScopedScheduled =
    role === "staff" && currentStaffId
      ? filterTimetableEntriesForStaff(data, currentStaffId, scoped.scheduled)
      : scoped.scheduled;
  const displayedScheduled =
    virtualClass && selectedClassOption && !selectedClassOption.existingId ? [] : roleScopedScheduled;
  const assignmentIds = new Set(scoped.assignments.map(row => row.id));
  const batchIds = new Set(scoped.batches.map(row => row.id));
  const toWall = (input: unknown) => {
    const value = new Date(String(input));
    return (
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "short",
        hourCycle: "h23",
      })
        .format(value)
        .replace(" ", "T") + ":00Z"
    );
  };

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

  const schedule = displayedScheduled.map(row => {
    const cls = entryClassName(row);
    return {
      id: row.id,
      title: cls ? `${cls}: ${String(row.title)}` : String(row.title),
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

  function slotEntries(dateStr: string, slotKey: FixedTimetableSlotKey) {
    return displayedScheduled
      .filter(row => {
        const s = wallParts(row.starts_at, zone);
        const e = wallParts(row.ends_at, zone);
        if (!s || s.dateStr !== dateStr) return false;
        const resolved = slotForWallMinutes(s.minutes, e?.minutes);
        return resolved === slotKey;
      })
      .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  }

  return (
    <>
      <PageHeading
        title={timetable ? "Timetable" : "Academic calendar"}
        detail={
          timetable
            ? role === "staff" && teacherSubjects.length > 0
              ? `Your ${teacherSubjects.join(", ")} timetable: Monday – Saturday · Morning 6:00–8:00 AM · Evening 6:00–8:00 PM & 7:00–9:00 PM (${zone}).`
              : `Fixed coaching schedule: Monday – Saturday · Morning 6:00–8:00 AM · Evening 6:00–8:00 PM & 7:00–9:00 PM (${zone}).`
            : `Schedule and review academic activities in ${zone}.`
        }
      >
        {role === "admin" && (
          <>
            <button type="button" className="button button-secondary" onClick={() => setEditing({ module: "calendar" })}>
              Add calendar event
            </button>
            <button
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
            </button>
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
        setFilters={next => {
          setVirtualClass("");
          setFilters(next);
        }}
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
                Morning: <strong>6:00–8:00 AM</strong> · Evening Slots: <strong>6:00–8:00 PM</strong> &amp;{" "}
                <strong>7:00–9:00 PM</strong>
                {role === "staff" && teacherSubjects.length > 0 ? ` · ${teacherSubjects.join(", ")} classes only` : ""}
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
            <button
              type="button"
              role="tab"
              aria-selected={!selectedClassOption}
              className={"timetable-class-tab " + (!selectedClassOption ? "active" : "")}
              onClick={() => {
                setVirtualClass("");
                setFilters(prev => ({ ...prev, classId: undefined, batchId: undefined }));
              }}
            >
              All Classes
            </button>
            {classOptions.map(opt => {
              const isSelected = selectedClassOption?.value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={"timetable-class-tab " + (isSelected ? "active" : "")}
                  onClick={() => {
                    if (opt.existingId) {
                      setVirtualClass("");
                      setFilters(prev => ({ ...prev, classId: opt.existingId!, batchId: undefined }));
                    } else {
                      setFilters(prev => ({ ...prev, classId: undefined, batchId: undefined }));
                      setVirtualClass(opt.value);
                    }
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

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
                    {TIMETABLE_FIXED_SLOTS.map(slot => {
                      const items = slotEntries(day.dateStr, slot.key);
                      return (
                        <div key={slot.key} className="timetable-slot-box">
                          <div className="timetable-slot-head">
                            <span>{slot.shortLabel}</span>
                            {role === "admin" && (
                              <button
                                type="button"
                                className="text-link timetable-slot-add"
                                aria-label={`Schedule ${day.name} ${slot.shortLabel}${selectedClassOption ? ` for ${selectedClassOption.label}` : ""}`}
                                onClick={() =>
                                  setEditing({
                                    module: "timetable",
                                    defaults: {
                                      ...(selectedClassOption ? { class_id: selectedClassOption.value } : {}),
                                      starts_at: `${day.dateStr}T${slot.startTime}`,
                                      ends_at: `${day.dateStr}T${slot.endTime}`,
                                    },
                                  })
                                }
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
                                    <strong>{String(item.title)}</strong>
                                    <small>
                                      {sParts?.timeStr ?? ""}–{eParts?.timeStr ?? ""}
                                      {clsLabel ? ` · ${clsLabel}` : ""}
                                      {item.staff_assignment_id ? ` · ${rowName(data, "staff_assignments", item.staff_assignment_id)}` : " · General / Unassigned"}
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
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView={compactMobile ? "timeGridDay" : timetable ? "timeGridWeek" : "dayGridMonth"}
          initialDate={today}
          timeZone="UTC"
          firstDay={1}
          hiddenDays={timetable ? [0] : undefined}
          slotMinTime="06:00:00"
          slotMaxTime="21:00:00"
          businessHours={TIMETABLE_FIXED_SLOTS.map(slot => ({
            daysOfWeek: [1, 2, 3, 4, 5, 6],
            startTime: slot.startTime,
            endTime: slot.endTime,
          }))}
          nowIndicator
          headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,timeGridDay" }}
          buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day" }}
          height="auto"
          dayMaxEvents={compactMobile ? 2 : 3}
          events={timetable ? schedule : [...schedule, ...general, ...assessments, ...deadlines]}
          eventClick={event => {
            const { module, row } = event.event.extendedProps as { module: string; row: Item };
            setSelection({ module, entry: row });
          }}
        />
      </section>

      {(() => {
        const allEvents = (timetable ? schedule : [...schedule, ...general, ...assessments, ...deadlines])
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
          const clsLabel = entryClassName(entry);
          return (
            <Modal title={String(entry.title)} close={() => setSelection(null)}>
              <div className="record-form">
                {clsLabel && (
                  <p>
                    <strong>{clsLabel}</strong>
                  </p>
                )}
                <p>
                  {entry.staff_assignment_id
                    ? rowName(data, "staff_assignments", entry.staff_assignment_id)
                    : entry.event_type
                      ? String(entry.event_type)
                      : "General / Unassigned class"}
                </p>
                <p>{String(entry.starts_at ?? entry.assessment_on ?? entry.due_on ?? "")}</p>
                {entry.status != null && <Status value={entry.status} />}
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
