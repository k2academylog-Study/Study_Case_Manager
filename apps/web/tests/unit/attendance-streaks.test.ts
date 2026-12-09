import { describe, expect, it } from "vitest";
import {
  computeAttendanceStreaks,
  formatAbsenceAlert,
  getStudentAbsenceAlerts,
  type AbsenceEventRecord,
} from "../../lib/attendance-streaks";
import type { Data } from "../../lib/catalog";

const DEFAULT_RULES = { threshold: 3, excludeExcused: true, latePresent: true };

describe("Consecutive 3-class absence alerts (cross-subject & per-subject)", () => {
  it("flags student absent across 3 consecutive classes in different subjects (Tamil -> English -> Maths) for Science staff", () => {
    const events: AbsenceEventRecord[] = [
      { studentId: "stu-1", sessionId: "s1", date: "2026-12-06", sortTs: "09:00", subjectId: "sub-tamil", subjectName: "Tamil", status: "absent" },
      { studentId: "stu-1", sessionId: "s2", date: "2026-12-07", sortTs: "09:00", subjectId: "sub-eng", subjectName: "English", status: "absent" },
      { studentId: "stu-1", sessionId: "s3", date: "2026-12-08", sortTs: "09:00", subjectId: "sub-math", subjectName: "Maths", status: "absent" },
    ];

    const alerts = computeAttendanceStreaks(events, DEFAULT_RULES);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].studentId).toBe("stu-1");
    expect(alerts[0].crossSubjectCount).toBe(3);
    expect(alerts[0].crossSubjectNames).toEqual(["Tamil", "English", "Maths"]);
    expect(alerts[0].subjectStreaks).toEqual([]);

    const formattedForScience = formatAbsenceAlert(alerts[0], "sub-sci");
    expect(formattedForScience.badge).toContain("3 continuous absent");
    expect(formattedForScience.badge).toContain("Tamil, English, Maths");
    expect(formattedForScience.title).toContain("Tamil (2026-12-06) -> English (2026-12-07) -> Maths (2026-12-08)");
  });

  it("clears the alert once the student attends the next class", () => {
    const events: AbsenceEventRecord[] = [
      { studentId: "stu-1", sessionId: "s1", date: "2026-12-06", sortTs: "09:00", subjectId: "sub-tamil", subjectName: "Tamil", status: "absent" },
      { studentId: "stu-1", sessionId: "s2", date: "2026-12-07", sortTs: "09:00", subjectId: "sub-eng", subjectName: "English", status: "absent" },
      { studentId: "stu-1", sessionId: "s3", date: "2026-12-08", sortTs: "09:00", subjectId: "sub-math", subjectName: "Maths", status: "absent" },
      { studentId: "stu-1", sessionId: "s4", date: "2026-12-09", sortTs: "09:00", subjectId: "sub-sci", subjectName: "Science", status: "present" },
    ];

    expect(computeAttendanceStreaks(events, DEFAULT_RULES)).toEqual([]);
  });

  it("flags 3 consecutive absences in a particular subject even when attending other subjects in between", () => {
    const events: AbsenceEventRecord[] = [
      { studentId: "stu-2", sessionId: "m1", date: "2026-12-01", sortTs: "10:00", subjectId: "sub-math", subjectName: "Maths", status: "absent" },
      { studentId: "stu-2", sessionId: "t1", date: "2026-12-02", sortTs: "09:00", subjectId: "sub-tamil", subjectName: "Tamil", status: "present" },
      { studentId: "stu-2", sessionId: "m2", date: "2026-12-03", sortTs: "10:00", subjectId: "sub-math", subjectName: "Maths", status: "absent" },
      { studentId: "stu-2", sessionId: "e1", date: "2026-12-04", sortTs: "09:00", subjectId: "sub-eng", subjectName: "English", status: "present" },
      { studentId: "stu-2", sessionId: "m3", date: "2026-12-05", sortTs: "10:00", subjectId: "sub-math", subjectName: "Maths", status: "absent" },
    ];

    const alerts = computeAttendanceStreaks(events, DEFAULT_RULES);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].crossSubjectCount).toBe(1);
    expect(alerts[0].subjectStreaks).toEqual([
      {
        subjectId: "sub-math",
        subjectName: "Maths",
        count: 3,
        dates: ["2026-12-01", "2026-12-03", "2026-12-05"],
      },
    ]);

    const formatted = formatAbsenceAlert(alerts[0], "sub-math");
    expect(formatted.badge).toBe("3 Maths absent");
    expect(formatted.title).toContain("3 consecutive Maths classes");
  });

  it("uses server-precomputed attendance_streaks when staff RLS hides other subjects, and falls back to client computation in demo mode", () => {
    const staffScopedWithServerAlerts: Data = {
      attendance_records: [],
      class_sessions: [],
      attendance_streaks: [
        {
          id: "stu-7a",
          studentId: "stu-7a",
          threshold: 3,
          crossSubjectCount: 3,
          crossSubjectNames: ["Tamil", "English", "Maths"],
          crossSubjectDates: ["2026-12-06", "2026-12-07", "2026-12-08"],
          subjectStreaks: [],
        },
      ],
    };
    const staffMap = getStudentAbsenceAlerts(staffScopedWithServerAlerts);
    expect(staffMap.get("stu-7a")?.crossSubjectCount).toBe(3);

    const demoData: Data = {
      institution_settings: [{ id: "set-1", consecutive_absences: 3 }],
      subjects: [
        { id: "s-t", name: "Tamil" },
        { id: "s-e", name: "English" },
        { id: "s-m", name: "Maths" },
      ],
      staff_assignments: [
        { id: "a-t", subject_id: "s-t" },
        { id: "a-e", subject_id: "s-e" },
        { id: "a-m", subject_id: "s-m" },
      ],
      class_sessions: [
        { id: "cs-1", staff_assignment_id: "a-t", date: "2026-12-06", status: "completed" },
        { id: "cs-2", staff_assignment_id: "a-e", date: "2026-12-07", status: "completed" },
        { id: "cs-3", staff_assignment_id: "a-m", date: "2026-12-08", status: "completed" },
      ],
      attendance_records: [
        { id: "ar-1", session_id: "cs-1", student_id: "stu-demo", status: "absent" },
        { id: "ar-2", session_id: "cs-2", student_id: "stu-demo", status: "absent" },
        { id: "ar-3", session_id: "cs-3", student_id: "stu-demo", status: "absent" },
      ],
    };
    const demoMap = getStudentAbsenceAlerts(demoData);
    expect(demoMap.get("stu-demo")?.crossSubjectNames).toEqual(["Tamil", "English", "Maths"]);
  });
});
