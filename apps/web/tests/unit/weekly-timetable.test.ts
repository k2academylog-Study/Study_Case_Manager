import { expect, it } from "vitest";
import { demoData } from "../../lib/demo";
import { applyDemo } from "../../lib/demo-command";
import { scope } from "../../lib/metrics";
import { filterTimetableEntriesForStaff, weeklyEndDate } from "../../lib/timetable-slots";

function fixture() {
  const data = demoData("2026-12-14");
  data.academic_years[0].ends_on = "2027-01-04";
  data.timetable_entries = [];
  data.calendar_events = [{
    id: "holiday", event_type: "holiday", batch_id: data.batches[0].id,
    starts_at: "2026-12-21T05:00:00+05:30", ends_at: "2026-12-21T08:00:00+05:30",
  }];
  const command = {
    operation: "weekly-slot", slot: "morning", day: "2026-12-14",
    classId: data.classes[0].id, batchId: data.batches[0].id, subjectId: data.subjects[0].id,
  } as const;
  return { data, command };
}

it("repeats through the final Monday, skips only the affected batch's holiday and matches the teacher", () => {
  const { data, command } = fixture();
  const first = applyDemo(data, command);
  expect(first.timetable_entries.map(row => row.starts_at)).toEqual([
    "2026-12-14T00:30:00.000Z","2026-12-28T00:30:00.000Z","2027-01-04T00:30:00.000Z",
  ]);
  expect(new Set(first.timetable_entries.map(row => row.recurrence_id)).size).toBe(1);
  const other = data.batches[1].id;
  const both = applyDemo(first, { ...command, batchId: other, subjectId: data.subjects[2].id });
  expect(scope(both, { batchId: other }).scheduled).toHaveLength(4);
  expect(filterTimetableEntriesForStaff(both, data.staff[0].id)).toHaveLength(3);
  expect(() => applyDemo(both, command)).toThrow(/already booked/);
  expect(() => applyDemo(both, {...command, batchId: null})).toThrow(/already booked/);
});

it("shows class-wide slots in both batches and rejects invalid classes and dates", () => {
  const {data, command} = fixture();
  const result = applyDemo(data, {...command, batchId:null});
  for (const batch of data.batches.slice(0,2)) {
    expect(scope(result,{batchId:batch.id}).scheduled).toHaveLength(3);
  }
  expect(() => applyDemo(data, {...command, slot:"early_morning"})).toThrow();
  expect(() => applyDemo(data, {...command, batchId:data.batches[2].id})).toThrow();
  expect(() => applyDemo(data, {...command, day:"2027-01-11"})).toThrow();
  expect(weeklyEndDate(data,"2027-01-11",null)).toBe("2028-01-03");
});
