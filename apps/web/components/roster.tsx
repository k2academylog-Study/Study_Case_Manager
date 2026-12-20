"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ClipboardCheck, Clock, Edit3, Search, Sparkles, Upload, X, Calendar, FileCheck, CheckSquare, Square, AlertCircle, BookOpen, User, Users, ChevronDown, ChevronRight, Trash2, Zap, Eye, RotateCcw, CheckCircle2, XCircle, AlertTriangle, Filter, Presentation, HelpCircle, FileText, BookMarked, ClipboardList, Layers } from "lucide-react";
import { label, list, rowName, type Data, type Item, type Role } from "@/lib/catalog";
import { attendanceStatuses, attentiveness, participation, scoreStatuses, understanding, workStatuses } from "@/lib/command";
import {
  countSubmittedAssignmentsByStudent,
  eligibleAssignmentStudentIdSet,
  isSubmittedAssignmentStatus as isSubmittedAssignment,
  parseAssignmentMeta,
  selectAttendanceAssignments,
  type AssignmentType,
} from "@/lib/attendance-assignments";
import { dateKey, relativeDate } from "@/lib/metrics";
import { classRoster } from "@/lib/class-rosters";
import { formatAbsenceAlert, getStudentAbsenceAlerts } from "@/lib/attendance-streaks";
import {
  attendanceClassType,
  attendanceRemarks,
  CLASS_TYPE_OPTIONS,
  formatClassTypeSummary,
  formatPracticeModeSummary,
  practiceActivitiesForClass,
  type ChapterPractice,
  type ClassType,
  type PracticeActivity,
} from "@/lib/practice-mode";
import { chaptersForPractice, indexPracticeSessionChapters, recordedChapterPractice } from "@/lib/practice-coverage";
import { resolveStaffSubjectScope } from "@/lib/staff-subjects";
import { deriveChapterStatus, deriveTopicStatus, findAttendanceSession, matchesSyllabusSubject, resolveBatchSubjectPriorProgress } from "@/lib/syllabus-attendance";
import { readSpreadsheet } from "@/lib/spreadsheet";
import { ScmSessionRequiredError } from "@/lib/scm-browser";
import { AbsentListPanel } from "./absent-list";
import { localTime, Modal, RecordTable, type RunCommand } from "./records";
import { Empty, Notice, PageHeading } from "./ui";
import { RecordFile } from "./record-file";

export function eligibleRoster(data: Data, assignmentOrBatchId: unknown, day?: string) {
  if (!assignmentOrBatchId) return [];
  const asgn = list(data, "staff_assignments").find(r => r.id === assignmentOrBatchId);
  const batch = asgn ? asgn.batch_id : assignmentOrBatchId;
  const eligible = new Set(list(data, "student_enrollments").filter(r => r.batch_id === batch && (!day || String(r.starts_on) <= day) && (!r.ends_on || !day || String(r.ends_on) >= day)).map(r => r.student_id));
  return list(data, "students").filter(row => row.active !== false && (row.batch_id === batch || eligible.has(row.id))).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
function KindSelect({ value, onChange, options, name, blank = "Select" }: { value?: string; onChange: (value: string) => void; options: readonly string[]; name: string; blank?: string }) {
  return <select aria-label={name} value={value ?? ""} onChange={e => onChange(e.target.value)}><option value="">{blank}</option>{options.map(v => <option value={v} key={v}>{label(v)}</option>)}</select>;
}

function addMinutesToTime(time24: string, mins: number) {
  if (!time24) return "";
  const parts = time24.split(":").map(Number);
  const h = parts[0] ?? 0, m = parts[1] ?? 0;
  const total = ((h * 60 + m + mins) % 1440 + 1440) % 1440;
  const newH = Math.floor(total / 60);
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

function minutesBetweenTimes(start: string, end: string) {
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  return ((endHour * 60 + endMinute - startHour * 60 - startMinute) % 1440 + 1440) % 1440;
}

export function AttendanceEditor({
  data,
  entry,
  run,
  close,
  role = "staff",
  staffId = null,
  userName = ""
}: {
  data: Data;
  entry?: Item;
  run: RunCommand;
  close: () => void;
  role?: Role;
  staffId?: string | null;
  userName?: string;
}) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const todaysDate = dateKey(new Date(), timezone);
  const isAdmin = role === "admin";
  const allStaff = useMemo(() => list(data, "staff").filter(s => s.active !== false), [data]);

  // Initial staff assignment and teacher
  const initialAssignmentId = String(entry?.staff_assignment_id ?? "");
  const initialAssignment = useMemo(() => list(data, "staff_assignments").find(a => a.id === initialAssignmentId), [data, initialAssignmentId]);
  const initialTeacherId = useMemo(() => {
    if (initialAssignment?.staff_id) return String(initialAssignment.staff_id);
    if (entry?.staff_id) return String(entry.staff_id);
    if (staffId) return staffId;
    return allStaff[0]?.id ?? "";
  }, [initialAssignment, entry?.staff_id, staffId, allStaff]);

  const [selectedStaffId, setSelectedStaffId] = useState<string>(initialTeacherId);
  const currentStaff = useMemo(() => {
    return allStaff.find(s => s.id === selectedStaffId) ?? (staffId ? allStaff.find(s => s.id === staffId) : allStaff[0]);
  }, [allStaff, selectedStaffId, staffId]);

  // Subjects handled by the current staff member (from staff.handled_subjects and staff_assignments)
  const subjectScope = useMemo(
    () => resolveStaffSubjectScope(data, currentStaff?.id),
    [currentStaff?.id, data]
  );

  const handledSubjects = useMemo(() => {
    if (subjectScope.handledSubjects.length > 0) return subjectScope.handledSubjects;
    return list(data, "subjects")
      .filter(s => String(s.name ?? "").trim())
      .map(s => ({ id: s.id, name: String(s.name).trim() }))
      .sort((a, b) => {
        const aGen = a.name.toLowerCase() === "general";
        const bGen = b.name.toLowerCase() === "general";
        if (aGen !== bGen) return aGen ? 1 : -1;
        return a.name.localeCompare(b.name);
      });
  }, [subjectScope.handledSubjects, data]);

  // Other catalog subjects outside allocated list
  const otherSubjects = useMemo(() => {
    if (subjectScope.handledSubjects.length > 0) return subjectScope.otherSubjects;
    return [];
  }, [subjectScope]);

  const initialSubjectId = useMemo(() => {
    if (initialAssignment?.subject_id) return String(initialAssignment.subject_id);
    if (entry?.subject_id) return String(entry.subject_id);
    const nonGeneral = handledSubjects.find(s => s.name.toLowerCase() !== "general");
    return nonGeneral?.id ?? handledSubjects[0]?.id ?? list(data, "subjects")[0]?.id ?? "";
  }, [entry, initialAssignment, handledSubjects, data]);

  const [selectedSubject, setSelectedSubject] = useState(initialSubjectId);

  useEffect(() => {
    if (!entry && handledSubjects.length > 0) {
      const isValid = handledSubjects.some(s => s.id === selectedSubject) || otherSubjects.some(s => s.id === selectedSubject);
      if (!isValid) {
        setSelectedSubject(handledSubjects[0].id);
      }
    }
  }, [entry, handledSubjects, otherSubjects, selectedSubject]);

  // Active assignments for this teacher and subject to cascade to respective classes and batches
  const selectedSubjectObj = useMemo(() => {
    return handledSubjects.find(s => s.id === selectedSubject) || list(data, "subjects").find(s => s.id === selectedSubject);
  }, [handledSubjects, selectedSubject, data]);

  const teacherAssignmentsForSubject = useMemo(() => {
    if (!currentStaff) return [];
    return list(data, "staff_assignments").filter(a =>
      a.staff_id === currentStaff.id && a.active !== false
      && (!selectedSubject || matchesSyllabusSubject(data, selectedSubject, a.subject_id))
    );
  }, [currentStaff, selectedSubject, data]);

  const assignedBatchIds = useMemo(() => {
    return new Set(teacherAssignmentsForSubject.map(a => a.batch_id).filter(Boolean));
  }, [teacherAssignmentsForSubject]);

  const assignedClassIds = useMemo(() => {
    const allBatches = list(data, "batches");
    return new Set(
      allBatches.filter(b => assignedBatchIds.has(b.id)).map(b => b.class_id).filter(Boolean)
    );
  }, [assignedBatchIds, data]);

  const initialBatchId = String(initialAssignment?.batch_id ?? entry?.batch_id ?? "");
  const initialBatch = list(data, "batches").find(b => b.id === initialBatchId);
  const initialClassId = String(initialBatch?.class_id ?? list(data, "classes")[0]?.id ?? "");

  const [selectedClass, setSelectedClass] = useState(initialClassId);
  const classManuallySelected = useRef(Boolean(entry));
  const [selectedBatch, setSelectedBatch] = useState(() => {
    if (entry?.batch_id) return String(entry.batch_id);
    const batchesForClass = list(data, "batches").filter(b => !initialClassId || b.class_id === initialClassId);
    const namedForClass = batchesForClass.filter(b => !b.is_class_roster);
    if (initialBatchId && (!namedForClass.length || (initialBatch && !initialBatch.is_class_roster))) {
      return initialBatchId;
    }
    if (namedForClass.length > 0) return "";
    return batchesForClass[0]?.id ?? "";
  });
  const [day, setDay] = useState(String(entry?.date ?? todaysDate));
  const [duration, setDuration] = useState<number>(Number(entry?.duration_minutes ?? 45));
  const [classType, setClassType] = useState<ClassType | "">(() => attendanceClassType(entry));
  const isRevision = classType === "revision";

  // Handler when subject is switched -> auto-select respective class and batch
  const handleSubjectChange = (newSubjectId: string, teacherId = currentStaff?.id) => {
    setSelectedSubject(newSubjectId);

    const subAsgns = list(data, "staff_assignments").filter(a =>
      Boolean(teacherId && a.staff_id === teacherId && a.active !== false
        && (!newSubjectId || matchesSyllabusSubject(data, newSubjectId, a.subject_id)))
    );

    const newAssignedBatchIds = new Set(subAsgns.map(a => a.batch_id).filter(Boolean));
    const newAssignedClassIds = new Set(list(data, "batches").filter(b => newAssignedBatchIds.has(b.id)).map(b => b.class_id).filter(Boolean));

    if (!classManuallySelected.current && newAssignedClassIds.size > 0) {
      if (!newAssignedClassIds.has(selectedClass)) {
        const firstAssignedClass = list(data, "classes").find(c => newAssignedClassIds.has(c.id))?.id;
        if (firstAssignedClass) {
          setSelectedClass(firstAssignedClass);
          const batchesOfClass = list(data, "batches").filter(b => b.class_id === firstAssignedClass);
          const namedOfClass = batchesOfClass.filter(b => !b.is_class_roster);
          const firstAssignedBatch = (namedOfClass.length ? namedOfClass : batchesOfClass)
            .find(b => newAssignedBatchIds.has(b.id))?.id;
          if (firstAssignedBatch) {
            setSelectedBatch(firstAssignedBatch);
          } else {
            setSelectedBatch(namedOfClass.length > 0 ? "" : (batchesOfClass[0]?.id ?? ""));
          }
        }
      } else {
        const batchesOfClass = list(data, "batches").filter(b => b.class_id === selectedClass);
        const namedOfClass = batchesOfClass.filter(b => !b.is_class_roster);
        const assignedBatchInClass = (namedOfClass.length ? namedOfClass : batchesOfClass)
          .find(b => newAssignedBatchIds.has(b.id))?.id;
        if (assignedBatchInClass && !newAssignedBatchIds.has(selectedBatch)) {
          setSelectedBatch(assignedBatchInClass);
        }
      }
    }
  };

  // Handler when admin switches staff member
  const handleStaffChange = (newStaffId: string) => {
    setSelectedStaffId(newStaffId);
    const newStaff = allStaff.find(s => s.id === newStaffId);
    const newStaffRaw = String(newStaff?.handled_subjects ?? "");
    const newStaffHandled = newStaffRaw.split(",").map(s => s.trim()).filter(Boolean);
    const catalogSubjects = list(data, "subjects");
    const matched = catalogSubjects.find(s => newStaffHandled.some(h => h.toLowerCase() === String(s.name).toLowerCase()));
    if (matched) {
      handleSubjectChange(matched.id, newStaffId);
    } else if (newStaffHandled.length > 0) {
      handleSubjectChange("name:" + newStaffHandled[0], newStaffId);
    }
  };

  // Sorted classes (assigned classes for this subject appear first)
  const sortedClasses = useMemo(() => {
    const allClasses = list(data, "classes");
    if (assignedClassIds.size === 0) return allClasses;
    return [...allClasses].sort((a, b) => {
      const aAssigned = assignedClassIds.has(a.id);
      const bAssigned = assignedClassIds.has(b.id);
      if (aAssigned && !bAssigned) return -1;
      if (!aAssigned && bAssigned) return 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [assignedClassIds, data]);

  const classBatches = list(data, "batches").filter(b => !selectedClass || b.class_id === selectedClass);

  // Sorted batches (assigned batches for this subject appear first)
  const sortedBatches = useMemo(() => {
    if (assignedBatchIds.size === 0) return classBatches;
    return [...classBatches].sort((a, b) => {
      const aAssigned = assignedBatchIds.has(a.id);
      const bAssigned = assignedBatchIds.has(b.id);
      if (aAssigned && !bAssigned) return -1;
      if (!aAssigned && bAssigned) return 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [classBatches, assignedBatchIds]);

  const namedClassBatches = useMemo(() => sortedBatches.filter(b => !b.is_class_roster), [sortedBatches]);
  const hasNamedBatches = namedClassBatches.length > 0;
  const attendanceBatches = useMemo(() => {
    if (!hasNamedBatches) return sortedBatches;
    if (entry && entry.batch_id && !namedClassBatches.some(b => b.id === entry.batch_id)) {
      return sortedBatches.filter(b => !b.is_class_roster || b.id === entry.batch_id);
    }
    return namedClassBatches;
  }, [entry, hasNamedBatches, namedClassBatches, sortedBatches]);

  // Initial selection of assigned class if not set (never override an explicit manual pick)
  useEffect(() => {
    if (!entry && !classManuallySelected.current && assignedClassIds.size > 0 && (!selectedClass || !assignedClassIds.has(selectedClass))) {
      const firstClass = sortedClasses.find(c => assignedClassIds.has(c.id))?.id;
      if (firstClass) {
        setSelectedClass(firstClass);
        const batchesOfClass = list(data, "batches").filter(b => b.class_id === firstClass);
        const namedOfClass = batchesOfClass.filter(b => !b.is_class_roster);
        const firstBatch = (namedOfClass.length ? namedOfClass : batchesOfClass).find(b => assignedBatchIds.has(b.id))?.id
          ?? (namedOfClass.length ? "" : (batchesOfClass[0]?.id ?? ""));
        setSelectedBatch(firstBatch);
      }
    }
  }, [entry, assignedClassIds, assignedBatchIds]);

  // Keep selectedBatch synced cleanly when class changes or batches load
  useEffect(() => {
    if (!selectedClass) return;
    if (hasNamedBatches) {
      const valid = attendanceBatches.some(b => b.id === selectedBatch);
      if (selectedBatch && !valid) {
        const assigned = !classManuallySelected.current
          ? namedClassBatches.find(b => assignedBatchIds.has(b.id))
          : undefined;
        setSelectedBatch(assigned ? assigned.id : "");
      }
    } else {
      const valid = classBatches.some(b => b.id === selectedBatch);
      if (!valid) {
        setSelectedBatch(classBatches[0]?.id ?? "");
      }
    }
  }, [selectedClass, data, assignedBatchIds, selectedBatch, hasNamedBatches, attendanceBatches, namedClassBatches, classBatches]);

  const extractTime = (datetimeStr: unknown) => {
    if (!datetimeStr) return "";
    try {
      const d = new Date(String(datetimeStr));
      return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(d);
    } catch { return ""; }
  };

  const getNowInTimezone = () => {
    const d = new Date();
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(d);
  };

  const [currentLocalTime, setCurrentLocalTime] = useState(() => getNowInTimezone());
  const initialEnd = entry?.actual_end ? extractTime(entry.actual_end) : currentLocalTime;
  const initialStart = entry?.actual_start ? extractTime(entry.actual_start) : addMinutesToTime(initialEnd, -duration);

  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);
  const timeManuallyEdited = useRef(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const setCurrentTimeToNow = () => {
    const nowTime = getNowInTimezone();
    timeManuallyEdited.current = false;
    setCurrentLocalTime(nowTime);
    setEndTime(nowTime);
    setStartTime(addMinutesToTime(nowTime, -duration));
  };
  const [notes, setNotes] = useState("");
  const practiceSessionChapters = useMemo(() => indexPracticeSessionChapters(data), [data]);
  const initialPractice = useMemo(() => recordedChapterPractice(entry, entry ? practiceSessionChapters.get(entry.id) : undefined),
    [entry, practiceSessionChapters]);
  const [practiceEntries, setPracticeEntries] = useState<ChapterPractice[]>(initialPractice.entries);
  const [unlinkedPractice, setUnlinkedPractice] = useState<PracticeActivity[]>(initialPractice.unlinked);
  const [practiceChapterId, setPracticeChapterId] = useState(initialPractice.entries[0]?.chapter_id ?? "");
  const [showPracticeMode, setShowPracticeMode] = useState(() => initialPractice.entries.length > 0 || initialPractice.unlinked.length > 0);
  const practiceEdited = useRef(false);
  const [notice, setNotice] = useState<ReactNode>("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const attendanceRequestIds = useRef(new Map<string, string>());

  useEffect(() => {
    if (selectedClass && !hasNamedBatches) {
      const valid = classBatches.some(b => b.id === selectedBatch);
      if (!valid) {
        setSelectedBatch(classBatches[0]?.id ?? "");
      }
    }
  }, [selectedClass, classBatches, selectedBatch, hasNamedBatches]);

  // The end is the anchor; the selected duration determines the start.
  const handleDurationChange = (newDuration: number) => {
    setDuration(newDuration);
    if (endTime) setStartTime(addMinutesToTime(endTime, -newDuration));
  };

  const handleStartTimeChange = (newStart: string) => {
    timeManuallyEdited.current = true;
    setStartTime(newStart);
    if (newStart && endTime) setDuration(minutesBetweenTimes(newStart, endTime));
  };

  const handleEndTimeChange = (newEnd: string) => {
    timeManuallyEdited.current = true;
    setEndTime(newEnd);
    if (newEnd) setStartTime(addMinutesToTime(newEnd, -duration));
  };

  const attendanceStaffId = currentStaff?.id ?? staffId ?? undefined;
  const editingSession = useMemo(() => findAttendanceSession(data, {
    batchId: selectedBatch,
    subjectId: selectedSubject,
    day,
    staffId: attendanceStaffId,
    editSessionId: entry?.id,
  }), [data, selectedBatch, selectedSubject, day, attendanceStaffId, entry?.id]);

  const activeSessionId = editingSession?.id;
  const editingRevision = attendanceClassType(editingSession) === "revision";

  const selectedSubjectName = useMemo(() => {
    if (!selectedSubject) return "";
    if (selectedSubjectObj?.name) return String(selectedSubjectObj.name).trim();
    if (selectedSubject.startsWith("name:")) return selectedSubject.replace(/^name:/, "").trim();
    return "";
  }, [selectedSubject, selectedSubjectObj]);

  const selectedClassObj = useMemo(() => {
    return list(data, "classes").find(c => c.id === selectedClass);
  }, [data, selectedClass]);

  const practiceConfig = useMemo(
    () => practiceActivitiesForClass(selectedClassObj?.name),
    [selectedClassObj?.name]
  );
  const allowedPracticeSet = useMemo(
    () => new Set<PracticeActivity>(practiceConfig.activities),
    [practiceConfig.activities]
  );
  const practiceChapters = useMemo(() => chaptersForPractice(data, selectedBatch, selectedSubject),
    [data, selectedBatch, selectedSubject]);
  const validPracticeEntries = useMemo(() => {
    const chapterIds = new Set(practiceChapters.map(chapter => chapter.id));
    return practiceEntries.flatMap(entry => {
      const activities = entry.activities.filter(activity => allowedPracticeSet.has(activity));
      return chapterIds.has(entry.chapter_id) && activities.length ? [{ chapter_id: entry.chapter_id, activities }] : [];
    });
  }, [practiceChapters, practiceEntries, allowedPracticeSet]);
  const activePracticeModes = useMemo(
    () => validPracticeEntries.find(entry => entry.chapter_id === practiceChapterId)?.activities ?? [],
    [validPracticeEntries, practiceChapterId]
  );

  function selectPracticeChapter(chapterId: string) {
    setPracticeChapterId(chapterId);
    if (!chapterId || !unlinkedPractice.length) return;
    practiceEdited.current = true;
    setPracticeEntries(previous => {
      const existing = previous.find(entry => entry.chapter_id === chapterId)?.activities ?? [];
      const activities = [...new Set([...existing, ...unlinkedPractice])];
      return [...previous.filter(entry => entry.chapter_id !== chapterId), { chapter_id: chapterId, activities }];
    });
    setUnlinkedPractice([]);
  }

  function togglePracticeMode(activity: PracticeActivity) {
    if (!practiceChapterId) return;
    practiceEdited.current = true;
    setPracticeEntries(previous => {
      const existing = previous.find(entry => entry.chapter_id === practiceChapterId)?.activities ?? [];
      const activities = existing.includes(activity) ? existing.filter(item => item !== activity) : [...existing, activity];
      const otherChapters = previous.filter(entry => entry.chapter_id !== practiceChapterId);
      return activities.length ? [...otherChapters, { chapter_id: practiceChapterId, activities }] : otherChapters;
    });
  }

  // Strictly match syllabi for the chosen subject and class
  const currentSyllabi = useMemo(() => {
    if (!selectedClass || !selectedSubject) return [];
    return list(data, "syllabi").filter(s =>
      s.class_id === selectedClass && matchesSyllabusSubject(data, selectedSubject, s.subject_id)
    );
  }, [data, selectedClass, selectedSubject]);

  const matchingChapters = useMemo(() => {
    if (currentSyllabi.length === 0) return [];
    const syllabusIds = new Set(currentSyllabi.map(s => String(s.id)));
    const allChapters = list(data, "chapters");
    // Strictly filter chapters that belong to the matched syllabi only
    const filtered = allChapters.filter(c => syllabusIds.has(String(c.syllabus_id)));
    return filtered.sort((a, b) => Number(a.position ?? 1) - Number(b.position ?? 1));
  }, [currentSyllabi, data]);

  const chapterTopicsMap = useMemo(() => {
    const map: Record<string, Item[]> = {};
    const allTopics = list(data, "topics");
    for (const ch of matchingChapters) {
      map[ch.id] = allTopics.filter(t => t.chapter_id === ch.id);
    }
    return map;
  }, [matchingChapters, data]);

  const topicSubtopicsMap = useMemo(() => {
    const map: Record<string, Item[]> = {};
    const allSubtopics = list(data, "subtopics");
    const allTopics = list(data, "topics");
    for (const t of allTopics) {
      map[t.id] = allSubtopics.filter(st => st.topic_id === t.id);
    }
    return map;
  }, [data]);

  const priorProgress = useMemo(
    () => resolveBatchSubjectPriorProgress(data, selectedBatch, selectedSubject, activeSessionId, day),
    [data, selectedBatch, selectedSubject, activeSessionId, day]
  );

  const sessionOwnSubtopicIds = useMemo(() => {
    const s = new Set<string>();
    if (!activeSessionId) return s;
    for (const rec of list(data, "session_subtopics").filter(r => r.session_id === activeSessionId)) {
      s.add(String(rec.subtopic_id));
    }
    return s;
  }, [activeSessionId, data]);

  const sessionOwnTopicIds = useMemo(() => {
    const s = new Set<string>();
    if (!activeSessionId) return s;
    for (const rec of list(data, "session_topics").filter(r => r.session_id === activeSessionId)) {
      s.add(String(rec.topic_id));
    }
    const allSubtopics = list(data, "subtopics");
    for (const subId of sessionOwnSubtopicIds) {
      const parentId = allSubtopics.find(st => st.id === subId)?.topic_id;
      if (parentId) s.add(String(parentId));
    }
    return s;
  }, [activeSessionId, data, sessionOwnSubtopicIds]);

  const savedSelection = useMemo(() => {
    const topics = new Set<string>();
    const subtopics = new Set<string>();
    const inProgress = new Set<string>();
    if (activeSessionId && isRevision === editingRevision) {
      for (const row of list(data, "session_topics")) {
        const id = String(row.topic_id);
        if (row.session_id !== activeSessionId || row.status === "in_progress" || topicSubtopicsMap[id]?.length) continue;
        if (!isRevision || priorProgress.completedTopicIds.has(id)) topics.add(id);
      }
      for (const row of list(data, "session_subtopics")) {
        if (row.session_id !== activeSessionId) continue;
        const id = String(row.subtopic_id);
        if (row.status === "in_progress") {
          if (!isRevision) inProgress.add(id);
        } else if (!isRevision || priorProgress.completedSubtopicIds.has(id)) {
          subtopics.add(id);
        }
      }
    }
    return { topics, subtopics, inProgress };
  }, [activeSessionId, data, editingRevision, isRevision, priorProgress, topicSubtopicsMap]);

  const [selectedTopicIds, setSelectedTopicIds] = useState(savedSelection.topics);
  const [selectedSubtopicIds, setSelectedSubtopicIds] = useState(savedSelection.subtopics);
  const [inProgressSubtopicIds, setInProgressSubtopicIds] = useState(savedSelection.inProgress);

  const [chapterExpansion, setChapterExpansion] = useState<{ scope: string; ids: Set<string> }>();

  const [topicSearch, setTopicSearch] = useState("");
  const [showTopicSelector, setShowTopicSelector] = useState(true);

  const { visibleSubtopicsForTopic, visibleTopicsForChapter } = useMemo(() => {
    const visibleSubtopicsForTopic = (topicId: string) =>
      (topicSubtopicsMap[topicId] ?? []).filter(st => {
        const completed = priorProgress.completedSubtopicIds.has(st.id);
        return isRevision ? completed : !completed || (!editingRevision && sessionOwnSubtopicIds.has(st.id));
      });

    const visibleTopicsForChapter = (chapterId: string) =>
      (chapterTopicsMap[chapterId] ?? []).filter(topic => {
        const completed = priorProgress.completedTopicIds.has(topic.id);
        if (!isRevision) return !completed || (!editingRevision && sessionOwnTopicIds.has(topic.id));
        // A completed subtopic can be revised before its siblings are finished.
        return completed || visibleSubtopicsForTopic(topic.id).length > 0;
      });

    return { visibleSubtopicsForTopic, visibleTopicsForChapter };
  }, [chapterTopicsMap, topicSubtopicsMap, priorProgress, sessionOwnTopicIds, sessionOwnSubtopicIds, isRevision, editingRevision]);

  const attendanceScope = JSON.stringify([selectedBatch, selectedSubject, day, attendanceStaffId]);
  const topicScope = JSON.stringify([attendanceScope, selectedClass, activeSessionId, isRevision]);
  const loadedTopicScope = useRef(topicScope);
  const topicDraftEdited = useRef(false);
  useEffect(() => {
    if (loadedTopicScope.current === topicScope && (!activeSessionId || topicDraftEdited.current)) return;
    loadedTopicScope.current = topicScope;
    topicDraftEdited.current = false;
    setSelectedTopicIds(savedSelection.topics);
    setSelectedSubtopicIds(savedSelection.subtopics);
    setInProgressSubtopicIds(savedSelection.inProgress);
  }, [activeSessionId, savedSelection, topicScope]);

  const effectiveCompletedSubtopicIds = useMemo(() => {
    const merged = new Set<string>(priorProgress.completedSubtopicIds);
    for (const id of sessionOwnSubtopicIds) merged.delete(id);
    for (const id of selectedSubtopicIds) merged.add(id);
    return merged;
  }, [priorProgress.completedSubtopicIds, sessionOwnSubtopicIds, selectedSubtopicIds]);

  const effectiveInProgressSubtopicIds = useMemo(() => {
    const merged = new Set<string>(priorProgress.inProgressSubtopicIds);
    for (const id of sessionOwnSubtopicIds) merged.delete(id);
    for (const id of inProgressSubtopicIds) merged.add(id);
    for (const id of effectiveCompletedSubtopicIds) merged.delete(id);
    return merged;
  }, [priorProgress.inProgressSubtopicIds, sessionOwnSubtopicIds, inProgressSubtopicIds, effectiveCompletedSubtopicIds]);

  const effectiveCompletedTopicsWithoutSubtopics = useMemo(() => {
    const merged = new Set<string>(priorProgress.completedTopicIds);
    for (const id of sessionOwnTopicIds) merged.delete(id);
    for (const id of selectedTopicIds) merged.add(id);
    return merged;
  }, [priorProgress.completedTopicIds, sessionOwnTopicIds, selectedTopicIds]);

  const toggleChapter = (chapterId: string) => {
    topicDraftEdited.current = true;
    const visibleTopics = visibleTopicsForChapter(chapterId);
    const subtopiclessIds = visibleTopics.filter(t => (topicSubtopicsMap[t.id] ?? []).length === 0).map(t => String(t.id));
    const visibleSubIds = visibleTopics.flatMap(t => visibleSubtopicsForTopic(String(t.id)).map(st => String(st.id)));

    const isAllSelected =
      visibleTopics.length > 0 &&
      visibleTopics.every(t =>
        (topicSubtopicsMap[t.id] ?? []).length === 0
          ? selectedTopicIds.has(String(t.id))
          : visibleSubtopicsForTopic(String(t.id)).every(st => selectedSubtopicIds.has(String(st.id)))
      );

    if (isAllSelected) {
      setSelectedTopicIds(prev => {
        const next = new Set(prev);
        for (const id of subtopiclessIds) next.delete(id);
        return next;
      });
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedTopicIds(prev => {
        const next = new Set(prev);
        for (const id of subtopiclessIds) next.add(id);
        return next;
      });
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.add(id);
        return next;
      });
      setInProgressSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.delete(id);
        return next;
      });
    }
  };

  const toggleTopic = (topicId: string) => {
    topicDraftEdited.current = true;
    const allSubs = topicSubtopicsMap[topicId] ?? [];
    if (allSubs.length === 0) {
      const isChecked = selectedTopicIds.has(topicId);
      setSelectedTopicIds(prev => {
        const next = new Set(prev);
        if (isChecked) next.delete(topicId);
        else next.add(topicId);
        return next;
      });
      return;
    }

    const visibleSubIds = visibleSubtopicsForTopic(topicId).map(st => String(st.id));
    const isAllVisibleChecked = visibleSubIds.length > 0 && visibleSubIds.every(id => selectedSubtopicIds.has(id));
    if (isAllVisibleChecked) {
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.add(id);
        return next;
      });
      setInProgressSubtopicIds(prev => {
        const next = new Set(prev);
        for (const id of visibleSubIds) next.delete(id);
        return next;
      });
    }
  };

  const toggleSubtopic = (subtopicId: string) => {
    topicDraftEdited.current = true;
    const isChecked = selectedSubtopicIds.has(subtopicId);

    if (isChecked) {
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        next.delete(subtopicId);
        return next;
      });
    } else {
      setSelectedSubtopicIds(prev => new Set(prev).add(subtopicId));
      setInProgressSubtopicIds(prev => {
        const next = new Set(prev);
        next.delete(subtopicId);
        return next;
      });
    }
  };

  const toggleSubtopicInProgress = (topicId: string, subtopicId: string) => {
    topicDraftEdited.current = true;
    const isCurrentlyInProgress = inProgressSubtopicIds.has(subtopicId);
    if (isCurrentlyInProgress) {
      setInProgressSubtopicIds(prev => {
        const next = new Set(prev);
        next.delete(subtopicId);
        return next;
      });
    } else {
      setInProgressSubtopicIds(prev => new Set(prev).add(subtopicId));
      setSelectedSubtopicIds(prev => {
        const next = new Set(prev);
        next.delete(subtopicId);
        return next;
      });
      setSelectedTopicIds(prev => {
        const next = new Set(prev);
        next.delete(topicId);
        return next;
      });
    }
  };

  const taughtSummary = useMemo(() => {
    if (selectedTopicIds.size === 0 && selectedSubtopicIds.size === 0 && inProgressSubtopicIds.size === 0) return "";
    const parts: string[] = [];

    for (const chapter of matchingChapters) {
      const topicsOfChapter = chapterTopicsMap[chapter.id] ?? [];
      const topicDetails: string[] = [];

      for (const t of topicsOfChapter) {
        const allSubs = topicSubtopicsMap[t.id] ?? [];
        const completedSubs = allSubs.filter(st => selectedSubtopicIds.has(String(st.id)));
        const inProgSubs = allSubs.filter(st => inProgressSubtopicIds.has(String(st.id)));
        if (completedSubs.length === 0 && inProgSubs.length === 0 && !selectedTopicIds.has(String(t.id))) continue;

        if (isRevision) {
          topicDetails.push(completedSubs.length ? `${t.name} (${completedSubs.map(st => st.name).join(", ")})` : String(t.name));
        } else if (allSubs.length === 0) {
          topicDetails.push(`${t.name} (Completed)`);
        } else {
          const statusLabels: string[] = [];
          if (completedSubs.length > 0) statusLabels.push(`Completed: ${completedSubs.map(st => st.name).join(", ")}`);
          if (inProgSubs.length > 0) statusLabels.push(`In Progress: ${inProgSubs.map(st => st.name).join(", ")}`);
          const topicState = deriveTopicStatus(
            String(t.id),
            allSubs,
            effectiveCompletedSubtopicIds,
            effectiveInProgressSubtopicIds,
            effectiveCompletedTopicsWithoutSubtopics,
            priorProgress.inProgressTopicIds
          );
          const tag = topicState === "completed" ? "Topic Completed" : "In Progress";
          topicDetails.push(`${t.name} [${tag}${statusLabels.length ? " — " + statusLabels.join("; ") : ""}]`);
        }
      }

      if (topicDetails.length > 0) {
        parts.push(`${chapter.name}: ${topicDetails.join("; ")}`);
      }
    }

    return parts.join(" | ");
  }, [
    isRevision,
    matchingChapters,
    chapterTopicsMap,
    topicSubtopicsMap,
    selectedTopicIds,
    selectedSubtopicIds,
    inProgressSubtopicIds,
    effectiveCompletedSubtopicIds,
    effectiveInProgressSubtopicIds,
    effectiveCompletedTopicsWithoutSubtopics,
    priorProgress.inProgressTopicIds
  ]);

  const chapterSearch = topicSearch.trim().toLowerCase();
  const filteredChapters = useMemo(() => {
    const matches = (item: Item) => String(item.name).toLowerCase().includes(chapterSearch);
    return matchingChapters.filter(chapter => {
      const topics = visibleTopicsForChapter(chapter.id);
      return topics.length > 0 && (!chapterSearch || matches(chapter) ||
        topics.some(topic => matches(topic) || visibleSubtopicsForTopic(topic.id).some(matches)));
    });
  }, [matchingChapters, chapterSearch, visibleTopicsForChapter, visibleSubtopicsForTopic]);

  const chapterScope = JSON.stringify([topicScope, chapterSearch]);
  const expandedChapters = chapterExpansion?.scope === chapterScope
    ? chapterExpansion.ids
    : new Set((chapterSearch ? filteredChapters : filteredChapters.slice(0, 1)).map(chapter => chapter.id));
  const setExpandedChapters = (ids: Set<string>) => setChapterExpansion({ scope: chapterScope, ids });
  const allChaptersExpanded = filteredChapters.length > 0 &&
    filteredChapters.every(chapter => expandedChapters.has(chapter.id));

  const students = useMemo(() => {
    if (!selectedBatch) return [];
    const allStudents = list(data, "students");
    const enrollments = list(data, "student_enrollments");
    const enrolledIds = new Set(
      enrollments
        .filter(e => e.batch_id === selectedBatch && (!day || String(e.starts_on) <= day) && (!e.ends_on || !day || String(e.ends_on) >= day))
        .map(e => e.student_id)
    );
    return allStudents
      .filter(s => s.active !== false && (s.batch_id === selectedBatch || enrolledIds.has(s.id)))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [data, selectedBatch, day]);

  type StudentAttendanceState = {
    status?: "present" | "absent" | "late";
    attentive?: boolean;
    remarks?: string;
  };
  type SubmissionStatus = "submitted" | "late" | "not_submitted";

  // Selected Assignment in Attendance (Separate Assignment Section)
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>("");
  const [allowLateSubmission, setAllowLateSubmission] = useState<boolean>(false);

  // Helper to resolve the subject name of an assignment
  const getAssignmentSubjectName = (a: Item) => {
    const meta = parseAssignmentMeta(a);
    const parentStaffAsgn = list(data, "staff_assignments").find(sa => sa.id === a.staff_assignment_id);
    const subId = meta.subjectId || parentStaffAsgn?.subject_id;
    if (!subId) return "";
    const sub = list(data, "subjects").find(s => s.id === subId);
    return sub ? String(sub.name) : "";
  };

  // Latest 2 assignments available for this batch & subject in Mark Attendance
  const batchAssignments = useMemo(
    () => selectAttendanceAssignments(data, selectedBatch, selectedSubject),
    [data, selectedBatch, selectedSubject],
  );

  // Past-due assignments (due_on < day)
  const pastDueAssignments = useMemo(() => {
    return batchAssignments.filter(a => String(a.due_on) < day);
  }, [batchAssignments, day]);

  // Active assignments (due_on >= day)
  const activeAssignments = useMemo(() => {
    return batchAssignments.filter(a => String(a.due_on) >= day);
  }, [batchAssignments, day]);

  const selectedAssignment = useMemo(() => {
    return batchAssignments.find(a => a.id === selectedAssignmentId) ?? null;
  }, [batchAssignments, selectedAssignmentId]);

  const isCurrentAssignmentPastDue = useMemo(() => {
    if (!selectedAssignment) return false;
    return String(selectedAssignment.due_on) < day;
  }, [selectedAssignment, day]);

  // If batch changes, reset selected assignment if not in new batch
  useEffect(() => {
    if (selectedAssignmentId && !batchAssignments.some(a => a.id === selectedAssignmentId)) {
      setSelectedAssignmentId("");
    }
  }, [selectedBatch, batchAssignments, selectedAssignmentId]);

  // If allowLateSubmission is turned off and the selected assignment is past due, reset selection
  useEffect(() => {
    if (!allowLateSubmission && selectedAssignmentId && pastDueAssignments.some(a => a.id === selectedAssignmentId)) {
      setSelectedAssignmentId("");
    }
  }, [allowLateSubmission, pastDueAssignments, selectedAssignmentId]);

  const savedSubmissions = useMemo(() => new Map(
    list(data, "assignment_submissions")
      .filter(submission => submission.assignment_id === selectedAssignmentId)
      .map(submission => [String(submission.student_id), submission])
  ), [data, selectedAssignmentId]);
  const eligibleAssignmentStudentIds = useMemo(
    () => eligibleAssignmentStudentIdSet(data, selectedAssignment, selectedBatch),
    [data, selectedAssignment, selectedBatch]
  );
  const absenceAlerts = useMemo(
    () => getStudentAbsenceAlerts(data, { day, session: editingSession, today: todaysDate }),
    [data, day, editingSession, todaysDate]
  );
  const lateCountsAsPresent = list(data, "institution_settings")[0]?.late_present !== false;
  const [submissionEdits, setSubmissionEdits] = useState<Record<string, Record<string, SubmissionStatus>>>({});
  const editedSubmissions = submissionEdits[selectedAssignmentId];
  const submissionStatus = (studentId: string) => editedSubmissions?.[studentId] ?? savedSubmissions.get(studentId)?.status;
  const studentSubmittedCounts = useMemo(
    () => countSubmittedAssignmentsByStudent(data, batchAssignments, submissionEdits),
    [data, batchAssignments, submissionEdits],
  );

  const savedAttendance = useMemo(() => new Map(
    (activeSessionId ? list(data, "attendance_records").filter(record => record.session_id === activeSessionId) : [])
      .map(record => [String(record.student_id), record])
  ), [data, activeSessionId]);
  const [roster, setRosterState] = useState<Record<string, StudentAttendanceState>>({});
  const rosterScope = JSON.stringify([attendanceScope, activeSessionId]);
  const loadedRosterScope = useRef<string | null>(null);
  const rosterEdited = useRef(false);

  const setRoster = (update: (previous: typeof roster) => typeof roster) => {
    rosterEdited.current = true;
    setRosterState(update);
  };

  useEffect(() => {
    const scopeChanged = loadedRosterScope.current !== rosterScope;
    if (!scopeChanged && rosterEdited.current) return;
    loadedRosterScope.current = rosterScope;
    rosterEdited.current = false;
    setRosterState(Object.fromEntries([...savedAttendance].map(([studentId, record]) => [studentId, {
      status: record.status as StudentAttendanceState["status"],
      attentive: Boolean(record.attentive ?? record.status === "present"),
      remarks: String(record.remarks ?? ""),
    }])));
    if (scopeChanged) {
      timeManuallyEdited.current = false;
      practiceEdited.current = false;
      if (editingSession) {
        const recordedDuration = Number(editingSession.duration_minutes ?? duration);
        const recordedEnd = editingSession.actual_end ? extractTime(editingSession.actual_end) : getNowInTimezone();
        setDuration(recordedDuration);
        setClassType(attendanceClassType(editingSession));
        setNotes(attendanceRemarks(editingSession.notes, matchingChapters.flatMap(chapter =>
          (chapterTopicsMap[chapter.id] ?? []).filter(topic => sessionOwnTopicIds.has(topic.id))
            .map(topic => ({ chapter: String(chapter.name), topic: String(topic.name) }))
        )));
        const practice = recordedChapterPractice(editingSession, practiceSessionChapters.get(editingSession.id));
        setPracticeEntries(practice.entries);
        setUnlinkedPractice(practice.unlinked);
        setPracticeChapterId(practice.entries[0]?.chapter_id ?? "");
        if (practice.entries.length || practice.unlinked.length) setShowPracticeMode(true);
        setEndTime(recordedEnd);
        setStartTime(editingSession.actual_start ? extractTime(editingSession.actual_start) : addMinutesToTime(recordedEnd, -recordedDuration));
      } else {
        const nowTime = getNowInTimezone();
        setCurrentLocalTime(nowTime);
        setClassType("");
        setNotes("");
        setPracticeEntries([]);
        setUnlinkedPractice([]);
        setPracticeChapterId("");
        setEndTime(nowTime);
        setStartTime(addMinutesToTime(nowTime, -duration));
      }
    }
  }, [rosterScope, savedAttendance, editingSession, timezone, practiceSessionChapters, matchingChapters, chapterTopicsMap, sessionOwnTopicIds]);

  useEffect(() => {
    const refreshTime = () => {
      const nowTime = getNowInTimezone();
      setCurrentLocalTime(nowTime);
      if (!editingSession && day === dateKey(new Date(), timezone) && !timeManuallyEdited.current) {
        setEndTime(nowTime);
        setStartTime(addMinutesToTime(nowTime, -duration));
      }
    };
    const timer = setInterval(refreshTime, 30_000);
    return () => clearInterval(timer);
  }, [day, duration, editingSession, timezone]);

  const presentCount = students.filter(s => roster[s.id]?.status === "present").length;
  const absentCount = students.filter(s => roster[s.id]?.status === "absent").length;
  const lateCount = students.filter(s => roster[s.id]?.status === "late").length;
  const attentiveCount = students.filter(s => roster[s.id]?.attentive).length;
  const assignmentSubmittedCount = students.filter(s => isSubmittedAssignment(submissionStatus(s.id))).length;
  const assignmentLateCount = students.filter(s => submissionStatus(s.id) === "late").length;
  const unmarkedCount = students.filter(s => !roster[s.id]?.status).length;

  const markAllPresent = () => {
    setRoster(prev => {
      const next = { ...prev };
      for (const s of students) {
        next[s.id] = {
          ...next[s.id],
          status: "present",
          attentive: true
        };
      }
      return next;
    });
  };

  const setStudentStatus = (studentId: string, status: "present" | "absent" | "late") => {
    setRoster(prev => {
      const current = prev[studentId];
      if (status === "absent") {
        return {
          ...prev,
          [studentId]: {
            ...current,
            status: "absent",
            attentive: false
          }
        };
      }
      if (status === "present") {
        return {
          ...prev,
          [studentId]: {
            ...current,
            status: "present",
            attentive: current?.attentive !== undefined ? current.attentive : true
          }
        };
      }
      return {
        ...prev,
        [studentId]: {
          ...current,
          status: "late"
        }
      };
    });
  };

  const toggleAttentive = (studentId: string) => {
    setRoster(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        attentive: !prev[studentId]?.attentive
      }
    }));
  };

  const markAssignmentSubmissions = (studentIds: string[], submitted: boolean) => {
    if (!selectedAssignmentId) return;
    const eligibleIds = studentIds.filter(id => eligibleAssignmentStudentIds.has(String(id)));
    if (eligibleIds.length === 0) return;
    const status = submitted ? (isCurrentAssignmentPastDue ? "late" : "submitted") : "not_submitted";
    setSubmissionEdits(prev => {
      const edits = { ...prev[selectedAssignmentId] };
      for (const studentId of eligibleIds) {
        const saved = savedSubmissions.get(studentId)?.status ?? "not_submitted";
        if (isSubmittedAssignment(edits[studentId] ?? saved) === submitted) continue;
        if (saved === status) delete edits[studentId];
        else edits[studentId] = status;
      }
      return { ...prev, [selectedAssignmentId]: edits };
    });
  };

  const setStudentRemarks = (studentId: string, remarks: string) => {
    setRoster(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        remarks
      }
    }));
  };

  const handleDeleteSession = async () => {
    if (!activeSessionId) return;
    setDeleteBusy(true);
    setNotice("");
    try {
      await run({ operation: "delete", module: "class-sessions", id: String(activeSessionId) });
      close();
    } catch (err) {
      setNotice((err as Error).message);
      setShowDeleteConfirm(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  async function submit() {
    if (busy) return;
    setNotice("");
    if (entry && !editingSession?.request_id) {
      setNotice("This session is unavailable. Refresh attendance and open it again from the list.");
      return;
    }
    if (!selectedClass) {
      setNotice("Please select a Class before saving attendance.");
      return;
    }
    if (hasNamedBatches && (!selectedBatch || !attendanceBatches.some(batch => batch.id === selectedBatch))) {
      setNotice("Please select a Batch before saving attendance.");
      return;
    }
    if (!selectedBatch || !classBatches.some(batch => batch.id === selectedBatch)) {
      setNotice("Choose a class with an academic year.");
      return;
    }
    if (!classType) {
      setNotice("Please select a Class Type before saving attendance.");
      return;
    }
    if (students.length === 0) {
      setNotice("No students found in this batch to mark attendance.");
      return;
    }
    if (unmarkedCount > 0) {
      setNotice(`Please mark attendance for all ${students.length} students (${unmarkedCount} remaining unmarked). Click 'Mark all present' if all attended.`);
      return;
    }
    if (!duration || duration < 1 || duration > 1440) {
      setNotice("Please enter valid conducted minutes (between 1 and 1440).");
      return;
    }

    setBusy(true);
    let attendanceSaved = false;
    try {
      const assignment = list(data, "staff_assignments").find(
        a => a.active !== false && (!attendanceStaffId || a.staff_id === attendanceStaffId)
          && a.batch_id === selectedBatch && matchesSyllabusSubject(data, selectedSubject, a.subject_id)
      );

      const targetAssignmentId = editingSession?.staff_assignment_id
        ? String(editingSession.staff_assignment_id)
        : (assignment?.id ?? null);

      const useCurrentEnd = !editingSession && day === dateKey(new Date(), timezone) && !timeManuallyEdited.current;
      const effectiveEnd = useCurrentEnd ? getNowInTimezone() : endTime || getNowInTimezone();
      const effectiveStart = useCurrentEnd ? addMinutesToTime(effectiveEnd, -duration) : startTime || addMinutesToTime(effectiveEnd, -duration);
      const startDay = effectiveStart > effectiveEnd ? relativeDate(day, -1) : day;
      const actual_start = localTime(`${startDay}T${effectiveStart}`, timezone) || new Date(Date.now() - duration * 60000).toISOString();
      const actual_end = localTime(`${day}T${effectiveEnd}`, timezone) || new Date().toISOString();

      const classTypeSummary = formatClassTypeSummary(classType);
      const activities = [...new Set([...practiceEntries.flatMap(entry => entry.activities), ...unlinkedPractice])];
      const practiceSummary = formatPracticeModeSummary(activities);
      const savePractice = practiceEdited.current ||
        (!Array.isArray(editingSession?.practice_entries) && validPracticeEntries.length > 0);
      const noteParts = [classTypeSummary, practiceSummary, notes.trim()].filter(Boolean);
      const finalNotes = noteParts.length > 0 ? noteParts.join(" — ") : null;
      let requestId = editingSession?.request_id ? String(editingSession.request_id) : attendanceRequestIds.current.get(attendanceScope);
      if (!requestId) {
        requestId = crypto.randomUUID();
        attendanceRequestIds.current.set(attendanceScope, requestId);
      }
      const visibleTopics = matchingChapters.flatMap(chapter => visibleTopicsForChapter(chapter.id));
      const topicsToRecord = visibleTopics.filter(topic => selectedTopicIds.has(topic.id)).map(topic => topic.id);
      const visibleSubtopics = visibleTopics.flatMap(topic => visibleSubtopicsForTopic(topic.id));

      await run({
        operation: "session",
        session: {
          request_id: requestId,
          staff_assignment_id: targetAssignmentId,
          batch_id: selectedBatch,
          subject_id: selectedSubject || null,
          staff_id: currentStaff?.id || staffId || null,
          date: day,
          duration_minutes: duration,
          actual_start,
          actual_end,
          status: "completed",
          revision: isRevision,
          notes: finalNotes,
          ...(savePractice ? { practice_entries: validPracticeEntries } : {}),
        },
        topics: topicsToRecord,
        subtopics: visibleSubtopics.filter(subtopic => selectedSubtopicIds.has(subtopic.id)).map(subtopic => subtopic.id),
        in_progress_subtopics: isRevision ? [] : visibleSubtopics.filter(subtopic => inProgressSubtopicIds.has(subtopic.id)).map(subtopic => subtopic.id),
        roster: students.map(s => {
          const status = submissionStatus(s.id);
          const isSub = selectedAssignmentId
            ? isSubmittedAssignment(status)
            : Boolean(savedAttendance.get(s.id)?.assignment_submitted);
          return {
            student_id: s.id,
            status: (roster[s.id]?.status ?? "present") as any,
            attentive: Boolean(roster[s.id]?.attentive),
            assignment_submitted: isSub,
            remarks: roster[s.id]?.remarks || (status === "late" ? `Late submission for ${selectedAssignment?.title || "assignment"}` : null),
            attentiveness: roster[s.id]?.attentive ? "attentive" : "not_observed",
            completed_classwork: isSub
          };
        })
      });
      attendanceSaved = true;

      const submissionRows = students.flatMap(student => {
        if (!eligibleAssignmentStudentIds.has(String(student.id))) return [];
        const status = editedSubmissions?.[student.id];
        const saved = savedSubmissions.get(student.id);
        if (!status || status === saved?.status) return [];
        return [{
          student_id: student.id,
          status,
          marks: saved?.marks == null ? null : Number(saved.marks),
          feedback: saved?.feedback != null
            ? String(saved.feedback)
            : status === "late" ? "Late submission recorded during class session" : null,
        }];
      });
      if (selectedAssignmentId && submissionRows.length > 0) {
        await run({
          operation: "roster",
          kind: "assignments",
          parent: selectedAssignmentId,
          draft: false,
          rows: submissionRows,
        });
      }

      close();
    } catch (err) {
      if (err instanceof ScmSessionRequiredError) {
        setNotice(
          <>
            {attendanceSaved ? "Attendance is saved. Your assignment selections are still open." : "Your attendance selections are still open."}{" "}
            <Link href={`/${err.portal}/login?reauth=1`} target="_blank" rel="noreferrer" prefetch={false} className="text-link">
              Sign in again in a new tab
            </Link>
            {" "}with the same account, then retry Save Attendance.
          </>
        );
      } else {
        const message = err instanceof Error ? err.message : "Could not save attendance.";
        setNotice(attendanceSaved ? `Attendance saved. Assignment submissions could not be saved. ${message}` : message);
      }
    } finally {
      setBusy(false);
    }
  }

  const filteredStudents = query.trim()
    ? students.filter(s => String(s.name).toLowerCase().includes(query.toLowerCase()) || String(s.admission_number ?? "").toLowerCase().includes(query.toLowerCase()))
    : students;

  const durationOptions = [30, 45, 60, 90, 120];

  return (
    <div className="attendance-card" style={{ display: "flex", flexDirection: "column", gap: 16, background: "#fff", borderRadius: 12 }}>
      {/* Top Filter Bar (matching Image 2 with Allocated Subject & Cascade) */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "14px 16px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10 }}>
        {/* If Admin: Staff selector */}
        {isAdmin && allStaff.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <User size={15} style={{ color: "var(--cobalt)" }} />
            <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Teacher:</span>
            <select
              disabled={!!entry} value={selectedStaffId}
              onChange={e => handleStaffChange(e.target.value)}
              style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: ".88rem", color: "#0f172a", cursor: "pointer" }}
            >
              {allStaff.map(s => (
                <option key={s.id} value={s.id}>
                  {String(s.name)} {s.handled_subjects ? `(${s.handled_subjects})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Allocated Subject Display / Selector */}
        <div className="attendance-subject-field">
          <BookOpen size={16} style={{ color: "var(--cobalt)" }} />
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Subject:</span>
          {handledSubjects.length > 1 || (handledSubjects.length === 1 && otherSubjects.length > 0) ? (
            <select
              aria-label="Attendance subject"
              disabled={!!entry} value={selectedSubject}
              onChange={e => handleSubjectChange(e.target.value)}
              style={{
                height: 38,
                padding: "0 14px",
                borderRadius: 8,
                border: "2px solid var(--cobalt)",
                background: "var(--cobalt-soft)",
                fontWeight: 700,
                fontSize: ".9rem",
                color: "var(--cobalt-dark)",
                minWidth: 160,
                cursor: "pointer"
              }}
            >
              {handledSubjects.length > 1 && (
                <option value="">Select Subject ({handledSubjects.length} allocated)</option>
              )}
              <optgroup label={handledSubjects.length === 1 ? "Allocated subject" : "Allocated subjects"}>
                {handledSubjects.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </optgroup>
              {otherSubjects.length > 0 && (
                <optgroup label="Other subjects (substitute / cover)">
                  {otherSubjects.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
          ) : handledSubjects.length === 1 ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 38, padding: "4px 14px", borderRadius: 8, border: "1.5px solid var(--cobalt)", background: "var(--cobalt-soft)", fontWeight: 700, fontSize: ".9rem", color: "var(--cobalt-dark)", maxWidth: "100%", overflowWrap: "anywhere" }}>
              <span>{handledSubjects[0].name}</span>
              <span style={{ fontSize: ".75rem", padding: "2px 7px", background: "var(--cobalt-tint)", borderRadius: 4, color: "var(--cobalt-dark)", fontWeight: 600 }}>Allocated</span>
            </div>
          ) : (
            <select
              aria-label="Attendance subject"
              disabled={!!entry} value={selectedSubject}
              onChange={e => handleSubjectChange(e.target.value)}
              style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".88rem", fontWeight: 600, color: "#334155" }}
            >
              <option value="">Select Subject</option>
              {list(data, "subjects").map(s => (
                <option key={s.id} value={s.id}>{String(s.name)}</option>
              ))}
            </select>
          )}
        </div>

        {/* Respective Class selector */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <select
            aria-label="Attendance class"
            disabled={!!entry} value={selectedClass}
            onChange={e => {
              const nextClass = e.target.value;
              classManuallySelected.current = true;
              setSelectedClass(nextClass);
              const nextBatches = list(data, "batches").filter(b => b.class_id === nextClass);
              const nextNamed = nextBatches.filter(b => !b.is_class_roster);
              setSelectedBatch(nextNamed.length > 0 ? "" : (nextBatches[0]?.id ?? ""));
            }}
            style={{ height: 38, padding: "0 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: ".9rem", color: "#0f172a", minWidth: 140, cursor: "pointer" }}
          >
            <option value="">Select Class</option>
            {sortedClasses.map(c => {
              const isAssigned = assignedClassIds.has(c.id);
              return (
                <option key={c.id} value={c.id}>
                  {isAssigned ? `★ ${c.name} (Assigned)` : String(c.name)}
                </option>
              );
            })}
          </select>
        </div>

        {/* Respective Batch selector */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <select
            aria-label="Attendance batch"
            required={hasNamedBatches}
            value={selectedBatch}
            onChange={e => setSelectedBatch(e.target.value)}
            disabled={!!entry || !selectedClass || attendanceBatches.length === 0}
            style={{ height: 38, padding: "0 14px", borderRadius: 8, border: hasNamedBatches && !selectedBatch ? "1.5px solid #f59e0b" : "1px solid #cbd5e1", background: selectedClass && attendanceBatches.length > 0 ? "#fff" : "#f1f5f9", fontWeight: 600, fontSize: ".9rem", color: "#0f172a", minWidth: 150, cursor: selectedClass && attendanceBatches.length > 0 ? "pointer" : "not-allowed" }}
          >
            {(hasNamedBatches || !attendanceBatches.length) && (
              <option value="">{!selectedClass ? "Select class first" : hasNamedBatches ? "Select Batch *" : "Set up an academic year"}</option>
            )}
            {attendanceBatches.map(b => {
              const isAssigned = assignedBatchIds.has(b.id);
              return (
                <option key={b.id} value={b.id}>
                  {b.is_class_roster ? String(b.name) : isAssigned ? `★ Batch ${b.name} (Assigned)` : `Batch ${b.name}`}
                </option>
              );
            })}
          </select>
          {!entry && hasNamedBatches && !selectedBatch && (
            <span
              style={{
                fontSize: ".75rem",
                fontWeight: 700,
                padding: "4px 9px",
                borderRadius: 999,
                background: "#fffbeb",
                color: "#b45309",
                border: "1px solid #fde68a",
              }}
            >
              Batch required
            </span>
          )}
          {!entry && selectedClass && selectedBatch && !assignedBatchIds.has(selectedBatch) && (
            <span
              style={{
                fontSize: ".75rem",
                fontWeight: 700,
                padding: "4px 9px",
                borderRadius: 999,
                background: "#eff6ff",
                color: "#1d4ed8",
                border: "1px solid #bfdbfe",
              }}
            >
              Substitute / cover batch
            </span>
          )}
        </div>

        {/* Date picker with Calendar icon */}
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff" }}>
          <Calendar size={15} style={{ color: "#64748b" }} />
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Date:</span>
          <input
            type="date"
            disabled={!!entry} value={day}
            onChange={e => setDay(e.target.value)}
            max={todaysDate}
            style={{ border: "none", outline: "none", fontSize: ".88rem", fontWeight: 600, color: "#0f172a", background: "transparent", cursor: "pointer" }}
          />
        </div>
      </div>

      {/* Teaching Duration & Time Row (Conducted Minutes) */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 14px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Clock size={15} style={{ color: "var(--cobalt)" }} />
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#334155" }}>Conducted Class:</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {durationOptions.map(m => (
              <button
                key={m}
                type="button"
                onClick={() => handleDurationChange(m)}
                style={{
                  padding: "4px 10px",
                  borderRadius: 6,
                  fontSize: ".8rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  border: duration === m ? "1px solid var(--cobalt)" : "1px solid #cbd5e1",
                  background: duration === m ? "var(--cobalt)" : "#fff",
                  color: duration === m ? "#fff" : "#475569",
                  transition: "all 0.15s ease"
                }}
              >
                {m}m
              </button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="number"
              min="1"
              max="720"
              value={duration}
              onChange={e => handleDurationChange(Number(e.target.value))}
              style={{ width: 55, height: 28, textAlign: "center", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".82rem", fontWeight: 600 }}
            />
            <span style={{ fontSize: ".8rem", color: "#64748b" }}>mins</span>
          </div>
        </div>

        <div className="attendance-time-controls">
          <div className="attendance-time-actions">
            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#ecfdf5", border: "1px solid #a7f3d0", padding: "3px 8px", borderRadius: 6, color: "#065f46", fontSize: ".76rem", fontWeight: 600 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10b981", display: "inline-block" }}></span>
              <span>Current: {currentLocalTime} ({timezone})</span>
            </div>

            <button
              type="button"
              onClick={setCurrentTimeToNow}
              title="Detect and record current real time"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 9px",
                borderRadius: 6,
                border: "1px solid var(--cobalt-line)",
                background: "var(--cobalt-soft)",
                color: "var(--cobalt-dark)",
                fontSize: ".78rem",
                fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.15s ease"
              }}
            >
              <Zap size={12} style={{ color: "var(--cobalt)" }} /> Set to Now
            </button>
          </div>

          <div className="attendance-time-fields">
            <label className="attendance-time-field">
              <span>Start time</span>
              <input
                type="time"
                aria-label="Class start time"
                value={startTime}
                onChange={e => handleStartTimeChange(e.target.value)}
              />
            </label>
            <label className="attendance-time-field">
              <span>End time</span>
              <input
                type="time"
                aria-label="Class end time"
                value={endTime}
                onChange={e => handleEndTimeChange(e.target.value)}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Mandatory Class Type Section above Chapters & Topics Taught */}
      <div style={{
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 10,
        padding: "12px 14px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 26,
            height: 26,
            borderRadius: 6,
            background: "var(--cobalt-tint)",
            color: "var(--cobalt)",
          }}>
            <Presentation size={15} />
          </span>
          <div>
            <label htmlFor="attendance-class-type" style={{ fontWeight: 700, fontSize: ".9rem", color: "#0f172a", display: "inline-flex", alignItems: "center", gap: 6 }}>
              Class Type
              <span style={{ color: "#dc2626", fontSize: ".75rem", fontWeight: 700 }}>* Required</span>
            </label>
            <small style={{ display: "block", fontSize: ".76rem", color: "#64748b" }}>
              Select the teaching mode conducted in this session
            </small>
          </div>
        </div>
        <select
          id="attendance-class-type"
          aria-label="Class Type"
          required
          value={classType}
          onChange={e => {
            const next = e.target.value as ClassType | "";
            if ((next === "revision") !== isRevision) {
              setTopicSearch("");
              setShowTopicSelector(true);
            }
            setClassType(next);
          }}
          style={{
            minWidth: 220,
            padding: "7px 10px",
            borderRadius: 8,
            border: !classType ? "1px solid #fca5a5" : "1px solid #cbd5e1",
            background: "#fff",
            fontSize: ".85rem",
            fontWeight: 600,
            color: "#0f172a",
          }}
        >
          <option value="">Select class type…</option>
          {CLASS_TYPE_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </div>

      {/* Taught Topics & Syllabus Coverage Section with Tick Boxes */}
      <div className="attendance-topic-picker" style={{
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 10,
        overflow: "hidden",
        boxShadow: "0 1px 3px rgba(0,0,0,0.05)"
      }}>
        {/* Section Header */}
        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          padding: "10px 14px",
          background: "#f8fafc",
          borderBottom: showTopicSelector ? "1px solid #e2e8f0" : "none"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 26,
              height: 26,
              borderRadius: 6,
              background: "var(--cobalt-tint)",
              color: "var(--cobalt)"
            }}>
              <BookOpen size={15} />
            </span>
            <div>
              <span style={{ fontWeight: 700, fontSize: ".9rem", color: "#0f172a" }}>
                {isRevision ? "Chapters & Topics Revised" : "Chapters & Topics Taught"}
              </span>
              <small style={{ display: "block", fontSize: ".76rem", color: "#64748b" }}>
                {isRevision
                  ? "Select the completed chapters, topics or subtopics you revised."
                  : "Tick the chapter, topic, and subtopics covered in this session"}
              </small>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {(selectedTopicIds.size > 0 || selectedSubtopicIds.size > 0) && (
              <span style={{
                fontSize: ".78rem",
                fontWeight: 600,
                color: "var(--cobalt-dark)",
                background: "var(--cobalt-soft)",
                border: "1px solid var(--cobalt-line)",
                padding: "3px 8px",
                borderRadius: 999
              }}>
                {selectedTopicIds.size} Topics · {selectedSubtopicIds.size} Subtopics selected
              </span>
            )}

            <button
              className="attendance-topic-picker-toggle"
              type="button"
              aria-expanded={showTopicSelector}
              onClick={() => setShowTopicSelector(open => !open)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                background: "#fff",
                fontSize: ".78rem",
                color: "#475569",
                cursor: "pointer"
              }}
            >
              {showTopicSelector ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {showTopicSelector ? "Collapse" : "Select Topics"}
            </button>
          </div>
        </div>

        {/* Content Body */}
        {showTopicSelector && (
          <div className="attendance-topic-picker-body">
            {/* Quick Filter Bar */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div className="attendance-topic-search">
                <Search size={13} style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
                <input
                  type="text"
                  aria-label="Filter chapters or topics"
                  placeholder="Filter chapters or topics..."
                  value={topicSearch}
                  onChange={e => setTopicSearch(e.target.value)}
                  style={{
                    width: "100%",
                    paddingLeft: 26,
                    paddingRight: 8,
                    borderRadius: 6,
                    border: "1px solid #cbd5e1"
                  }}
                />
              </div>

              <div className="attendance-topic-actions">
                <button
                  type="button"
                  onClick={() => {
                    topicDraftEdited.current = true;
                    const subtopicless = filteredChapters.flatMap(c =>
                      visibleTopicsForChapter(c.id).filter(t => (topicSubtopicsMap[t.id] ?? []).length === 0).map(t => String(t.id))
                    );
                    const visibleSubs = filteredChapters.flatMap(c =>
                      visibleTopicsForChapter(c.id).flatMap(t => visibleSubtopicsForTopic(String(t.id)).map(st => String(st.id)))
                    );
                    setSelectedTopicIds(new Set(subtopicless));
                    setSelectedSubtopicIds(new Set(visibleSubs));
                    setInProgressSubtopicIds(new Set());
                  }}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: "1px solid #e2e8f0",
                    background: "#fff",
                    fontSize: ".75rem",
                    color: "#475569",
                    cursor: "pointer"
                  }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    topicDraftEdited.current = true;
                    setSelectedTopicIds(new Set());
                    setSelectedSubtopicIds(new Set());
                    setInProgressSubtopicIds(new Set());
                  }}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: "1px solid #e2e8f0",
                    background: "#fff",
                    fontSize: ".75rem",
                    color: "#dc2626",
                    cursor: "pointer"
                  }}
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={filteredChapters.length === 0}
                  onClick={() => setExpandedChapters(new Set(allChaptersExpanded ? [] : filteredChapters.map(chapter => chapter.id)))}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: "1px solid #e2e8f0",
                    background: "#fff",
                    fontSize: ".75rem",
                    color: "#0369a1",
                    cursor: "pointer"
                  }}
                >
                  {allChaptersExpanded ? "Collapse All" : "Expand All"}
                </button>
              </div>
            </div>

            {filteredChapters.length > 0 ? (
              <div className="attendance-topic-tree">
                {filteredChapters.map(chapter => {
                  const allChapterTopics = chapterTopicsMap[chapter.id] ?? [];
                  const topics = visibleTopicsForChapter(chapter.id);
                  const allTopicsChecked =
                    topics.length > 0 &&
                    topics.every(t =>
                      (topicSubtopicsMap[t.id] ?? []).length === 0
                        ? selectedTopicIds.has(String(t.id))
                        : visibleSubtopicsForTopic(String(t.id)).every(st => selectedSubtopicIds.has(String(st.id)))
                    );
                  const chapterProgress = isRevision ? null : deriveChapterStatus(
                    allChapterTopics,
                    topicSubtopicsMap,
                    effectiveCompletedSubtopicIds,
                    effectiveInProgressSubtopicIds,
                    effectiveCompletedTopicsWithoutSubtopics,
                    priorProgress.inProgressTopicIds
                  );
                  const someTopicsChecked = chapterProgress
                    ? chapterProgress.status !== "not_started"
                    : topics.some(t => selectedTopicIds.has(t.id) || visibleSubtopicsForTopic(t.id).some(st => selectedSubtopicIds.has(st.id)));
                  const isExpanded = expandedChapters.has(chapter.id);

                  return (
                    <div
                      key={chapter.id}
                      className="attendance-topic-chapter"
                    >
                      {/* Chapter Row with Tick Box */}
                      <div className="attendance-chapter-row" style={{
                        background: chapterProgress?.status === "completed" ? "#f0fdf4" : someTopicsChecked ? "var(--cobalt-soft)" : "#fff",
                        borderBottom: isExpanded && topics.length > 0 ? "1px solid #f1f5f9" : "none"
                      }}>
                        <button
                          className="attendance-chapter-expand"
                          type="button"
                          aria-label={`Topics in ${chapter.name}`}
                          aria-expanded={isExpanded}
                          onClick={() => {
                            const next = new Set(expandedChapters);
                            if (isExpanded) next.delete(chapter.id);
                            else next.add(chapter.id);
                            setExpandedChapters(next);
                          }}
                        >
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>

                        <button
                          className="attendance-topic-select"
                          type="button"
                          role="checkbox"
                          aria-checked={allTopicsChecked ? true : someTopicsChecked ? "mixed" : false}
                          onClick={() => toggleChapter(chapter.id)}
                          style={{ fontWeight: 700, fontSize: ".86rem", color: "var(--ink)" }}
                        >
                          <span aria-hidden="true" className="attendance-topic-check" style={{
                            width: 20,
                            height: 20,
                            borderColor: allTopicsChecked || someTopicsChecked ? "var(--cobalt)" : undefined,
                            background: allTopicsChecked ? "var(--cobalt)" : someTopicsChecked ? "var(--cobalt-tint)" : undefined,
                          }}>
                            {allTopicsChecked && <Check size={14} strokeWidth={3} />}
                            {someTopicsChecked && !allTopicsChecked && <span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--cobalt)" }} />}
                          </span>
                          <span>{String(chapter.name)}</span>
                        </button>

                        <div className="attendance-topic-meta">
                          {chapterProgress?.status === "completed" ? (
                            <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                              Completed
                            </span>
                          ) : chapterProgress?.status === "in_progress" ? (
                            <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                              In Progress ({chapterProgress.completedTopics}/{chapterProgress.totalTopics})
                            </span>
                          ) : null}
                          <span style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                            {topics.length} {topics.length === 1 ? "topic" : "topics"}
                          </span>
                        </div>
                      </div>

                      {/* Topics List */}
                      {isExpanded && topics.length > 0 && (
                        <div className="attendance-chapter-topics">
                          {topics.map(topic => {
                            const allTopicSubtopics = topicSubtopicsMap[topic.id] ?? [];
                            const subtopics = visibleSubtopicsForTopic(String(topic.id));
                            const topicStatus = isRevision ? null : deriveTopicStatus(
                              String(topic.id),
                              allTopicSubtopics,
                              effectiveCompletedSubtopicIds,
                              effectiveInProgressSubtopicIds,
                              effectiveCompletedTopicsWithoutSubtopics,
                              priorProgress.inProgressTopicIds
                            );
                            const isTopicChecked = topicStatus === "completed" || selectedTopicIds.has(topic.id) ||
                              (subtopics.length > 0 && subtopics.every(st => selectedSubtopicIds.has(st.id)));
                            const isMixed = !isTopicChecked && (isRevision
                              ? subtopics.some(st => selectedSubtopicIds.has(st.id))
                              : topicStatus === "in_progress");

                            return (
                              <div key={topic.id} style={{ display: "flex", flexDirection: "column" }}>
                                {/* Topic Row with Tick Box */}
                                <div className="attendance-topic-row" style={{
                                  background: topicStatus === "completed" ? "#f0fdf4" : topicStatus === "in_progress" ? "#fffbeb" : "transparent",
                                  borderRadius: 4
                                }}>
                                  <button
                                    className="attendance-topic-select"
                                    type="button"
                                    role="checkbox"
                                    aria-checked={isMixed ? "mixed" : isTopicChecked}
                                    onClick={() => toggleTopic(topic.id)}
                                    style={{
                                      fontSize: ".84rem",
                                      fontWeight: isTopicChecked || topicStatus === "in_progress" ? 600 : 500,
                                      color: topicStatus === "completed" ? "#15803d" : topicStatus === "in_progress" ? "#b45309" : "#334155",
                                    }}
                                  >
                                    <span aria-hidden="true" className="attendance-topic-check" style={{
                                      width: 18,
                                      height: 18,
                                      borderColor: isTopicChecked ? "#16a34a" : topicStatus === "in_progress" ? "#d97706" : undefined,
                                      background: isTopicChecked ? "#16a34a" : topicStatus === "in_progress" ? "#fef3c7" : undefined,
                                    }}>
                                      {isTopicChecked && <Check size={12} strokeWidth={3} />}
                                      {isMixed && <span style={{ width: 8, height: 8, borderRadius: 2, background: isRevision ? "var(--cobalt)" : "#d97706" }} />}
                                    </span>
                                    <span>{String(topic.name)}</span>
                                  </button>

                                  {!isRevision && (topicStatus !== "not_started" || Boolean(topic.estimated_minutes)) && (
                                    <div className="attendance-topic-meta">
                                      {topicStatus === "completed" && (
                                        <span style={{ fontSize: ".7rem", fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>
                                          Completed
                                        </span>
                                      )}
                                      {topicStatus === "in_progress" && (
                                        <span style={{ fontSize: ".7rem", fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#b45309" }}>
                                          In Progress
                                        </span>
                                      )}
                                      {Boolean(topic.estimated_minutes) && (
                                        <span style={{ fontSize: ".72rem", color: "var(--muted)" }}>
                                          {String(topic.estimated_minutes)}m
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {/* Subtopics List */}
                                {subtopics.length > 0 && (
                                  <div className="attendance-subtopic-list">
                                    {subtopics.map(subtopic => {
                                      const subId = String(subtopic.id);
                                      const isSubChecked = selectedSubtopicIds.has(subId);
                                      const isSubInProgress = inProgressSubtopicIds.has(subId);
                                      const wasStartedEarlier = !isRevision && priorProgress.inProgressSubtopicIds.has(subId) && !sessionOwnSubtopicIds.has(subId);

                                      return (
                                        <div
                                          key={subtopic.id}
                                          className="attendance-subtopic-row"
                                          style={{
                                            background: isSubChecked ? "#eff6ff" : isSubInProgress ? "#fffbeb" : "transparent",
                                            borderRadius: 4
                                          }}
                                        >
                                          <button
                                            className="attendance-topic-select"
                                            type="button"
                                            role="checkbox"
                                            aria-checked={isSubChecked}
                                            onClick={() => toggleSubtopic(subId)}
                                            style={{
                                              fontSize: ".8rem",
                                              fontWeight: isSubChecked || isSubInProgress ? 600 : 400,
                                              color: isSubChecked ? "#0369a1" : isSubInProgress ? "#b45309" : "#475569",
                                            }}
                                          >
                                            <span aria-hidden="true" className="attendance-topic-check" style={{
                                              width: 16,
                                              height: 16,
                                              borderColor: isSubChecked ? "#0284c7" : undefined,
                                              background: isSubChecked ? "#0284c7" : undefined,
                                            }}>
                                              {isSubChecked && <Check size={11} strokeWidth={3} />}
                                            </span>
                                            <span>
                                              {String(subtopic.name)}
                                              {wasStartedEarlier && !isSubChecked && !isSubInProgress && (
                                                <small style={{ marginLeft: 6, color: "#b45309", fontWeight: 600 }}>
                                                  (In progress earlier)
                                                </small>
                                              )}
                                            </span>
                                          </button>

                                          {!isRevision && <button
                                            className="attendance-subtopic-progress"
                                            type="button"
                                            onClick={() => toggleSubtopicInProgress(topic.id, subId)}
                                            aria-pressed={isSubInProgress}
                                            aria-label={`In Progress: ${subtopic.name}`}
                                            title="Mark subtopic In Progress (taught today, not finished within the day)"
                                            style={{
                                              padding: "2px 8px",
                                              borderRadius: 999,
                                              fontSize: ".72rem",
                                              fontWeight: 700,
                                              cursor: "pointer",
                                              border: isSubInProgress ? "1.5px solid #d97706" : "1px solid #cbd5e1",
                                              background: isSubInProgress ? "#fef3c7" : "#ffffff",
                                              color: isSubInProgress ? "#b45309" : "#64748b",
                                              flexShrink: 0,
                                            }}
                                          >
                                            In Progress
                                          </button>}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : matchingChapters.length > 0 && !topicSearch.trim() ? (
              <div style={{
                padding: "18px 14px",
                textAlign: "center",
                background: "#f0fdf4",
                border: "1px dashed #86efac",
                borderRadius: 8,
                color: "#166534",
                fontSize: ".84rem"
              }}>
                {isRevision
                  ? "No topics or subtopics have been completed for this batch and subject by the selected date."
                  : "All topics and subtopics in this curriculum are marked completed. Edit a previous attendance record if you need to reopen any topic."}
              </div>
            ) : (
              <div style={{
                padding: "18px 14px",
                textAlign: "center",
                background: "#fafafa",
                border: "1px dashed #cbd5e1",
                borderRadius: 8,
                color: "#64748b",
                fontSize: ".84rem"
              }}>
                {isRevision && chapterSearch ? "No completed material matches your search." : (
                  <>No chapters found for <strong>{selectedSubjectName || "this subject"}</strong>{selectedClassObj?.name ? <span> in <strong>{String(selectedClassObj.name)}</strong></span> : ""}. Select a subject and class with curriculum, or manage chapters under <strong>Curriculum &rarr; Chapters</strong>.</>
                )}
              </div>
            )}

            {/* Selected Summary Pill */}
            {taughtSummary && (
              <div style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 6,
                padding: "6px 10px",
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: 6,
                fontSize: ".78rem",
                color: "#166534"
              }}>
                <Check size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                <span><strong>{isRevision ? "Revised" : "Selected to record:"}</strong> {taughtSummary}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Practice Mode Section (Non-lecture activities tiered by Class 6-8 vs Class 9-12) */}
      <div className="practice-mode-card">
        <div
          className="practice-mode-head"
          style={{ borderBottom: showPracticeMode ? "1px solid #e2e8f0" : "none" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="practice-mode-icon">
              <Zap size={15} />
            </span>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, fontSize: ".9rem", color: "#0f172a" }}>
                  Practice Mode
                </span>
                <span className="practice-tier-pill">
                  {practiceConfig.tierLabel}
                </span>
              </div>
              <small style={{ display: "block", fontSize: ".76rem", color: "#64748b" }}>
                Record the activities conducted for each chapter in this session.
              </small>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {validPracticeEntries.length > 0 && (
              <span className="practice-count-pill">
                {validPracticeEntries.length} {validPracticeEntries.length === 1 ? "chapter" : "chapters"} recorded
              </span>
            )}
            <button
              type="button"
              aria-expanded={showPracticeMode}
              onClick={() => setShowPracticeMode(open => !open)}
              className="attendance-topic-picker-toggle"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                background: "#fff",
                fontSize: ".78rem",
                color: "#475569",
                cursor: "pointer"
              }}
            >
              {showPracticeMode ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {showPracticeMode ? "Collapse" : "Select Practice"}
            </button>
          </div>
        </div>

        {showPracticeMode && (
          <div className="practice-mode-body">
            <label className="stack-field">
              Practice chapter
              <select value={practiceChapters.some(chapter => chapter.id === practiceChapterId) ? practiceChapterId : ""}
                onChange={event => selectPracticeChapter(event.target.value)} disabled={!practiceChapters.length}>
                <option value="">Select a chapter</option>
                {practiceChapters.map(chapter => {
                  const count = validPracticeEntries.find(entry => entry.chapter_id === chapter.id)?.activities.length;
                  return <option key={chapter.id} value={chapter.id}>
                    {String(chapter.name)}{count ? ` · ${count} recorded` : ""}
                  </option>;
                })}
              </select>
            </label>
            {unlinkedPractice.length > 0 && <small>Choose a chapter for the existing activities ({unlinkedPractice.join(", ")}).</small>}
            {!practiceChapters.length && <small>No curriculum chapters are available for the selected batch and subject.</small>}
            <div className="practice-mode-grid" role="group" aria-label="Practice mode activities">
              {practiceConfig.activities.map(activity => {
                const isSelected = activePracticeModes.includes(activity);
                const Icon =
                  activity === "Problem Solving"
                    ? Zap
                    : activity === "Activity"
                    ? Layers
                    : activity === "Self Study"
                    ? BookOpen
                    : activity === "Revision"
                    ? RotateCcw
                    : activity === "Class Test"
                    ? ClipboardCheck
                    : activity === "Library"
                    ? BookMarked
                    : Edit3;

                return (
                  <button
                    key={activity}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={!practiceChapters.some(chapter => chapter.id === practiceChapterId)}
                    onClick={() => togglePracticeMode(activity)}
                    className={"practice-mode-chip" + (isSelected ? " active" : "")}
                  >
                    <span className="practice-chip-check">
                      {isSelected ? <Check size={13} strokeWidth={3} /> : <Icon size={14} />}
                    </span>
                    <span className="practice-chip-label">{activity}</span>
                  </button>
                );
              })}
            </div>

            {activePracticeModes.length > 0 && (
              <div className="practice-selected-summary">
                <Check size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                <span><strong>Practice Mode to record:</strong> {activePracticeModes.join(", ")}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedBatch ? (
        students.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* =========================================================================
                SEPARATE SECTION: CLASS ASSIGNMENT & SUBMISSION TRACKING
               ========================================================================= */}
            <div className="attendance-assignment-card" style={{
              display: "flex",
              flexDirection: "column",
              gap: 12,
              padding: "14px 16px",
              background: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#fffbeb" : "var(--cobalt-soft)") : "#f8fafc",
              border: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "1.5px solid #fde68a" : "1.5px solid var(--cobalt-line)") : "1px solid #e2e8f0",
              borderRadius: 10,
              transition: "all 0.2s ease"
            }}>
              {/* Header row */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#fef3c7" : "var(--cobalt-tint)") : "#f1f5f9",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#d97706" : "var(--cobalt)") : "#64748b"
                  }}>
                    <ClipboardList size={18} />
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: ".92rem", fontWeight: 800, color: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#92400e" : "var(--cobalt-dark)") : "#1e293b" }}>
                      Assignment & Submission Tracking
                    </h4>
                  </div>
                </div>

                {/* Late submission toggle (reveals past-due assignments) */}
                {pastDueAssignments.length > 0 && (
                  <label style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 8,
                    border: allowLateSubmission ? "1.5px solid #f59e0b" : "1px solid #cbd5e1",
                    background: allowLateSubmission ? "#fef3c7" : "#fff",
                    color: allowLateSubmission ? "#b45309" : "#475569",
                    fontSize: ".8rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                    userSelect: "none"
                  }}>
                    <input
                      type="checkbox"
                      checked={allowLateSubmission}
                      onChange={e => {
                        const checked = e.target.checked;
                        setAllowLateSubmission(checked);
                        if (!checked && selectedAssignmentId && pastDueAssignments.some(a => a.id === selectedAssignmentId)) {
                          setSelectedAssignmentId("");
                        }
                      }}
                      style={{ width: 14, height: 14, accentColor: "#d97706", cursor: "pointer" }}
                    />
                    <span>Allow Late Submissions ({pastDueAssignments.length} past-due)</span>
                  </label>
                )}
              </div>

              {/* Controls row */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                <label className="attendance-assignment-field">
                  <span>Assignment given</span>
                  <select
                    value={selectedAssignmentId}
                    onChange={e => {
                      const val = e.target.value;
                      setSelectedAssignmentId(val);
                      const chosen = batchAssignments.find(a => a.id === val);
                      if (chosen && String(chosen.due_on) < day) {
                        setAllowLateSubmission(true);
                      }
                    }}
                    disabled={!selectedBatch}
                    style={{
                      border: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "2px solid #d97706" : "2px solid var(--cobalt)") : "1px solid #cbd5e1",
                      color: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#92400e" : "var(--cobalt-dark)") : "#0f172a",
                    }}
                  >
                    <option value="">
                      {batchAssignments.length === 0
                        ? "No assignments for this batch"
                        : "No assignment selected"}
                    </option>
                    {activeAssignments.map(a => {
                      const subName = getAssignmentSubjectName(a);
                      const prefix = subName ? `[${subName}] ` : "";
                      return (
                        <option key={a.id} value={a.id}>
                          {prefix}{String(a.title)} (Due: {String(a.due_on)})
                        </option>
                      );
                    })}
                    {pastDueAssignments.length > 0 && (
                      <optgroup label="Past Due Assignments (Late Submission)">
                        {pastDueAssignments.map(a => {
                          const subName = getAssignmentSubjectName(a);
                          const prefix = subName ? `[${subName}] ` : "";
                          return (
                            <option key={a.id} value={a.id}>
                              {prefix}{String(a.title)} (⚠️ Past Due: {String(a.due_on)} — Late Submission)
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>
                </label>

                {/* Quick actions if assignment is selected */}
                {selectedAssignment && (
                  <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => markAssignmentSubmissions(students.map(student => student.id), true)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "7px 12px",
                        borderRadius: 7,
                        border: isCurrentAssignmentPastDue ? "1px solid #d97706" : "1px solid var(--cobalt)",
                        background: isCurrentAssignmentPastDue ? "#fffbeb" : "var(--cobalt-soft)",
                        color: isCurrentAssignmentPastDue ? "#b45309" : "var(--cobalt-dark)",
                        fontSize: ".8rem",
                        fontWeight: 700,
                        cursor: "pointer"
                      }}
                    >
                      {isCurrentAssignmentPastDue ? <Clock size={13} /> : <Check size={13} />}
                      {isCurrentAssignmentPastDue ? "Mark All Late" : "Mark All Submitted"}
                    </button>
                    <button
                      type="button"
                      onClick={() => markAssignmentSubmissions(students.map(student => student.id), false)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "7px 12px",
                        borderRadius: 7,
                        border: "1px solid #cbd5e1",
                        background: "#fff",
                        color: "#64748b",
                        fontSize: ".8rem",
                        fontWeight: 600,
                        cursor: "pointer"
                      }}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {/* Assignment Status Banner */}
              {selectedAssignment && (
                <div style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "10px 14px",
                  background: "#fff",
                  border: isCurrentAssignmentPastDue ? "1px solid #fde68a" : "1px solid var(--cobalt-tint)",
                  borderRadius: 8
                }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    {assignmentTypeBadge(parseAssignmentMeta(selectedAssignment).kind)}
                    {getAssignmentSubjectName(selectedAssignment) && (
                      <span style={{ fontSize: ".76rem", fontWeight: 700, padding: "2px 8px", borderRadius: 6, background: "#f1f5f9", color: "#475569" }}>
                        {getAssignmentSubjectName(selectedAssignment)}
                      </span>
                    )}
                    <strong style={{ fontSize: ".88rem", color: "#0f172a" }}>
                      {String(selectedAssignment.title)}
                    </strong>
                    <span style={{ fontSize: ".8rem", color: "#64748b" }}>
                      Assigned: {String(selectedAssignment.assigned_on)}
                    </span>
                    <span style={{ fontSize: ".8rem", color: "#64748b" }}>•</span>
                    <span style={{ fontSize: ".8rem", color: "#64748b" }}>
                      Due: {String(selectedAssignment.due_on)}
                    </span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    {isCurrentAssignmentPastDue ? (
                      <span style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "#fffbeb",
                        color: "#b45309",
                        border: "1px solid #fde68a",
                        fontSize: ".76rem",
                        fontWeight: 750
                      }}>
                        <AlertTriangle size={12} /> Past Due (Late Submission Mode)
                      </span>
                    ) : (
                      <span style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "#f0fdf4",
                        color: "#15803d",
                        border: "1px solid #bbf7d0",
                        fontSize: ".76rem",
                        fontWeight: 750
                      }}>
                        <CheckCircle2 size={12} /> Active (Due {String(selectedAssignment.due_on)})
                      </span>
                    )}

                    <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#334155" }}>
                      {assignmentSubmittedCount} / {students.length} Submitted
                      {assignmentLateCount > 0 && ` (${assignmentLateCount} Late)`}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Summary & Search Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, padding: "8px 12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: ".84rem" }}>
                <span style={{ color: "#334155" }}>Total: <strong>{students.length}</strong></span>
                <span style={{ color: "#16a34a", fontWeight: 600 }}>Present: <strong>{presentCount}</strong></span>
                <span style={{ color: "#dc2626", fontWeight: 600 }}>Absent: <strong>{absentCount}</strong></span>
                <span style={{ color: "#d97706", fontWeight: 600 }}>Late: <strong>{lateCount}</strong></span>
                <span style={{ color: "#2563eb", fontWeight: 600 }}>Attentive: <strong>{attentiveCount}</strong></span>
                <span style={{ color: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#d97706" : "var(--cobalt)") : "#94a3b8", fontWeight: 600 }}>
                  Submitted: <strong>{assignmentSubmittedCount}</strong>
                  {assignmentLateCount > 0 && <span style={{ color: "#d97706", fontSize: ".76rem", marginLeft: 4 }}>({assignmentLateCount} Late)</span>}
                  {!selectedAssignmentId && <span style={{ color: "#94a3b8", fontSize: ".74rem", marginLeft: 4 }}>(Locked)</span>}
                </span>
                {unmarkedCount > 0 && <span style={{ color: "#e11d48", fontWeight: 600 }}>Unmarked: <strong>{unmarkedCount}</strong></span>}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, minWidth: 0 }}>
                <div style={{ position: "relative", width: 170, maxWidth: "100%" }}>
                  <Search size={14} style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
                  <input
                    placeholder="Search student or roll…"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    style={{ paddingLeft: 26, fontSize: ".8rem", height: 30, borderRadius: 6, border: "1px solid #cbd5e1", width: "100%" }}
                  />
                </div>
                <button
                  type="button"
                  onClick={markAllPresent}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "5px 12px",
                    borderRadius: 6,
                    border: "1px solid #16a34a",
                    background: "#f0fdf4",
                    color: "#15803d",
                    fontSize: ".82rem",
                    fontWeight: 600,
                    cursor: "pointer"
                  }}
                >
                  <Check size={14} /> Mark all present
                </button>
              </div>
            </div>

            {/* Attendance Table (EXACT Match to Image 2) */}
            <div className="attendance-roster-box" style={{ border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.03)" }}>
              {/* Table Header */}
              <div className="attendance-roster-head" style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", fontWeight: 700, fontSize: ".88rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    type="button"
                    onClick={markAllPresent}
                    title="Mark all present"
                    style={{ border: "none", background: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center" }}
                  >
                    <div style={{ width: 22, height: 22, borderRadius: 5, background: "var(--cobalt)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
                      <Check size={14} strokeWidth={3} />
                    </div>
                  </button>
                  <span style={{ color: "#0f172a", fontWeight: 700 }}>Student Name</span>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, color: "#16a34a", fontWeight: 700 }}>
                  <Check size={16} strokeWidth={3} /> Present
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, color: "#dc2626", fontWeight: 700 }}>
                  <X size={16} strokeWidth={3} /> Absent
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, color: "#d97706", fontWeight: 700 }}>
                  <Clock size={15} strokeWidth={2.5} /> Late
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, color: "#2563eb", fontWeight: 700 }}>
                  <Sparkles size={15} strokeWidth={2.5} /> Attentive
                </div>

                <div style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  color: selectedAssignmentId ? (isCurrentAssignmentPastDue ? "#d97706" : "var(--cobalt)") : "#94a3b8",
                  fontWeight: 700
                }}>
                  <FileCheck size={15} strokeWidth={2.5} />
                  <span>Assignment</span>
                  {!selectedAssignmentId && (
                    <span style={{
                      fontSize: ".68rem",
                      background: "#f1f5f9",
                      color: "#64748b",
                      padding: "1px 5px",
                      borderRadius: 4,
                      fontWeight: 700,
                      border: "1px solid #cbd5e1"
                    }}>
                      Locked
                    </span>
                  )}
                </div>
              </div>

              {/* Table Body Rows */}
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                {filteredStudents.map((student, idx) => {
                  const currentStatus = roster[student.id]?.status;
                  const isPresent = currentStatus === "present";
                  const isAbsent = currentStatus === "absent";
                  const isLate = currentStatus === "late";
                  const isAttentive = Boolean(roster[student.id]?.attentive);
                  const workStatus = submissionStatus(student.id);
                  const isSubmitted = isSubmittedAssignment(workStatus);
                  const isStudentLateSubmission = workStatus === "late";
                  const SubmissionIcon = isStudentLateSubmission ? Clock : isSubmitted ? Check : Square;
                  const submissionLabel = isStudentLateSubmission ? "Late" : isSubmitted ? "Submitted" : "Not Submitted";
                  const rollCode = student.admission_number || `ST${1001 + idx}`;
                  const visibleAssignmentCount = batchAssignments.length;
                  const studentSubmittedCount = studentSubmittedCounts.get(String(student.id)) ?? 0;
                  const studentAlert = absenceAlerts.get(String(student.id));
                  const alertMeta = studentAlert ? formatAbsenceAlert(studentAlert, selectedSubject) : null;
                  const showAbsenceAlert = alertMeta && !isPresent && !(isLate && lateCountsAsPresent);

                  return (
                    <div
                      key={student.id}
                      className={"attendance-roster-row" + (showAbsenceAlert ? " absence-alert-row" : "")}
                      style={{
                        borderBottom: "1px solid #f1f5f9",
                        background: showAbsenceAlert ? "#fef2f2" : idx % 2 === 0 ? "#ffffff" : "#fbfcfe",
                        boxShadow: showAbsenceAlert ? "inset 4px 0 0 #dc2626" : undefined,
                        transition: "background 0.15s ease"
                      }}
                    >
                      {/* Student info */}
                      <div className="attendance-student-cell">
                        <div style={{ width: 22, height: 22, borderRadius: 5, background: currentStatus ? "var(--cobalt)" : showAbsenceAlert ? "#fca5a5" : "#e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", flexShrink: 0 }}>
                          {currentStatus ? <Check size={14} strokeWidth={3} /> : null}
                        </div>
                        <span style={{ fontSize: ".85rem", fontWeight: 600, color: showAbsenceAlert ? "#b91c1c" : "#64748b", minWidth: 64 }}>
                          {String(rollCode)}
                        </span>
                        <strong
                          className={showAbsenceAlert ? "absence-alert-name" : undefined}
                          style={{ fontSize: ".92rem", color: showAbsenceAlert ? "#b91c1c" : "#0f172a", overflowWrap: "anywhere", flex: "1 1 auto", minWidth: 0 }}
                          title={showAbsenceAlert ? alertMeta?.title : undefined}
                        >
                          {String(student.name)}
                          {showAbsenceAlert && (
                            <small style={{ display: "block", fontSize: ".72rem", fontWeight: 600 }}>
                              {alertMeta.badge}
                            </small>
                          )}
                        </strong>
                        <span
                            title={`Submitted ${studentSubmittedCount} of ${visibleAssignmentCount} recent assignments`}
                            aria-label={`Submitted ${studentSubmittedCount} of ${visibleAssignmentCount} assignments`}
                            style={{
                              flexShrink: 0,
                              whiteSpace: "nowrap",
                              marginLeft: "auto",
                              fontSize: ".74rem",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: 999,
                              background: visibleAssignmentCount > 0 && studentSubmittedCount === visibleAssignmentCount ? "#dcfce7" : studentSubmittedCount > 0 ? "var(--cobalt-soft)" : "#f1f5f9",
                              color: visibleAssignmentCount > 0 && studentSubmittedCount === visibleAssignmentCount ? "#15803d" : studentSubmittedCount > 0 ? "var(--cobalt-dark)" : "#64748b",
                              border: visibleAssignmentCount > 0 && studentSubmittedCount === visibleAssignmentCount ? "1px solid #bbf7d0" : studentSubmittedCount > 0 ? "1px solid var(--cobalt-line)" : "1px solid #e2e8f0",
                            }}
                          >
                            {studentSubmittedCount}/{visibleAssignmentCount}
                        </span>
                      </div>

                      {/* Present Checkbox Button (Green matching Image 2) */}
                      <div className="attendance-control-cell">
                        <span className="attendance-mobile-label">Present</span>
                        <button
                          type="button"
                          onClick={() => setStudentStatus(student.id, "present")}
                          title={"Mark " + student.name + " Present"}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 6,
                            border: isPresent ? "2px solid #16a34a" : "2px solid #cbd5e1",
                            background: isPresent ? "#16a34a" : "#fff",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            boxShadow: isPresent ? "0 2px 4px rgba(22,163,74,0.3)" : "none"
                          }}
                        >
                          {isPresent && <Check size={16} strokeWidth={3} style={{ color: "#fff" }} />}
                        </button>
                      </div>

                      {/* Absent Checkbox Button (Red matching Image 2) */}
                      <div className="attendance-control-cell">
                        <span className="attendance-mobile-label">Absent</span>
                        <button
                          type="button"
                          onClick={() => setStudentStatus(student.id, "absent")}
                          title={"Mark " + student.name + " Absent"}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 6,
                            border: isAbsent ? "2px solid #dc2626" : "2px solid #cbd5e1",
                            background: isAbsent ? "#dc2626" : "#fff",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            boxShadow: isAbsent ? "0 2px 4px rgba(220,38,38,0.3)" : "none"
                          }}
                        >
                          {isAbsent && <Check size={16} strokeWidth={3} style={{ color: "#fff" }} />}
                        </button>
                      </div>

                      {/* Late Checkbox Button (Amber/Orange) */}
                      <div className="attendance-control-cell">
                        <span className="attendance-mobile-label">Late</span>
                        <button
                          type="button"
                          onClick={() => setStudentStatus(student.id, "late")}
                          title={"Mark " + student.name + " Late"}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 6,
                            border: isLate ? "2px solid #d97706" : "2px solid #cbd5e1",
                            background: isLate ? "#d97706" : "#fff",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            boxShadow: isLate ? "0 2px 4px rgba(217,119,6,0.3)" : "none"
                          }}
                        >
                          {isLate && <Check size={16} strokeWidth={3} style={{ color: "#fff" }} />}
                        </button>
                      </div>

                      {/* Attentive Checkbox Button (Royal Blue matching Image 2) */}
                      <div className="attendance-control-cell">
                        <span className="attendance-mobile-label">Attentive</span>
                        <button
                          type="button"
                          onClick={() => toggleAttentive(student.id)}
                          title={"Toggle Attentive for " + student.name}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 6,
                            border: isAttentive ? "2px solid #2563eb" : "2px solid #cbd5e1",
                            background: isAttentive ? "#2563eb" : "#fff",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            boxShadow: isAttentive ? "0 2px 4px rgba(37,99,235,0.3)" : "none"
                          }}
                        >
                          {isAttentive && <Check size={16} strokeWidth={3} style={{ color: "#fff" }} />}
                        </button>
                      </div>

                      {/* Assignment Submitted Column (Disabled if no assignment, marks Late if past due) */}
                      <div className="attendance-control-cell attendance-assignment-cell">
                        <span className="attendance-mobile-label">Work</span>
                        {!selectedAssignmentId ? (
                          <button
                            type="button"
                            disabled={true}
                            title="No assignment selected. Select an assignment in the Assignment Tracking section above to enable marking."
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 4,
                              padding: "5px 12px",
                              borderRadius: 6,
                              border: "1.5px dashed #cbd5e1",
                              background: "#f8fafc",
                              color: "#94a3b8",
                              fontSize: ".78rem",
                              fontWeight: 600,
                              cursor: "not-allowed",
                              opacity: 0.65,
                              userSelect: "none"
                            }}
                          >
                            <Square size={13} /> Locked
                          </button>
                        ) : !eligibleAssignmentStudentIds.has(String(student.id)) ? (
                          <button
                            type="button"
                            disabled={true}
                            title={`Student enrolled after this assignment date (${String(selectedAssignment?.assigned_on ?? "").slice(0, 10)})`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 4,
                              padding: "5px 10px",
                              borderRadius: 6,
                              border: "1.5px dashed #cbd5e1",
                              background: "#f8fafc",
                              color: "#94a3b8",
                              fontSize: ".75rem",
                              fontWeight: 600,
                              cursor: "not-allowed",
                              opacity: 0.75,
                              userSelect: "none"
                            }}
                          >
                            Not enrolled
                          </button>
                        ) : (
                          <div className="attendance-submission-controls">
                            <button
                              type="button"
                              onClick={() => markAssignmentSubmissions([student.id], true)}
                              title={
                                isSubmitted
                                  ? (isStudentLateSubmission ? "Marked Late Submission" : "Marked Submitted")
                                  : (isCurrentAssignmentPastDue ? "Click to mark Late Submission" : "Click to mark Submitted")
                              }
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 5,
                                padding: "5px 12px",
                                borderRadius: 6,
                                fontSize: ".8rem",
                                fontWeight: 700,
                                cursor: "pointer",
                                transition: "all 0.15s ease",
                                border: isSubmitted
                                  ? (isStudentLateSubmission ? "1.5px solid #d97706" : "1.5px solid var(--cobalt)")
                                  : "1.5px solid #cbd5e1",
                                background: isSubmitted
                                  ? (isStudentLateSubmission ? "#fffbeb" : "var(--cobalt-soft)")
                                  : "#ffffff",
                                color: isSubmitted
                                  ? (isStudentLateSubmission ? "#b45309" : "var(--cobalt-dark)")
                                  : "#64748b",
                                boxShadow: isSubmitted
                                  ? (isStudentLateSubmission ? "0 1px 3px rgba(217,119,6,0.2)" : "0 1px 3px rgba(29, 78, 216,0.2)")
                                  : "none"
                              }}
                            >
                              <SubmissionIcon size={13} aria-hidden="true" />
                              {submissionLabel}
                            </button>
                            {isSubmitted && (
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`Undo submission for ${student.name}`}
                                title="Undo submission"
                                onClick={() => markAssignmentSubmissions([student.id], false)}
                              >
                                <RotateCcw size={14} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Additional remarks / Homework notes */}
            <label className="attendance-notes-field">
              <span>Additional remarks or homework (optional)</span>
              <input
                type="text"
                placeholder="e.g. Completed exercise 1.2, assigned Q3-Q6 as homework (optional)"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                style={{ height: 34, fontSize: ".85rem", borderRadius: 6, border: "1px solid #cbd5e1", padding: "0 10px", width: "100%" }}
              />
            </label>
          </div>
        ) : (
          <div style={{ padding: "30px 20px", textAlign: "center", background: "#fafafa", border: "1px dashed #cbd5e1", borderRadius: 8, color: "#64748b" }}>
            <p style={{ margin: 0, fontWeight: 600 }}>No students found in this roster.</p>
            <small style={{ fontSize: ".8rem" }}>Ensure students are enrolled in this batch under Students &rarr; Batches.</small>
          </div>
        )
      ) : (
        <div style={{ padding: "34px 20px", textAlign: "center", background: "#f8fafc", border: "1px dashed #cbd5e1", borderRadius: 8, color: "#64748b" }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: ".95rem", color: "#334155" }}>Select a Class and Batch above to load students</p>
          <small style={{ fontSize: ".84rem", color: "#64748b" }}>Staff can choose any class, batch, and date to mark attendance, attentive status, and assignment submissions.</small>
        </div>
      )}

      {notice && <Notice type="error">{notice}</Notice>}

      {/* Delete Confirmation Banner */}
      {showDeleteConfirm && (
        <div style={{
          padding: 16,
          background: "#fef2f2",
          border: "1.5px solid #f87171",
          borderRadius: 10,
          display: "flex",
          flexDirection: "column",
          gap: 10
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#991b1b", fontWeight: 700 }}>
            <AlertCircle size={20} />
            <span>Confirm Deletion of Attendance Record</span>
          </div>
          <p style={{ margin: 0, fontSize: ".88rem", color: "#7f1d1d", lineHeight: 1.5 }}>
            Are you sure you want to delete the attendance record for <strong>{day}</strong>? This will permanently delete all student attendance marks, attentiveness, and topic coverage recorded for this session.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setShowDeleteConfirm(false)}
              disabled={deleteBusy}
              style={{ padding: "6px 14px", fontSize: ".85rem" }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteSession}
              disabled={deleteBusy}
              style={{
                padding: "6px 16px",
                borderRadius: 6,
                fontWeight: 600,
                fontSize: ".85rem",
                background: "#dc2626",
                color: "#fff",
                border: "none",
                cursor: deleteBusy ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5
              }}
            >
              <Trash2 size={14} /> {deleteBusy ? "Deleting..." : "Permanently Delete"}
            </button>
          </div>
        </div>
      )}

      {/* Footer Actions (Image 2 style: Delete Record on Left + Cancel + Save Attendance button on Right) */}
      <div className="form-actions" style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, marginTop: 6 }}>
        {activeSessionId && !showDeleteConfirm && (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            disabled={busy || deleteBusy}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "9px 18px",
              borderRadius: 8,
              fontWeight: 600,
              fontSize: ".88rem",
              color: "#dc2626",
              background: "#fff5f5",
              border: "1px solid #fecaca",
              cursor: busy || deleteBusy ? "not-allowed" : "pointer",
              marginRight: "auto"
            }}
          >
            <Trash2 size={15} /> Delete Session
          </button>
        )}
        <button
          type="button"
          className="button button-secondary"
          onClick={close}
          disabled={busy || deleteBusy}
          style={{ padding: "9px 24px", borderRadius: 8, fontWeight: 600, fontSize: ".9rem" }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || deleteBusy || (selectedBatch ? students.length === 0 : !hasNamedBatches)}
          style={{
            padding: "9px 28px",
            borderRadius: 8,
            fontWeight: 600,
            fontSize: ".92rem",
            background: "var(--cobalt)",
            color: "#ffffff",
            border: "none",
            cursor: busy || deleteBusy || (selectedBatch ? students.length === 0 : !hasNamedBatches) ? "not-allowed" : "pointer",
            opacity: busy || deleteBusy || (selectedBatch ? students.length === 0 : !hasNamedBatches) ? 0.6 : 1,
            boxShadow: "0 2px 6px rgba(29, 78, 216,0.35)",
            transition: "all 0.15s ease"
          }}
        >
          {busy ? "Saving..." : entry ? "Update Attendance" : "Save Attendance"}
        </button>
      </div>
    </div>
  );
}

export { parseAssignmentMeta, type AssignmentType };

export function assignmentTypeBadge(kind: string) {
  const k = kind?.toLowerCase() ?? "";
  if (k === "seminar") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", border: "1px solid var(--cobalt-line)", fontSize: ".76rem", fontWeight: 750 }}>
        <Presentation size={12} /> Seminar
      </span>
    );
  }
  if (k === "quiz") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", fontSize: ".76rem", fontWeight: 750 }}>
        <HelpCircle size={12} /> Quiz
      </span>
    );
  }
  if (k === "project") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3", fontSize: ".76rem", fontWeight: 750 }}>
        <Layers size={12} /> Project
      </span>
    );
  }
  if (k === "homework") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0", fontSize: ".76rem", fontWeight: 750 }}>
        <BookMarked size={12} /> Homework
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, background: "#fffbeb", color: "#b45309", border: "1px solid #fde68a", fontSize: ".76rem", fontWeight: 750 }}>
      <FileText size={12} /> Written Assignment
    </span>
  );
}

function submissionDateBadge(dueDate: string) {
  if (!dueDate) return null;
  const today = new Date().toISOString().split("T")[0];
  if (dueDate < today) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1px 6px", borderRadius: 4, background: "#fef2f2", color: "#dc2626", fontSize: ".72rem", fontWeight: 700 }}>
        Past Due
      </span>
    );
  }
  if (dueDate === today) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1px 6px", borderRadius: 4, background: "#fffbeb", color: "#b45309", fontSize: ".72rem", fontWeight: 700 }}>
        Due Today
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1px 6px", borderRadius: 4, background: "#f0fdf4", color: "#166534", fontSize: ".72rem", fontWeight: 600 }}>
      Active
    </span>
  );
}

export function ClassSessionAssignmentEditor({
  data,
  entry,
  run,
  close,
  role = "staff",
  staffId = null,
  userName = ""
}: {
  data: Data;
  entry?: Item;
  run: RunCommand;
  close: () => void;
  role?: Role;
  staffId?: string | null;
  userName?: string;
}) {
  const isAdmin = role === "admin";
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const todaysDate = dateKey(new Date(), timezone);

  const existingMeta = useMemo(() => {
    if (!entry) return { kind: "written_assignment", subtopicIds: [] as string[], detailsText: "", batchId: "", classId: "", subjectId: "" };
    return parseAssignmentMeta(entry);
  }, [entry]);

  const initialStaffAsgn = useMemo(() => {
    if (!entry?.staff_assignment_id) return null;
    return list(data, "staff_assignments").find(a => a.id === entry.staff_assignment_id) ?? null;
  }, [entry, data]);

  const allStaff = list(data, "staff");
  const currentStaff = useMemo(() => {
    if (staffId) return allStaff.find(s => s.id === staffId);
    if (initialStaffAsgn?.staff_id) return allStaff.find(s => s.id === initialStaffAsgn.staff_id);
    if (userName) return allStaff.find(s => s.name === userName || s.email === userName);
    return allStaff[0];
  }, [allStaff, staffId, initialStaffAsgn, userName]);

  const [selectedStaffId, setSelectedStaffId] = useState<string>(
    initialStaffAsgn?.staff_id ? String(initialStaffAsgn.staff_id) : (currentStaff?.id ?? "")
  );

  const staffMember = allStaff.find(s => s.id === selectedStaffId) ?? currentStaff;
  const staffSubjectScope = useMemo(
    () => resolveStaffSubjectScope(data, staffMember?.id),
    [data, staffMember?.id]
  );

  const handledSubjects = useMemo(() => {
    if (staffSubjectScope.handledSubjects.length > 0) return staffSubjectScope.handledSubjects;
    return list(data, "subjects")
      .filter(s => String(s.name ?? "").trim())
      .map(s => ({ id: s.id, name: String(s.name).trim() }));
  }, [staffSubjectScope.handledSubjects, data]);

  const otherSubjects = useMemo(() => {
    if (staffSubjectScope.handledSubjects.length > 0) return staffSubjectScope.otherSubjects;
    return [];
  }, [staffSubjectScope]);

  const [selectedSubject, setSelectedSubject] = useState<string>(() => {
    if (existingMeta.subjectId) return existingMeta.subjectId;
    if (initialStaffAsgn?.subject_id) return String(initialStaffAsgn.subject_id);
    return handledSubjects[0]?.id ?? list(data, "subjects")[0]?.id ?? "";
  });

  const staffAssignments = useMemo(() => {
    return list(data, "staff_assignments").filter(a => (!selectedStaffId || a.staff_id === selectedStaffId) && a.active);
  }, [data, selectedStaffId]);

  const assignedClassIds = useMemo(() => {
    const set = new Set<string>();
    const batches = list(data, "batches");
    for (const a of staffAssignments) {
      if (!selectedSubject || a.subject_id === selectedSubject) {
        const b = batches.find(batch => batch.id === a.batch_id);
        if (b?.class_id) set.add(String(b.class_id));
      }
    }
    return set;
  }, [staffAssignments, selectedSubject, data]);

  const sortedClasses = useMemo(() => {
    const allClasses = list(data, "classes");
    return [...allClasses].sort((a, b) => {
      const aAssigned = assignedClassIds.has(a.id);
      const bAssigned = assignedClassIds.has(b.id);
      if (aAssigned && !bAssigned) return -1;
      if (!aAssigned && bAssigned) return 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }, [assignedClassIds, data]);

  const [selectedClass, setSelectedClass] = useState<string>(() => {
    if (existingMeta.classId) return existingMeta.classId;
    if (initialStaffAsgn) {
      const b = list(data, "batches").find(batch => batch.id === initialStaffAsgn.batch_id);
      if (b?.class_id) return String(b.class_id);
    }
    const firstAssigned = sortedClasses.find(c => assignedClassIds.has(c.id));
    return firstAssigned?.id ?? sortedClasses[0]?.id ?? "";
  });

  const classBatches = useMemo(() => {
    return list(data, "batches").filter(b => !selectedClass || b.class_id === selectedClass);
  }, [data, selectedClass]);

  const namedClassBatches = useMemo(
    () => classBatches.filter(b => !b.is_class_roster),
    [classBatches]
  );

  const [selectedBatch, setSelectedBatch] = useState<string>(() => {
    const batches = list(data, "batches");
    if (existingMeta.batchId && batches.some(b => b.id === existingMeta.batchId && !b.is_class_roster)) {
      return existingMeta.batchId;
    }
    if (initialStaffAsgn?.batch_id && batches.some(b => b.id === initialStaffAsgn.batch_id && !b.is_class_roster)) {
      return String(initialStaffAsgn.batch_id);
    }
    return "";
  });

  useEffect(() => {
    if (selectedClass && selectedBatch && !namedClassBatches.some(b => b.id === selectedBatch)) {
      setSelectedBatch("");
    }
  }, [selectedClass, namedClassBatches, selectedBatch]);

  // Form Fields
  const [assignmentKind, setAssignmentKind] = useState<AssignmentType>(
    (existingMeta.kind as AssignmentType) || "written_assignment"
  );
  const [title, setTitle] = useState<string>(String(entry?.title ?? ""));
  const [assignedDate, setAssignedDate] = useState<string>(String(entry?.assigned_on ?? todaysDate));
  const [submissionDate, setSubmissionDate] = useState<string>(String(entry?.due_on ?? relativeDate(todaysDate, 7)));
  const [maxMarks, setMaxMarks] = useState<string>(entry?.max_marks ? String(entry.max_marks) : "25");
  const [instructions, setInstructions] = useState<string>(existingMeta.detailsText || String(entry?.description ?? ""));
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // Curriculum matching (strictly for selected subject and class)
  const selectedSubjectObj = useMemo(() => list(data, "subjects").find(s => s.id === selectedSubject), [data, selectedSubject]);
  const currentSyllabi = useMemo(() => {
    const allSyllabi = list(data, "syllabi");
    const subName = String(selectedSubjectObj?.name ?? "").toLowerCase();
    return allSyllabi.filter(s => {
      const matchSub = s.subject_id === selectedSubject || (subName && String(s.name ?? "").toLowerCase().includes(subName));
      if (!matchSub) return false;
      if (selectedClass && s.class_id && s.class_id !== selectedClass) return false;
      return true;
    });
  }, [data, selectedSubject, selectedSubjectObj, selectedClass]);

  const matchingChapters = useMemo(() => {
    if (currentSyllabi.length === 0) return [];
    const syllabusIds = new Set(currentSyllabi.map(s => String(s.id)));
    return list(data, "chapters")
      .filter(c => syllabusIds.has(String(c.syllabus_id)))
      .sort((a, b) => Number(a.position ?? 1) - Number(b.position ?? 1));
  }, [currentSyllabi, data]);

  const chapterTopicsMap = useMemo(() => {
    const map: Record<string, Item[]> = {};
    const allTopics = list(data, "topics");
    for (const ch of matchingChapters) {
      map[ch.id] = allTopics.filter(t => t.chapter_id === ch.id);
    }
    return map;
  }, [matchingChapters, data]);

  const topicSubtopicsMap = useMemo(() => {
    const map: Record<string, Item[]> = {};
    const allSubtopics = list(data, "subtopics");
    const allTopics = list(data, "topics");
    for (const t of allTopics) {
      map[t.id] = allSubtopics.filter(st => st.topic_id === t.id);
    }
    return map;
  }, [data]);

  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(() => {
    const s = new Set<string>();
    if (entry) {
      for (const rec of list(data, "assignment_topics").filter(r => r.assignment_id === entry.id)) {
        s.add(String(rec.topic_id));
      }
    }
    return s;
  });

  const [selectedSubtopicIds, setSelectedSubtopicIds] = useState<Set<string>>(() => {
    return new Set(existingMeta.subtopicIds);
  });

  const [expandedChapters, setExpandedChapters] = useState<Set<string>>(() => {
    return new Set(matchingChapters.slice(0, 1).map(c => c.id));
  });

  const [topicSearch, setTopicSearch] = useState("");

  const toggleTopic = (topicId: string, chapterId: string) => {
    const nextTopics = new Set(selectedTopicIds);
    const nextSubtopics = new Set(selectedSubtopicIds);
    const subtopicsOfThisTopic = topicSubtopicsMap[topicId] ?? [];

    if (nextTopics.has(topicId)) {
      nextTopics.delete(topicId);
      for (const st of subtopicsOfThisTopic) {
        nextSubtopics.delete(st.id);
      }
    } else {
      nextTopics.add(topicId);
      for (const st of subtopicsOfThisTopic) {
        nextSubtopics.add(st.id);
      }
    }
    setSelectedTopicIds(nextTopics);
    setSelectedSubtopicIds(nextSubtopics);
  };

  const toggleSubtopic = (subtopicId: string, parentTopicId: string) => {
    const nextSubtopics = new Set(selectedSubtopicIds);
    const nextTopics = new Set(selectedTopicIds);

    if (nextSubtopics.has(subtopicId)) {
      nextSubtopics.delete(subtopicId);
    } else {
      nextSubtopics.add(subtopicId);
      nextTopics.add(parentTopicId);
    }
    setSelectedSubtopicIds(nextSubtopics);
    setSelectedTopicIds(nextTopics);
  };

  const toggleChapter = (chapterId: string) => {
    const next = new Set(expandedChapters);
    if (next.has(chapterId)) next.delete(chapterId);
    else next.add(chapterId);
    setExpandedChapters(next);
  };

  const expandAllChapters = () => {
    setExpandedChapters(new Set(matchingChapters.map(c => c.id)));
  };

  const collapseAllChapters = () => {
    setExpandedChapters(new Set());
  };

  async function submit() {
    setNotice("");
    const effectiveBatchId = selectedBatch
      || classBatches.find(b => b.is_class_roster)?.id
      || classRoster(data, selectedClass)?.id
      || classBatches[0]?.id
      || "";
    if (!selectedClass || !effectiveBatchId) {
      setNotice("Choose a class with an academic year.");
      return;
    }
    if (!title.trim()) {
      setNotice("Please enter an assignment title.");
      return;
    }
    if (!submissionDate) {
      setNotice("Please select a submission date.");
      return;
    }
    if (submissionDate < assignedDate) {
      setNotice("Submission date cannot be earlier than the assigned date.");
      return;
    }

    setBusy(true);
    try {
      // Find matching active staff assignment for this batch & subject if one already exists
      const activeAssignments = list(data, "staff_assignments").filter(a => a.active !== false);
      const targetAsgn = activeAssignments.find(
        a => (!selectedStaffId || a.staff_id === selectedStaffId) &&
          a.batch_id === effectiveBatchId &&
          (!selectedSubject || a.subject_id === selectedSubject)
      ) ?? activeAssignments.find(
        a => a.batch_id === effectiveBatchId && (!selectedSubject || a.subject_id === selectedSubject)
      ) ?? activeAssignments.find(
        a => (!selectedStaffId || a.staff_id === selectedStaffId) && a.batch_id === effectiveBatchId
      ) ?? activeAssignments.find(a => a.batch_id === effectiveBatchId);

      const targetId = String(entry?.id ?? crypto.randomUUID());
      const kindLabel = assignmentKind === "seminar" ? "Seminar" : assignmentKind === "quiz" ? "Quiz" : assignmentKind === "project" ? "Project" : assignmentKind === "homework" ? "Homework" : "Written Assignment";

      const assignmentValues = {
        title: title.trim(),
        staff_assignment_id: targetAsgn ? targetAsgn.id : null,
        batch_id: effectiveBatchId,
        subject_id: selectedSubject || null,
        staff_id: selectedStaffId || currentStaff?.id || null,
        assigned_on: entry?.assigned_on ? String(entry.assigned_on).slice(0, 10) : assignedDate,
        due_on: submissionDate,
        max_marks: maxMarks ? Number(maxMarks) : null,
        description: instructions.trim() ? `[${kindLabel}] ${instructions.trim()}` : `[${kindLabel}] Class session assignment`,
        instructions: JSON.stringify({
          kind: assignmentKind,
          batch_id: effectiveBatchId,
          class_id: selectedClass,
          subject_id: selectedSubject,
          subtopic_ids: Array.from(selectedSubtopicIds),
          details: instructions.trim()
        })
      };

      // 1. Save assignment record
      await run({
        operation: "save",
        module: "assignments",
        id: targetId,
        create: !entry,
        values: assignmentValues
      });

      // 2. Save topics
      if (selectedTopicIds.size > 0) {
        await run({
          operation: "work-topics",
          kind: "assignments",
          parent: targetId,
          topics: Array.from(selectedTopicIds),
          questions: []
        });
      }

      // 3. Initialize student submissions if creating
      if (!entry) {
        const batchStudents = list(data, "students").filter(s => s.batch_id === effectiveBatchId);
        if (batchStudents.length > 0) {
          try {
            await run({
              operation: "roster",
              kind: "assignments",
              parent: targetId,
              draft: true,
              rows: batchStudents.map(s => ({
                student_id: s.id,
                status: "not_submitted",
                marks: null,
                feedback: null
              }))
            });
          } catch { }
        }
      }

      close();
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const kindOptions: { kind: AssignmentType; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
    { kind: "written_assignment", label: "Written Assignment", icon: FileText },
    { kind: "seminar", label: "Seminar", icon: Presentation },
    { kind: "quiz", label: "Quiz", icon: HelpCircle },
    { kind: "project", label: "Project", icon: Layers },
    { kind: "homework", label: "Homework", icon: BookMarked }
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, background: "#fff", borderRadius: 12 }}>
      {/* Top Class, Batch & Subject Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "14px 16px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10 }}>
        {isAdmin && allStaff.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <User size={15} style={{ color: "var(--cobalt)" }} />
            <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Teacher:</span>
            <select
              value={selectedStaffId}
              onChange={e => setSelectedStaffId(e.target.value)}
              style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: ".88rem", color: "#0f172a", cursor: "pointer" }}
            >
              {allStaff.map(s => (
                <option key={s.id} value={s.id}>{String(s.name)}</option>
              ))}
            </select>
          </div>
        )}

        {/* Subject Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <BookOpen size={16} style={{ color: "var(--cobalt)" }} />
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Subject:</span>
          {handledSubjects.length > 0 ? (
            <select
              value={selectedSubject}
              onChange={e => setSelectedSubject(e.target.value)}
              style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "2px solid var(--cobalt)", background: "var(--cobalt-soft)", fontWeight: 700, fontSize: ".88rem", color: "var(--cobalt-dark)", cursor: "pointer" }}
            >
              {handledSubjects.map(s => (
                <option key={s.id} value={s.id}>{String(s.name)}</option>
              ))}
              {otherSubjects.length > 0 && (
                <optgroup label="Other subjects">
                  {otherSubjects.map(s => (
                    <option key={s.id} value={s.id}>{String(s.name)}</option>
                  ))}
                </optgroup>
              )}
            </select>
          ) : (
            <select
              value={selectedSubject}
              onChange={e => setSelectedSubject(e.target.value)}
              style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".88rem", fontWeight: 600, color: "#334155" }}
            >
              {list(data, "subjects").map(s => (
                <option key={s.id} value={s.id}>{String(s.name)}</option>
              ))}
            </select>
          )}
        </div>

        {/* Class Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Class:</span>
          <select
            value={selectedClass}
            onChange={e => setSelectedClass(e.target.value)}
            style={{ height: 38, padding: "0 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: ".9rem", color: "#0f172a", minWidth: 140, cursor: "pointer" }}
          >
            <option value="">Select Class</option>
            {sortedClasses.map(c => (
              <option key={c.id} value={c.id}>{String(c.name)}</option>
            ))}
          </select>
        </div>

        {/* Batch Selector */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: ".85rem", fontWeight: 600, color: "#475569" }}>Batch (optional):</span>
          <select
            aria-label="Assignment batch"
            value={selectedBatch}
            onChange={e => setSelectedBatch(e.target.value)}
            disabled={!selectedClass}
            style={{ height: 38, padding: "0 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: selectedClass ? "#fff" : "#f1f5f9", fontWeight: 600, fontSize: ".9rem", color: "#0f172a", minWidth: 140, cursor: selectedClass ? "pointer" : "not-allowed" }}
          >
            <option value="">{selectedClass ? "No batch" : "Select class first"}</option>
            {namedClassBatches.map(b => (
              <option key={b.id} value={b.id}>{"Batch " + String(b.name)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Kind of Assignment Selector */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#334155" }}>
          Kind of Assignment:
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {kindOptions.map(opt => {
            const Icon = opt.icon;
            const isSelected = assignmentKind === opt.kind;
            return (
              <button
                key={opt.kind}
                type="button"
                onClick={() => setAssignmentKind(opt.kind)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 16px",
                  borderRadius: 8,
                  fontSize: ".88rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  border: isSelected ? "2px solid var(--cobalt)" : "1px solid #cbd5e1",
                  background: isSelected ? "var(--cobalt-soft)" : "#ffffff",
                  color: isSelected ? "var(--cobalt-dark)" : "#475569",
                  boxShadow: isSelected ? "0 2px 4px rgba(29, 78, 216,0.15)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                <Icon size={16} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Assignment Title */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#334155" }}>
          Assignment Title:
        </label>
        <input
          type="text"
          placeholder="e.g. Chapter 4 Seminar on Quadratic Equations"
          value={title}
          onChange={e => setTitle(e.target.value)}
          style={{ height: 40, padding: "0 14px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: ".92rem", fontWeight: 600, color: "#0f172a" }}
        />
      </div>

      {/* Dates: Assigned Date & Submission Date */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#334155", display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Calendar size={14} style={{ color: "#64748b" }} /> Assigned Date:
          </label>
          <input
            type="date"
            value={assignedDate}
            onChange={e => setAssignedDate(e.target.value)}
            style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: ".88rem", fontWeight: 600, color: "#0f172a" }}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#b91c1c", display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Calendar size={14} style={{ color: "#dc2626" }} /> Submission Date (Due Date):
          </label>
          <input
            type="date"
            value={submissionDate}
            min={assignedDate}
            onChange={e => setSubmissionDate(e.target.value)}
            style={{ height: 38, padding: "0 12px", borderRadius: 8, border: "2px solid #f87171", background: "#fff5f5", fontSize: ".88rem", fontWeight: 700, color: "#991b1b" }}
          />
        </div>
      </div>

      {/* Chapters, Topics & Subtopics Checklist Tree */}
      <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, padding: "10px 14px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 26, height: 26, borderRadius: 6, background: "var(--cobalt-tint)", color: "var(--cobalt)" }}>
              <BookOpen size={15} />
            </span>
            <div>
              <span style={{ fontWeight: 700, fontSize: ".9rem", color: "#0f172a" }}>
                Chapters, Topics & Subtopics Covered
              </span>
              <small style={{ display: "block", fontSize: ".76rem", color: "#64748b" }}>
                Tick the chapter topics and subtopics this {assignmentKind.replace("_", " ")} covers
              </small>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {selectedTopicIds.size > 0 && (
              <span style={{ fontSize: ".78rem", fontWeight: 600, color: "var(--cobalt-dark)", background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)", padding: "3px 8px", borderRadius: 999 }}>
                {selectedTopicIds.size} Topics · {selectedSubtopicIds.size} Subtopics selected
              </span>
            )}
            <button
              type="button"
              onClick={expandedChapters.size >= matchingChapters.length ? collapseAllChapters : expandAllChapters}
              style={{ fontSize: ".76rem", padding: "3px 8px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer", color: "#475569", fontWeight: 600 }}
            >
              {expandedChapters.size >= matchingChapters.length ? "Collapse All" : "Expand All"}
            </button>
          </div>
        </div>

        {/* Search Topics */}
        {matchingChapters.length > 0 && (
          <div style={{ padding: "8px 14px", background: "#fafafa", borderBottom: "1px solid #f1f5f9" }}>
            <div style={{ position: "relative", width: "100%" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 9, color: "#94a3b8" }} />
              <input
                type="text"
                placeholder="Search topics or subtopics..."
                value={topicSearch}
                onChange={e => setTopicSearch(e.target.value)}
                style={{ width: "100%", height: 32, padding: "0 10px 0 30px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".82rem", background: "#fff" }}
              />
            </div>
          </div>
        )}

        {/* Tree Container */}
        <div style={{ maxHeight: 360, overflowY: "auto", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
          {matchingChapters.length > 0 ? (
            matchingChapters.map(chapter => {
              const topics = chapterTopicsMap[chapter.id] ?? [];
              const isExpanded = expandedChapters.has(chapter.id);
              const chapterTopicIds = topics.map(t => String(t.id));
              const selectedInChapter = chapterTopicIds.filter(id => selectedTopicIds.has(id)).length;

              return (
                <div key={chapter.id} style={{ border: "1px solid #e2e8f0", borderRadius: 8, overflow: "hidden", background: "#fff" }}>
                  <div
                    onClick={() => toggleChapter(chapter.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "8px 12px",
                      background: isExpanded ? "#f8fafc" : "#ffffff",
                      cursor: "pointer",
                      borderBottom: isExpanded ? "1px solid #e2e8f0" : "none"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {isExpanded ? <ChevronDown size={16} style={{ color: "#64748b" }} /> : <ChevronRight size={16} style={{ color: "#64748b" }} />}
                      <span style={{ fontWeight: 700, fontSize: ".88rem", color: "#0f172a" }}>{String(chapter.name)}</span>
                      <small style={{ fontSize: ".76rem", color: "#64748b" }}>({topics.length} topics)</small>
                    </div>

                    {selectedInChapter > 0 && (
                      <span style={{ fontSize: ".74rem", fontWeight: 700, color: "#047857", background: "#ecfdf5", border: "1px solid #a7f3d0", padding: "1px 6px", borderRadius: 4 }}>
                        {selectedInChapter} / {topics.length} selected
                      </span>
                    )}
                  </div>

                  {isExpanded && (
                    <div style={{ padding: "8px 12px 10px 32px", display: "flex", flexDirection: "column", gap: 8, background: "#fafbfc" }}>
                      {topics.map(topic => {
                        const subtopics = topicSubtopicsMap[topic.id] ?? [];
                        const isTopicChecked = selectedTopicIds.has(String(topic.id));

                        return (
                          <div key={topic.id} style={{ display: "flex", flexDirection: "column", gap: 4, paddingBottom: 6, borderBottom: "1px dashed #e2e8f0" }}>
                            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: ".85rem", fontWeight: 600, color: isTopicChecked ? "var(--cobalt-dark)" : "#334155" }}>
                              <input
                                type="checkbox"
                                checked={isTopicChecked}
                                onChange={() => toggleTopic(String(topic.id), chapter.id)}
                                style={{ width: 16, height: 16, accentColor: "var(--cobalt)", cursor: "pointer" }}
                              />
                              <span>{String(topic.name)}</span>
                            </label>

                            {subtopics.length > 0 && (
                              <div style={{ paddingLeft: 26, display: "flex", flexDirection: "column", gap: 4, marginTop: 2 }}>
                                {subtopics.map(subtopic => {
                                  const isSubChecked = selectedSubtopicIds.has(String(subtopic.id));
                                  return (
                                    <label key={subtopic.id} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: ".8rem", color: isSubChecked ? "var(--cobalt-dark)" : "#64748b" }}>
                                      <input
                                        type="checkbox"
                                        checked={isSubChecked}
                                        onChange={() => toggleSubtopic(String(subtopic.id), String(topic.id))}
                                        style={{ width: 14, height: 14, accentColor: "var(--cobalt)", cursor: "pointer" }}
                                      />
                                      <span>{String(subtopic.name)}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div style={{ padding: "24px 12px", textAlign: "center", color: "#64748b", fontSize: ".85rem" }}>
              No chapters found for {selectedSubjectObj?.name ? String(selectedSubjectObj.name) : "this subject"}.
            </div>
          )}
        </div>
      </div>

      {/* Instructions & Max Marks */}
      <div className="assignment-meta-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#334155" }}>
            Instructions / Guidelines (optional):
          </label>
          <textarea
            placeholder="e.g. Prepare a 5-minute presentation or solve exercise 3.2 problems..."
            rows={2}
            value={instructions}
            onChange={e => setInstructions(e.target.value)}
            style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: ".85rem", resize: "vertical" }}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6, width: 110 }}>
          <label style={{ fontSize: ".86rem", fontWeight: 700, color: "#334155" }}>
            Max Marks:
          </label>
          <input
            type="number"
            min="1"
            max="1000"
            value={maxMarks}
            onChange={e => setMaxMarks(e.target.value)}
            style={{ height: 38, padding: "0 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: ".88rem", fontWeight: 700, textAlign: "center" }}
          />
        </div>
      </div>

      {notice && <Notice type="error">{notice}</Notice>}

      {/* Modal Actions */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 4 }}>
        <button
          type="button"
          className="button button-secondary"
          onClick={close}
          disabled={busy}
          style={{ padding: "9px 24px", borderRadius: 8, fontWeight: 600, fontSize: ".9rem" }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || !selectedClass || !title.trim()}
          style={{
            padding: "9px 28px",
            borderRadius: 8,
            fontWeight: 600,
            fontSize: ".92rem",
            background: "var(--cobalt)",
            color: "#ffffff",
            border: "none",
            cursor: busy || !selectedClass || !title.trim() ? "not-allowed" : "pointer",
            boxShadow: "0 2px 6px rgba(29, 78, 216,0.35)",
            transition: "all 0.15s ease"
          }}
        >
          {busy ? "Saving..." : entry ? "Update Assignment" : "Save Assignment"}
        </button>
      </div>
    </div>
  );
}

interface ClassBatchSession {
  id: string;
  session: Item;
  date: string;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectName: string;
  staffId: string;
  staffName: string;
  duration: number;
  actualStart?: string;
  actualEnd?: string;
  notes?: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  attentiveCount: number;
  submittedCount: number;
  attendanceRate: number | null;
  classTypeLabel?: string;
  practiceItems: Array<{ chapterName?: string; activities: PracticeActivity[] }>;
  completedTopicLabels: string[];
  inProgressLabels: string[];
  records: Item[];
}

export interface ClassSessionAssignment {
  id: string;
  item: Item;
  title: string;
  kind: AssignmentType;
  classId: string;
  className: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectName: string;
  staffId: string;
  staffName: string;
  assignedOn: string;
  dueOn: string;
  maxMarks: number | null;
  description: string;
  instructionsText: string;
  topicIds: string[];
  subtopicIds: string[];
  submissionsCount: number;
  totalStudents: number;
}

export const SessionEditor = ClassSessionAssignmentEditor;

export function SessionsPage({
  data,
  attendance,
  run,
  create,
  editable = true,
  role = "staff",
  staffId = null,
  userName = ""
}: {
  data: Data;
  attendance: boolean;
  run: RunCommand;
  create: boolean;
  editable?: boolean;
  role?: Role;
  staffId?: string | null;
  userName?: string;
}) {
  const isAdmin = role === "admin";
  const canEdit = !isAdmin && (attendance ? Boolean(editable) : true);
  const canDelete = !isAdmin && (attendance ? Boolean(editable) : true);

  // Modals state
  const [selected, setSelected] = useState<Item | true | null>(create && canEdit && attendance ? true : null);
  const [selectedAssignment, setSelectedAssignment] = useState<Item | true | null>(create && canEdit && !attendance ? true : null);
  const [inspectAssignment, setInspectAssignment] = useState<ClassSessionAssignment | null>(null);
  const [activeRoster, setActiveRoster] = useState<Item | null>(null);
  const [notice, setNotice] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; module: "class-sessions" | "attendance" | "assignments"; label: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // View mode switcher: Default to "class-batch" for attendance view
  const [viewMode, setViewMode] = useState<"class-batch" | "student" | "absent-list">(attendance ? "class-batch" : "class-batch");

  // Filters
  const [filterClass, setFilterClass] = useState<string>("");
  const [filterBatch, setFilterBatch] = useState<string>("");
  const [filterSubject, setFilterSubject] = useState<string>("");
  const [filterKind, setFilterKind] = useState<string>("");
  const [filterDate, setFilterDate] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [page, setPage] = useState<number>(0);

  // Inspection modal for viewing student roster of a class & batch session
  const [inspectSession, setInspectSession] = useState<ClassBatchSession | null>(null);
  const [inspectSearch, setInspectSearch] = useState<string>("");

  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const todaysDate = dateKey(new Date(), timezone);

  // Compute Class & Batch Attendance Sessions
  const classBatchSessions: ClassBatchSession[] = useMemo(() => {
    const sessions = list(data, "class_sessions").filter(
      s => s.status === "completed" || list(data, "attendance_records").some(r => r.session_id === s.id)
    );
    const classes = list(data, "classes");
    const batches = list(data, "batches");
    const subjects = list(data, "subjects");
    const staffList = list(data, "staff");
    const asgns = list(data, "staff_assignments");
    const records = list(data, "attendance_records");
    const sessionTopicsList = list(data, "session_topics");
    const sessionSubtopicsList = list(data, "session_subtopics");
    const allTopics = list(data, "topics");
    const allSubtopics = list(data, "subtopics");
    const practiceChaptersIndex = indexPracticeSessionChapters(data);

    return sessions
      .map(session => {
        const asgn = asgns.find(a => a.id === session.staff_assignment_id);
        const batchId = String(session.batch_id || asgn?.batch_id || "");
        const batch = batches.find(b => b.id === batchId);
        const classId = String(batch?.class_id || "");
        const classObj = classes.find(c => c.id === classId);
        const subjectId = String(session.subject_id || asgn?.subject_id || "");
        const subject = subjects.find(s => s.id === subjectId);
        const staffIdResolved = String(session.staff_id || asgn?.staff_id || "");
        const staffMember = staffList.find(st => st.id === staffIdResolved);

        const sessionRecords = records.filter(r => r.session_id === session.id);
        const totalStudents = sessionRecords.length;
        const presentCount = sessionRecords.filter(r => r.status === "present").length;
        const absentCount = sessionRecords.filter(r => r.status === "absent").length;
        const lateCount = sessionRecords.filter(r => r.status === "late").length;
        const attentiveCount = sessionRecords.filter(r => r.attentive).length;
        const submittedCount = sessionRecords.filter(r => r.assignment_submitted).length;
        const attendanceRate = totalStudents > 0 ? Math.round((presentCount / totalStudents) * 100) : null;

        const sessTopics = sessionTopicsList.filter(t => t.session_id === session.id);
        const sessSubtopics = sessionSubtopicsList.filter(st => st.session_id === session.id);
        const completedTopicLabels: string[] = [];
        const inProgressLabels: string[] = [];

        for (const st of sessSubtopics) {
          const subObj = allSubtopics.find(x => x.id === st.subtopic_id);
          const topicObj = subObj ? allTopics.find(x => x.id === subObj.topic_id) : undefined;
          const labelText = subObj
            ? (topicObj ? `${topicObj.name}: ${subObj.name}` : String(subObj.name))
            : "Subtopic";
          if (st.status === "in_progress") inProgressLabels.push(labelText);
          else completedTopicLabels.push(labelText);
        }
        for (const tp of sessTopics) {
          const topicObj = allTopics.find(x => x.id === tp.topic_id);
          const hasSubsInSession = sessSubtopics.some(st => {
            const subObj = allSubtopics.find(x => x.id === st.subtopic_id);
            return subObj?.topic_id === tp.topic_id;
          });
          if (tp.status === "in_progress") {
            if (!hasSubsInSession && topicObj) inProgressLabels.push(String(topicObj.name));
          } else if (topicObj) {
            completedTopicLabels.push(String(topicObj.name));
          }
        }

        const classType = attendanceClassType(session);
        const classTypeLabel = CLASS_TYPE_OPTIONS.find(opt => opt.value === classType)?.label;
        const recordedPractice = recordedChapterPractice(session, practiceChaptersIndex.get(String(session.id)));
        const practiceItems: Array<{ chapterName?: string; activities: PracticeActivity[] }> = [
          ...recordedPractice.entries.map(entry => ({
            chapterName: rowName(data, "chapters", entry.chapter_id),
            activities: entry.activities,
          })),
          ...(recordedPractice.unlinked.length ? [{ activities: recordedPractice.unlinked }] : []),
        ];

        return {
          id: String(session.id),
          session,
          date: String(session.date ?? ""),
          classId,
          className: String(classObj?.name ?? (classId ? "Class " + classId : "General Class")),
          batchId,
          batchName: String(batch?.name ?? (batchId ? "Batch " + batchId : "General Batch")),
          subjectId,
          subjectName: String(subject?.name ?? "General"),
          staffId: staffIdResolved,
          staffName: String(staffMember?.name ?? (userName && role === "staff" ? userName : "Assigned Staff")),
          duration: Number(session.duration_minutes ?? 45),
          actualStart: session.actual_start ? String(session.actual_start) : undefined,
          actualEnd: session.actual_end ? String(session.actual_end) : undefined,
          notes: session.notes ? String(session.notes) : undefined,
          totalStudents,
          presentCount,
          absentCount,
          lateCount,
          attentiveCount,
          submittedCount,
          attendanceRate,
          classTypeLabel,
          practiceItems,
          completedTopicLabels: [...new Set(completedTopicLabels)],
          inProgressLabels: [...new Set(inProgressLabels)],
          records: sessionRecords
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data, role, userName]);

  // Compute Class Session Assignments (for class-sessions view)
  const classSessionAssignments: ClassSessionAssignment[] = useMemo(() => {
    const rawAssignments = list(data, "assignments");
    const classes = list(data, "classes");
    const batches = list(data, "batches");
    const subjects = list(data, "subjects");
    const staffList = list(data, "staff");
    const asgns = list(data, "staff_assignments");
    const assignmentTopics = list(data, "assignment_topics");
    const submissions = list(data, "assignment_submissions");
    const students = list(data, "students");

    return rawAssignments
      .map(item => {
        const asgn = asgns.find(a => a.id === item.staff_assignment_id);
        const parsed = parseAssignmentMeta(item);
        const batchId = parsed.batchId || String(asgn?.batch_id ?? "");
        const batch = batches.find(b => b.id === batchId);
        const classId = parsed.classId || String(batch?.class_id ?? "");
        const classObj = classes.find(c => c.id === classId);
        const subjectId = parsed.subjectId || String(asgn?.subject_id ?? "");
        const subject = subjects.find(s => s.id === subjectId);
        const staffIdResolved = String(asgn?.staff_id ?? "");
        const staffMember = staffList.find(st => st.id === staffIdResolved);
        const matchedTopics = assignmentTopics.filter(t => t.assignment_id === item.id).map(t => String(t.topic_id));
        const matchedSubs = submissions.filter(s => s.assignment_id === item.id);
        const enrolledStudents = students.filter(s => s.batch_id === batchId);

        const submittedCount = matchedSubs.filter(s => s.status === "submitted" || s.status === "evaluated" || s.status === "late").length;
        const totalCount = enrolledStudents.length > 0 ? enrolledStudents.length : matchedSubs.length;

        return {
          id: String(item.id),
          item,
          title: String(item.title ?? "Class Assignment"),
          kind: (parsed.kind as AssignmentType) || "written_assignment",
          classId,
          className: String(classObj?.name ?? (classId ? "Class " + classId : "General Class")),
          batchId,
          batchName: String(batch?.name ?? (batchId ? "Batch " + batchId : "General Batch")),
          subjectId,
          subjectName: String(subject?.name ?? "General"),
          staffId: staffIdResolved,
          staffName: String(staffMember?.name ?? "Assigned Staff"),
          assignedOn: String(item.assigned_on ?? ""),
          dueOn: String(item.due_on ?? ""),
          maxMarks: item.max_marks ? Number(item.max_marks) : null,
          description: String(item.description ?? ""),
          instructionsText: parsed.detailsText,
          topicIds: matchedTopics,
          subtopicIds: parsed.subtopicIds,
          submissionsCount: submittedCount,
          totalStudents: totalCount
        };
      })
      .sort((a, b) => b.assignedOn.localeCompare(a.assignedOn) || b.dueOn.localeCompare(a.dueOn));
  }, [data]);

  // Master lists for filters
  const allClasses = useMemo(() => {
    return list(data, "classes").sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [data]);

  const availableBatches = useMemo(() => {
    const batches = list(data, "batches");
    if (!filterClass) return batches;
    return batches.filter(b => b.class_id === filterClass);
  }, [data, filterClass]);

  const allSubjects = useMemo(() => {
    return list(data, "subjects").sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [data]);

  const handleClassFilterChange = (newClass: string) => {
    setFilterClass(newClass);
    setFilterBatch("");
    setPage(0);
  };

  // Filtered Sessions (for attendance)
  const filteredSessions = useMemo(() => {
    return classBatchSessions.filter(item => {
      if (filterClass && item.classId !== filterClass) return false;
      if (filterBatch && item.batchId !== filterBatch) return false;
      if (filterSubject && item.subjectId !== filterSubject) return false;
      if (filterDate && item.date !== filterDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          item.className.toLowerCase().includes(q) ||
          item.batchName.toLowerCase().includes(q) ||
          item.subjectName.toLowerCase().includes(q) ||
          item.staffName.toLowerCase().includes(q) ||
          item.date.includes(q) ||
          (item.notes && item.notes.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [classBatchSessions, filterClass, filterBatch, filterSubject, filterDate, searchQuery]);

  // Filtered Assignments (for class-sessions)
  const filteredAssignments = useMemo(() => {
    return classSessionAssignments.filter(item => {
      if (filterClass && item.classId !== filterClass) return false;
      if (filterBatch && item.batchId !== filterBatch) return false;
      if (filterSubject && item.subjectId !== filterSubject) return false;
      if (filterKind && item.kind !== filterKind) return false;
      if (filterDate && item.assignedOn !== filterDate && item.dueOn !== filterDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          item.title.toLowerCase().includes(q) ||
          item.className.toLowerCase().includes(q) ||
          item.batchName.toLowerCase().includes(q) ||
          item.subjectName.toLowerCase().includes(q) ||
          item.staffName.toLowerCase().includes(q) ||
          item.assignedOn.includes(q) ||
          item.dueOn.includes(q) ||
          item.description.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [classSessionAssignments, filterClass, filterBatch, filterSubject, filterKind, filterDate, searchQuery]);

  // KPI calculations for filtered data
  const kpiStats = useMemo(() => {
    const totalSessions = filteredSessions.length;
    let totalMarks = 0;
    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;
    let totalAttentive = 0;
    let totalSubmitted = 0;

    for (const s of filteredSessions) {
      totalMarks += s.totalStudents;
      totalPresent += s.presentCount;
      totalAbsent += s.absentCount;
      totalLate += s.lateCount;
      totalAttentive += s.attentiveCount;
      totalSubmitted += s.submittedCount;
    }

    const avgRate = totalMarks > 0 ? Math.round((totalPresent / totalMarks) * 100) : 0;
    const attentiveRate = totalMarks > 0 ? Math.round((totalAttentive / totalMarks) * 100) : 0;
    const submissionRate = totalMarks > 0 ? Math.round((totalSubmitted / totalMarks) * 100) : 0;

    return {
      totalSessions,
      totalMarks,
      totalPresent,
      totalAbsent,
      totalLate,
      avgRate,
      attentiveRate,
      submissionRate
    };
  }, [filteredSessions]);

  // Assignment KPIs
  const assignmentKpis = useMemo(() => {
    const total = filteredAssignments.length;
    const active = filteredAssignments.filter(a => a.dueOn >= todaysDate).length;
    const quizzesAndSeminars = filteredAssignments.filter(a => a.kind === "quiz" || a.kind === "seminar").length;
    const totalTopicsAssigned = filteredAssignments.reduce((acc, a) => acc + a.topicIds.length, 0);

    return { total, active, quizzesAndSeminars, totalTopicsAssigned };
  }, [filteredAssignments, todaysDate]);

  // Batch summaries for quick filter pills
  const batchSummaries = useMemo(() => {
    const batches = list(data, "batches");
    const classes = list(data, "classes");
    const students = list(data, "students");

    return batches
      .filter(b => !filterClass || b.class_id === filterClass)
      .map(b => {
        const classObj = classes.find(c => c.id === b.class_id);
        const enrolled = students.filter(s => s.batch_id === b.id).length;
        const bSessions = classBatchSessions.filter(s => s.batchId === b.id);
        const bAssignments = classSessionAssignments.filter(a => a.batchId === b.id);
        let bPresent = 0;
        let bTotal = 0;
        for (const s of bSessions) {
          bPresent += s.presentCount;
          bTotal += s.totalStudents;
        }
        const avg = bTotal > 0 ? Math.round((bPresent / bTotal) * 100) : null;
        return {
          id: String(b.id),
          name: String(b.name),
          classId: String(b.class_id ?? ""),
          className: String(classObj?.name ?? "Class"),
          enrolled,
          sessionCount: bSessions.length,
          assignmentCount: bAssignments.length,
          avgRate: avg
        };
      })
      .filter(b => (attendance ? b.sessionCount > 0 : b.assignmentCount > 0) || b.enrolled > 0)
      .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
  }, [data, filterClass, classBatchSessions, classSessionAssignments, attendance]);

  // Pagination
  const pageSize = 15;
  const currentTotal = attendance ? filteredSessions.length : filteredAssignments.length;
  const totalPages = Math.max(1, Math.ceil(currentTotal / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const pagedSessions = filteredSessions.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const pagedAssignments = filteredAssignments.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  // Raw entries for student-level table view
  const rawStudentEntries = list(data, attendance ? "attendance_records" : "class_sessions").filter(
    row => !attendance || list(data, "class_sessions").some(s => s.id === row.session_id && s.status === "completed")
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setNotice("");
    try {
      await run({ operation: "delete", module: deleteTarget.module, id: deleteTarget.id });
      setNotice("Record deleted successfully.");
      setDeleteTarget(null);
      if (inspectSession?.id === deleteTarget.id) setInspectSession(null);
      if (inspectAssignment?.id === deleteTarget.id) setInspectAssignment(null);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setDeleteBusy(false);
    }
  };

  const formatTimeDisplay = (session: ClassBatchSession) => {
    if (session.actualStart && session.actualEnd) {
      try {
        const sTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(new Date(session.actualStart));
        const eTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone }).format(new Date(session.actualEnd));
        return `${sTime} – ${eTime} (${session.duration}m)`;
      } catch {
        return `${session.duration} mins`;
      }
    }
    return `${session.duration} mins`;
  };

  const formatDateDisplay = (dateStr: string) => {
    if (!dateStr) return "";
    try {
      const parts = dateStr.split("-");
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  // Inspect student records filtered by search
  const absenceAlerts = useMemo(() => inspectSession
    ? getStudentAbsenceAlerts(data, { day: inspectSession.date, session: inspectSession.session, today: todaysDate })
    : new Map(), [data, inspectSession, todaysDate]);
  const inspectedStudents = useMemo(() => {
    if (!inspectSession) return [];
    const allStudents = list(data, "students");
    const q = inspectSearch.trim().toLowerCase();

    return inspectSession.records
      .map((rec, idx) => {
        const student = allStudents.find(s => s.id === rec.student_id);
        return {
          id: String(rec.id),
          index: idx + 1,
          studentId: String(rec.student_id),
          name: String(student?.name ?? "Student " + (idx + 1)),
          admissionNumber: String(student?.admission_number ?? "—"),
          status: String(rec.status ?? "present"),
          attentive: Boolean(rec.attentive),
          assignmentSubmitted: Boolean(rec.assignment_submitted),
          remarks: String(rec.remarks ?? "")
        };
      })
      .filter(s => !q || s.name.toLowerCase().includes(q) || s.admissionNumber.toLowerCase().includes(q));
  }, [inspectSession, inspectSearch, data]);

  return (
    <>
      <PageHeading
        title={attendance ? "Attendance" : "Class sessions"}
        detail={
          attendance
            ? "View and manage attendance by Class and Batch with real-time present, absent, attentiveness, and submission metrics."
            : isAdmin
              ? "View assignments, quizzes, seminars, and deadlines given by teaching staff."
              : "Assign classwork, quizzes, seminars, and written assignments with syllabus topic coverage and submission deadlines."
        }
      >
        {canEdit && (
          <button
            className="button button-primary"
            onClick={() => {
              if (attendance) setSelected(true);
              else setSelectedAssignment(true);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            {attendance ? <ClipboardCheck size={16} /> : <FileCheck size={16} />}
            {attendance ? "Mark attendance" : "New Class Assignment"}
          </button>
        )}
      </PageHeading>

      {notice && <Notice type={notice.includes("successfully") ? "success" : "error"}>{notice}</Notice>}

      {/* =========================================================================
          MODE A: ATTENDANCE SECTION (/attendance)
         ========================================================================= */}
      {attendance ? (
        <>
          {/* View Switcher: By Class & Batch vs By Individual Student */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <div style={{ display: "inline-flex", flexWrap: "wrap", background: "#f1f5f9", padding: 3, borderRadius: 8, border: "1px solid #e2e8f0" }}>
              <button
                type="button"
                onClick={() => { setViewMode("class-batch"); setPage(0); }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 16px",
                  borderRadius: 6,
                  border: "none",
                  fontSize: ".86rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: viewMode === "class-batch" ? "#ffffff" : "transparent",
                  color: viewMode === "class-batch" ? "var(--cobalt)" : "#64748b",
                  boxShadow: viewMode === "class-batch" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                <Users size={15} /> By Class & Batch
              </button>
              <button
                type="button"
                onClick={() => { setViewMode("student"); setPage(0); }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 16px",
                  borderRadius: 6,
                  border: "none",
                  fontSize: ".86rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: viewMode === "student" ? "#ffffff" : "transparent",
                  color: viewMode === "student" ? "var(--cobalt)" : "#64748b",
                  boxShadow: viewMode === "student" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  transition: "all 0.15s ease"
                }}
              >
                <User size={15} /> By Individual Student
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => { setViewMode("absent-list"); setPage(0); }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "7px 16px",
                    borderRadius: 6,
                    border: "none",
                    fontSize: ".86rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: viewMode === "absent-list" ? "#ffffff" : "transparent",
                    color: viewMode === "absent-list" ? "#dc2626" : "#64748b",
                    boxShadow: viewMode === "absent-list" ? "0 1px 3px rgba(220,38,38,0.14)" : "none",
                    transition: "all 0.15s ease"
                  }}
                >
                  <XCircle size={15} /> Absent list
                </button>
              )}
            </div>

            <div style={{ fontSize: ".84rem", color: "#64748b" }}>
              {viewMode === "class-batch" ? (
                <span>Showing <strong>{filteredSessions.length}</strong> class &amp; batch sessions</span>
              ) : viewMode === "absent-list" ? (
                <span>Absent students only · Day, Week, Month &amp; Class-wise filters</span>
              ) : (
                <span>Showing individual student records</span>
              )}
            </div>
          </div>

          {viewMode === "absent-list" && isAdmin ? (
            <AbsentListPanel data={data} todaysDate={todaysDate} />
          ) : viewMode === "class-batch" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Filter Toolbar */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 10,
                  padding: "12px 16px",
                  background: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                  boxShadow: "0 1px 3px rgba(0,0,0,0.03)"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Class:</span>
                  <select
                    value={filterClass}
                    onChange={e => handleClassFilterChange(e.target.value)}
                    style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
                  >
                    <option value="">All Classes</option>
                    {allClasses.map(c => (
                      <option key={c.id} value={c.id}>{String(c.name)}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Batch (optional):</span>
                  <select
                    value={filterBatch}
                    onChange={e => { setFilterBatch(e.target.value); setPage(0); }}
                    style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
                  >
                    <option value="">{filterClass ? "All Batches in Class" : "All Batches"}</option>
                    {availableBatches.map(b => (
                      <option key={b.id} value={b.id}>{b.is_class_roster ? String(b.name) : "Batch " + String(b.name)}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Subject:</span>
                  <select
                    value={filterSubject}
                    onChange={e => { setFilterSubject(e.target.value); setPage(0); }}
                    style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
                  >
                    <option value="">All Subjects</option>
                    {allSubjects.map(s => (
                      <option key={s.id} value={s.id}>{String(s.name)}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Calendar size={14} style={{ color: "#64748b" }} />
                  <input
                    type="date"
                    value={filterDate}
                    onChange={e => { setFilterDate(e.target.value); setPage(0); }}
                    style={{ height: 34, padding: "0 8px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".84rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
                  />
                  {filterDate && (
                    <button
                      type="button"
                      onClick={() => { setFilterDate(""); setPage(0); }}
                      style={{ border: "none", background: "none", color: "#64748b", cursor: "pointer", fontSize: ".8rem", padding: "2px 4px" }}
                      title="Clear date"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", flex: "1 1 180px", maxWidth: 260 }}>
                  <div style={{ position: "relative", width: "100%" }}>
                    <Search size={14} style={{ position: "absolute", left: 9, top: 10, color: "#94a3b8" }} />
                    <input
                      type="text"
                      placeholder="Search session, teacher…"
                      value={searchQuery}
                      onChange={e => { setSearchQuery(e.target.value); setPage(0); }}
                      style={{ width: "100%", height: 34, padding: "0 10px 0 28px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".84rem" }}
                    />
                  </div>
                </div>

                {(filterClass || filterBatch || filterSubject || filterDate || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterClass("");
                      setFilterBatch("");
                      setFilterSubject("");
                      setFilterDate("");
                      setSearchQuery("");
                      setPage(0);
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      height: 34,
                      padding: "0 10px",
                      borderRadius: 6,
                      border: "1px solid #fecaca",
                      background: "#fff5f5",
                      color: "#dc2626",
                      fontSize: ".8rem",
                      fontWeight: 600,
                      cursor: "pointer"
                    }}
                  >
                    <RotateCcw size={13} /> Reset
                  </button>
                )}
              </div>

              {/* KPI Summary Cards */}
              <div
                className="stats-grid"
                style={{
                  gap: 13,
                  marginBottom: 0,
                }}
              >
                <div
                  className="stat-card animated-card"
                  style={{
                    background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)",
                    borderColor: "var(--cobalt-line)",
                    borderLeft: "4px solid var(--cobalt-bright)",
                    boxShadow: "0 6px 16px rgba(29, 78, 216, 0.08)",
                  }}
                >
                  <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
                    <Calendar size={19} />
                  </span>
                  <span className="stat-label" style={{ color: "var(--cobalt-dark)", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                    Sessions Recorded
                  </span>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <strong style={{ color: "var(--navy)" }}>{kpiStats.totalSessions}</strong>
                    <span style={{ fontSize: ".78rem", color: "var(--cobalt-bright)", fontWeight: 600 }}>sessions</span>
                  </div>
                  <span className="stat-note">{filterBatch ? "In selected batch" : "Across matching classes"}</span>
                </div>

                {(() => {
                  const tone = kpiStats.avgRate >= 85
                    ? { bg: "linear-gradient(145deg, #ffffff 0%, #ecfdf5 100%)", border: "#bbf7d0", accent: "#10b981", iconBg: "#d1fae5", iconFg: "#047857", titleFg: "#065f46" }
                    : kpiStats.avgRate >= 75
                      ? { bg: "linear-gradient(145deg, #ffffff 0%, #fffbeb 100%)", border: "#fde68a", accent: "#f59e0b", iconBg: "#fef3c7", iconFg: "#b45309", titleFg: "#92400e" }
                      : { bg: "linear-gradient(145deg, #ffffff 0%, #fff1f2 100%)", border: "#fecdd3", accent: "#f43f5e", iconBg: "#ffe4e6", iconFg: "#be123c", titleFg: "#9f1239" };
                  return (
                    <div
                      className="stat-card animated-card"
                      style={{
                        background: tone.bg,
                        borderColor: tone.border,
                        borderLeft: `4px solid ${tone.accent}`,
                        boxShadow: "0 6px 16px rgba(15, 23, 42, 0.06)",
                        animationDelay: "50ms",
                      }}
                    >
                      <span className="feature-icon" style={{ background: tone.iconBg, color: tone.iconFg }}>
                        <CheckCircle2 size={19} />
                      </span>
                      <span className="stat-label" style={{ color: tone.titleFg, textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                        Avg Attendance
                      </span>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                        <strong style={{ color: tone.iconFg }}>{kpiStats.avgRate}%</strong>
                        <span style={{ fontSize: ".78rem", fontWeight: 650, color: tone.iconFg }}>avg present</span>
                      </div>
                      <span className="stat-note">{kpiStats.totalPresent} Present · {kpiStats.totalAbsent} Absent</span>
                    </div>
                  );
                })()}

                <div
                  className="stat-card animated-card"
                  style={{
                    background: "linear-gradient(145deg, #ffffff 0%, var(--surface) 100%)",
                    borderColor: "var(--cobalt-tint)",
                    borderLeft: "4px solid var(--cobalt)",
                    boxShadow: "0 6px 16px rgba(29, 78, 216, 0.08)",
                    animationDelay: "100ms",
                  }}
                >
                  <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
                    <Zap size={19} />
                  </span>
                  <span className="stat-label" style={{ color: "var(--cobalt-dark)", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                    Attentiveness
                  </span>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <strong style={{ color: "var(--cobalt-dark)" }}>{kpiStats.attentiveRate}%</strong>
                    <span style={{ fontSize: ".78rem", color: "var(--cobalt)", fontWeight: 600 }}>observed</span>
                  </div>
                  <span className="stat-note">Students rated attentive</span>
                </div>

                <div
                  className="stat-card animated-card"
                  style={{
                    background: "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)",
                    borderColor: "#bfdbfe",
                    borderLeft: "4px solid #2563eb",
                    boxShadow: "0 6px 16px rgba(37, 99, 235, 0.08)",
                    animationDelay: "150ms",
                  }}
                >
                  <span className="feature-icon" style={{ background: "#dbeafe", color: "#1d4ed8" }}>
                    <ClipboardCheck size={19} />
                  </span>
                  <span className="stat-label" style={{ color: "#1e40af", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                    Homework / Submissions
                  </span>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <strong style={{ color: "#1d4ed8" }}>{kpiStats.submissionRate}%</strong>
                    <span style={{ fontSize: ".78rem", color: "#2563eb", fontWeight: 600 }}>submitted</span>
                  </div>
                  <span className="stat-note">Assignment submission rate</span>
                </div>
              </div>

              {/* Quick Batch Filter Chips */}
              {batchSummaries.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    alignItems: "center",
                    padding: "10px 14px",
                    borderRadius: 12,
                    background: "linear-gradient(135deg, var(--surface) 0%, #f1f5f9 100%)",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <span style={{ fontSize: ".8rem", fontWeight: 700, color: "#64748b", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Filter size={13} /> Filter Batch:
                  </span>
                  <button
                    type="button"
                    onClick={() => { setFilterBatch(""); setPage(0); }}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 999,
                      fontSize: ".78rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      border: !filterBatch ? "1.5px solid var(--cobalt)" : "1px solid #cbd5e1",
                      background: !filterBatch ? "var(--cobalt-soft)" : "#fff",
                      color: !filterBatch ? "var(--cobalt-dark)" : "#64748b"
                    }}
                  >
                    All Batches
                  </button>
                  {batchSummaries.map(b => {
                    const isSelected = filterBatch === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => { setFilterBatch(isSelected ? "" : b.id); setPage(0); }}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 999,
                          fontSize: ".78rem",
                          fontWeight: 600,
                          cursor: "pointer",
                          border: isSelected ? "1.5px solid var(--cobalt)" : "1px solid #cbd5e1",
                          background: isSelected ? "var(--cobalt-soft)" : "#fff",
                          color: isSelected ? "var(--cobalt-dark)" : "#334155",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5
                        }}
                      >
                        <span>{b.className} · {b.name}</span>
                        {b.avgRate !== null && (
                          <span
                            style={{
                              fontSize: ".7rem",
                              padding: "1px 5px",
                              borderRadius: 4,
                              background: b.avgRate >= 85 ? "#dcfce7" : b.avgRate >= 75 ? "#fef3c7" : "#fee2e2",
                              color: b.avgRate >= 85 ? "#15803d" : b.avgRate >= 75 ? "#b45309" : "#b91c1c",
                              fontWeight: 700
                            }}
                          >
                            {b.avgRate}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Class & Batch Sessions Table */}
              <div className="panel record-list" style={{ overflow: "hidden", background: "#ffffff", borderRadius: 10, border: "1px solid #e2e8f0" }}>
                {pagedSessions.length > 0 ? (
                  <>
                    <div className="table-scroll">
                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead>
                          <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Date & Timing</th>
                            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Class & Batch</th>
                            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Subject & Staff</th>
                            <th style={{ padding: "10px 14px", textAlign: "center", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Present</th>
                            <th style={{ padding: "10px 14px", textAlign: "center", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Absent</th>
                            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Attendance Rate</th>
                            <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Attentiveness & Work</th>
                            <th style={{ padding: "10px 14px", textAlign: "right", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedSessions.map(item => {
                            const rate = item.attendanceRate ?? 0;
                            const rateColor = rate >= 85 ? "#059669" : rate >= 75 ? "#d97706" : "#dc2626";
                            const rateBg = rate >= 85 ? "#ecfdf5" : rate >= 75 ? "#fffbeb" : "#fef2f2";
                            const rateBorder = rate >= 85 ? "#a7f3d0" : rate >= 75 ? "#fde68a" : "#fecaca";

                            return (
                              <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                                <td style={{ padding: "10px 14px", fontSize: ".86rem", verticalAlign: "middle" }}>
                                  <strong style={{ display: "block", color: "#0f172a" }}>{formatDateDisplay(item.date)}</strong>
                                  <small style={{ color: "#64748b", fontSize: ".76rem" }}>{formatTimeDisplay(item)}</small>
                                </td>

                                <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                    <span style={{ padding: "2px 8px", borderRadius: 6, background: "#f1f5f9", fontWeight: 700, fontSize: ".82rem", color: "#1e293b" }}>
                                      {item.className}
                                    </span>
                                    <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-tint)", fontWeight: 700, fontSize: ".82rem", color: "var(--cobalt-dark)" }}>
                                      {item.batchName}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                                    <span style={{ display: "inline-flex", width: "fit-content", padding: "1px 7px", borderRadius: 4, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".78rem" }}>
                                      {item.subjectName}
                                    </span>
                                    <small style={{ color: "#475569", fontSize: ".78rem" }}>{item.staffName}</small>
                                    {(item.inProgressLabels.length > 0 || item.completedTopicLabels.length > 0) && (
                                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 2 }}>
                                        {item.inProgressLabels.length > 0 && (
                                          <span style={{ padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#b45309", border: "1px solid #fde68a", fontSize: ".7rem", fontWeight: 700 }}>
                                            In Progress ({item.inProgressLabels.length})
                                          </span>
                                        )}
                                        {item.completedTopicLabels.length > 0 && (
                                          <span style={{ padding: "1px 6px", borderRadius: 999, background: "#dcfce7", color: "#15803d", border: "1px solid #bbf7d0", fontSize: ".7rem", fontWeight: 700 }}>
                                            {item.session.revision ? "Revised" : "Completed"} ({item.completedTopicLabels.length})
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </td>

                                <td style={{ padding: "10px 14px", textAlign: "center", verticalAlign: "middle" }}>
                                  <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 6, background: "#ecfdf5", color: "#047857", fontWeight: 700, fontSize: ".84rem" }}>
                                    {item.presentCount} / {item.totalStudents}
                                  </span>
                                </td>

                                <td style={{ padding: "10px 14px", textAlign: "center", verticalAlign: "middle" }}>
                                  {item.absentCount > 0 ? (
                                    <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 6, background: "#fef2f2", color: "#dc2626", fontWeight: 700, fontSize: ".84rem" }}>
                                      {item.absentCount}
                                    </span>
                                  ) : (
                                    <span style={{ color: "#94a3b8", fontSize: ".82rem" }}>0</span>
                                  )}
                                  {item.lateCount > 0 && (
                                    <small style={{ display: "block", color: "#b45309", fontSize: ".72rem", marginTop: 2 }}>
                                      +{item.lateCount} late
                                    </small>
                                  )}
                                </td>

                                <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <div style={{ width: 65, height: 6, borderRadius: 999, background: "#e2e8f0", overflow: "hidden" }}>
                                      <div
                                        style={{
                                          width: `${Math.min(100, Math.max(0, rate))}%`,
                                          height: "100%",
                                          background: rateColor,
                                          borderRadius: 999
                                        }}
                                      />
                                    </div>
                                    <span
                                      style={{
                                        display: "inline-block",
                                        padding: "2px 7px",
                                        borderRadius: 6,
                                        fontSize: ".78rem",
                                        fontWeight: 750,
                                        background: rateBg,
                                        color: rateColor,
                                        border: `1px solid ${rateBorder}`
                                      }}
                                    >
                                      {rate}%
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ fontSize: ".78rem", color: "var(--cobalt-dark)", fontWeight: 600 }}>
                                      {item.attentiveCount} attentive ({item.totalStudents > 0 ? Math.round((item.attentiveCount / item.totalStudents) * 100) : 0}%)
                                    </span>
                                    <small style={{ fontSize: ".75rem", color: "#1e40af" }}>
                                      {item.submittedCount} submissions ({item.totalStudents > 0 ? Math.round((item.submittedCount / item.totalStudents) * 100) : 0}%)
                                    </small>
                                  </div>
                                </td>

                                <td style={{ padding: "10px 14px", textAlign: "right", verticalAlign: "middle" }}>
                                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                    <button
                                      type="button"
                                      onClick={() => { setInspectSession(item); setInspectSearch(""); }}
                                      title="View student attendance roster"
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                        padding: "4px 8px",
                                        borderRadius: 6,
                                        border: "1px solid #cbd5e1",
                                        background: "#ffffff",
                                        color: "#334155",
                                        fontSize: ".78rem",
                                        fontWeight: 600,
                                        cursor: "pointer"
                                      }}
                                    >
                                      <Eye size={13} style={{ color: "var(--cobalt)" }} /> View Roster
                                    </button>

                                    {canEdit && (
                                      <button
                                        type="button"
                                        className="button button-secondary button-sm"
                                        style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", fontSize: ".78rem", borderRadius: 6 }}
                                        onClick={() => setSelected(item.session)}
                                        title="Edit session attendance"
                                      >
                                        <Edit3 size={13} /> Edit
                                      </button>
                                    )}

                                    {canDelete && (
                                      <button
                                        type="button"
                                        className="button button-danger button-sm"
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 3,
                                          padding: "4px 8px",
                                          fontSize: ".78rem",
                                          borderRadius: 6,
                                          color: "#dc2626",
                                          border: "1px solid #fecaca",
                                          background: "#fff5f5",
                                          cursor: "pointer"
                                        }}
                                        onClick={() => {
                                          setDeleteTarget({
                                            id: item.id,
                                            module: "class-sessions",
                                            label: `${item.className} · ${item.batchName} on ${formatDateDisplay(item.date)}`
                                          });
                                        }}
                                        title="Delete attendance session"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="table-pagination" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderTop: "1px solid #e2e8f0" }}>
                      <span style={{ fontSize: ".82rem", color: "#64748b" }}>
                        Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filteredSessions.length)} of {filteredSessions.length} sessions
                      </span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="button button-ghost"
                          onClick={() => setPage(currentPage - 1)}
                          disabled={currentPage === 0}
                          style={{ padding: "4px 10px", fontSize: ".82rem" }}
                        >
                          Previous
                        </button>
                        <button
                          className="button button-ghost"
                          onClick={() => setPage(currentPage + 1)}
                          disabled={currentPage + 1 >= totalPages}
                          style={{ padding: "4px 10px", fontSize: ".82rem" }}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div
                    className="empty"
                    style={{
                      background: "linear-gradient(180deg, var(--surface) 0%, #ffffff 100%)",
                      padding: "42px 20px",
                      borderRadius: 12,
                    }}
                  >
                    <span style={{ width: 46, height: 46 }}>
                      <Users size={22} />
                    </span>
                    <strong>No attendance sessions match the selected filters</strong>
                    <p style={{ margin: 0 }}>
                      Try choosing a different class, batch, or date, or click &ldquo;Reset&rdquo; to view all sessions.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <RecordTable
              data={data}
              items={rawStudentEntries}
              columns={["student_id", "session_id", "status", "attentive", "assignment_submitted", "remarks"]}
              renderAction={canEdit || canDelete ? row => {
                const targetSession = list(data, "class_sessions").find(s => s.id === row.session_id) ?? null;
                const sessionId = String(row.session_id ?? "");
                const sessionDate = String(targetSession?.date ?? "");
                return (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {canEdit && (
                      <button
                        type="button"
                        className="button button-secondary button-sm"
                        style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", fontSize: ".8rem", borderRadius: 6 }}
                        onClick={() => setSelected(targetSession)}
                      >
                        <Edit3 size={13} /> Edit
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="button button-danger button-sm"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "4px 9px",
                          fontSize: ".8rem",
                          borderRadius: 6,
                          color: "#dc2626",
                          border: "1px solid #fecaca",
                          background: "#fff5f5",
                          cursor: "pointer"
                        }}
                        onClick={() => {
                          setDeleteTarget({
                            id: sessionId || String(row.id),
                            module: "class-sessions",
                            label: sessionDate ? `session for ${sessionDate}` : "this attendance session"
                          });
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                );
              } : undefined}
            />
          )}
        </>
      ) : (
        /* =========================================================================
           MODE B: CLASS SESSIONS SECTION (/class-sessions)
           ASSIGNMENTS: QUIZ, SEMINAR, WRITTEN ASSIGNMENT WITH CHAPTER/TOPIC & DEADLINE
           ========================================================================= */
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Class Sessions Filter Toolbar */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              padding: "12px 16px",
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              boxShadow: "0 1px 3px rgba(0,0,0,0.03)"
            }}
          >
            {/* Class Filter */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Class:</span>
              <select
                value={filterClass}
                onChange={e => handleClassFilterChange(e.target.value)}
                style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
              >
                <option value="">All Classes</option>
                {allClasses.map(c => (
                  <option key={c.id} value={c.id}>{String(c.name)}</option>
                ))}
              </select>
            </div>

            {/* Batch Filter */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Batch (optional):</span>
              <select
                value={filterBatch}
                onChange={e => { setFilterBatch(e.target.value); setPage(0); }}
                style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
              >
                <option value="">{filterClass ? "All Batches in Class" : "All Batches"}</option>
                {availableBatches.map(b => (
                  <option key={b.id} value={b.id}>{b.is_class_roster ? String(b.name) : "Batch " + String(b.name)}</option>
                ))}
              </select>
            </div>

            {/* Subject Filter */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Subject:</span>
              <select
                value={filterSubject}
                onChange={e => { setFilterSubject(e.target.value); setPage(0); }}
                style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
              >
                <option value="">All Subjects</option>
                {allSubjects.map(s => (
                  <option key={s.id} value={s.id}>{String(s.name)}</option>
                ))}
              </select>
            </div>

            {/* Kind of Assignment Filter */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Type:</span>
              <select
                value={filterKind}
                onChange={e => { setFilterKind(e.target.value); setPage(0); }}
                style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", fontSize: ".85rem", fontWeight: 600, color: "#0f172a", cursor: "pointer" }}
              >
                <option value="">All Types</option>
                <option value="written_assignment">Written Assignment</option>
                <option value="seminar">Seminar</option>
                <option value="quiz">Quiz</option>
                <option value="project">Project</option>
                <option value="homework">Homework</option>
              </select>
            </div>

            {/* Search Input */}
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", flex: "1 1 180px", maxWidth: 260 }}>
              <div style={{ position: "relative", width: "100%" }}>
                <Search size={14} style={{ position: "absolute", left: 9, top: 10, color: "#94a3b8" }} />
                <input
                  type="text"
                  placeholder="Search assignment title…"
                  value={searchQuery}
                  onChange={e => { setSearchQuery(e.target.value); setPage(0); }}
                  style={{ width: "100%", height: 34, padding: "0 10px 0 28px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".84rem" }}
                />
              </div>
            </div>

            {(filterClass || filterBatch || filterSubject || filterKind || filterDate || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setFilterClass("");
                  setFilterBatch("");
                  setFilterSubject("");
                  setFilterKind("");
                  setFilterDate("");
                  setSearchQuery("");
                  setPage(0);
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  height: 34,
                  padding: "0 10px",
                  borderRadius: 6,
                  border: "1px solid #fecaca",
                  background: "#fff5f5",
                  color: "#dc2626",
                  fontSize: ".8rem",
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                <RotateCcw size={13} /> Reset
              </button>
            )}
          </div>

          {/* KPI Summary Cards */}
          <div
            className="stats-grid"
            style={{
              gap: 13,
              marginBottom: 0,
            }}
          >
            <div
              className="stat-card animated-card"
              style={{
                background: "linear-gradient(145deg, #ffffff 0%, var(--cobalt-soft) 100%)",
                borderColor: "var(--cobalt-line)",
                borderLeft: "4px solid var(--cobalt-bright)",
                boxShadow: "0 6px 16px rgba(29, 78, 216, 0.08)",
              }}
            >
              <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
                <ClipboardList size={19} />
              </span>
              <span className="stat-label" style={{ color: "var(--cobalt-dark)", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                Class Assignments
              </span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <strong style={{ color: "var(--navy)" }}>{assignmentKpis.total}</strong>
                <span style={{ fontSize: ".78rem", color: "var(--cobalt-bright)", fontWeight: 600 }}>assigned</span>
              </div>
              <span className="stat-note">{filterBatch ? "In selected batch" : "Across matching batches"}</span>
            </div>

            <div
              className="stat-card animated-card"
              style={{
                background: "linear-gradient(145deg, #ffffff 0%, #ecfdf5 100%)",
                borderColor: "#bdeed3",
                borderLeft: "4px solid #10b981",
                boxShadow: "0 6px 16px rgba(16, 185, 129, 0.08)",
                animationDelay: "50ms",
              }}
            >
              <span className="feature-icon" style={{ background: "#d1fae5", color: "#047857" }}>
                <Clock size={19} />
              </span>
              <span className="stat-label" style={{ color: "#065f46", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                Active / Due Soon
              </span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <strong style={{ color: "#059669" }}>{assignmentKpis.active}</strong>
                <span style={{ fontSize: ".78rem", fontWeight: 650, color: "#059669" }}>open</span>
              </div>
              <span className="stat-note">Open for student submissions</span>
            </div>

            <div
              className="stat-card animated-card"
              style={{
                background: "linear-gradient(145deg, #ffffff 0%, var(--surface) 100%)",
                borderColor: "var(--cobalt-tint)",
                borderLeft: "4px solid var(--cobalt)",
                boxShadow: "0 6px 16px rgba(29, 78, 216, 0.08)",
                animationDelay: "100ms",
              }}
            >
              <span className="feature-icon" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
                <Sparkles size={19} />
              </span>
              <span className="stat-label" style={{ color: "var(--cobalt-dark)", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                Quizzes &amp; Seminars
              </span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <strong style={{ color: "var(--cobalt-dark)" }}>{assignmentKpis.quizzesAndSeminars}</strong>
                <span style={{ fontSize: ".78rem", color: "var(--cobalt)", fontWeight: 600 }}>sessions</span>
              </div>
              <span className="stat-note">Interactive assignment types</span>
            </div>

            <div
              className="stat-card animated-card"
              style={{
                background: "linear-gradient(145deg, #ffffff 0%, #eff6ff 100%)",
                borderColor: "#bfdbfe",
                borderLeft: "4px solid #2563eb",
                boxShadow: "0 6px 16px rgba(37, 99, 235, 0.08)",
                animationDelay: "150ms",
              }}
            >
              <span className="feature-icon" style={{ background: "#dbeafe", color: "#1d4ed8" }}>
                <BookOpen size={19} />
              </span>
              <span className="stat-label" style={{ color: "#1e40af", textTransform: "uppercase", fontSize: ".73rem", letterSpacing: ".03em" }}>
                Syllabus Topics Covered
              </span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <strong style={{ color: "#1d4ed8" }}>{assignmentKpis.totalTopicsAssigned}</strong>
                <span style={{ fontSize: ".78rem", color: "#2563eb", fontWeight: 600 }}>topics</span>
              </div>
              <span className="stat-note">Mapped in assignments</span>
            </div>
          </div>

          {/* Quick Batch Filter Chips */}
          {batchSummaries.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                alignItems: "center",
                padding: "10px 14px",
                borderRadius: 12,
                background: "linear-gradient(135deg, var(--surface) 0%, #f1f5f9 100%)",
                border: "1px solid #e2e8f0",
              }}
            >
              <span style={{ fontSize: ".8rem", fontWeight: 700, color: "#64748b", display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Filter size={13} /> Filter Batch:
              </span>
              <button
                type="button"
                onClick={() => { setFilterBatch(""); setPage(0); }}
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  fontSize: ".78rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  border: !filterBatch ? "1.5px solid var(--cobalt)" : "1px solid #cbd5e1",
                  background: !filterBatch ? "var(--cobalt-soft)" : "#fff",
                  color: !filterBatch ? "var(--cobalt-dark)" : "#64748b"
                }}
              >
                All Batches
              </button>
              {batchSummaries.map(b => {
                const isSelected = filterBatch === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => { setFilterBatch(isSelected ? "" : b.id); setPage(0); }}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 999,
                      fontSize: ".78rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      border: isSelected ? "1.5px solid var(--cobalt)" : "1px solid #cbd5e1",
                      background: isSelected ? "var(--cobalt-soft)" : "#fff",
                      color: isSelected ? "var(--cobalt-dark)" : "#334155",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5
                    }}
                  >
                    <span>{b.className} · {b.name}</span>
                    <span style={{ fontSize: ".7rem", padding: "1px 5px", borderRadius: 4, background: "#f1f5f9", color: "#475569", fontWeight: 700 }}>
                      {b.assignmentCount} work
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Class Session Assignments Table */}
          <div className="panel record-list" style={{ overflow: "hidden", background: "#ffffff", borderRadius: 10, border: "1px solid #e2e8f0" }}>
            {pagedAssignments.length > 0 ? (
              <>
                <div className="table-scroll">
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Class & Batch</th>
                        <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Subject & Staff</th>
                        <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Assignment Title & Kind</th>
                        <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Assigned On</th>
                        <th style={{ padding: "10px 14px", textAlign: "left", fontSize: ".82rem", fontWeight: 700, color: "#b91c1c" }}>Submission Date (Due)</th>
                        <th style={{ padding: "10px 14px", textAlign: "center", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Topics Covered</th>
                        <th style={{ padding: "10px 14px", textAlign: "center", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Submissions</th>
                        <th style={{ padding: "10px 14px", textAlign: "right", fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedAssignments.map(item => {
                        return (
                          <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            {/* Class & Batch */}
                            <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                <span style={{ padding: "2px 8px", borderRadius: 6, background: "#f1f5f9", fontWeight: 700, fontSize: ".82rem", color: "#1e293b" }}>
                                  {item.className}
                                </span>
                                <span style={{ padding: "2px 8px", borderRadius: 6, background: "var(--cobalt-tint)", fontWeight: 700, fontSize: ".82rem", color: "var(--cobalt-dark)" }}>
                                  {item.batchName}
                                </span>
                              </div>
                            </td>

                            {/* Subject & Staff */}
                            <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                <span style={{ display: "inline-flex", width: "fit-content", padding: "1px 7px", borderRadius: 4, background: "var(--cobalt-soft)", color: "var(--cobalt-dark)", fontWeight: 700, fontSize: ".78rem" }}>
                                  {item.subjectName}
                                </span>
                                <small style={{ color: "#475569", fontSize: ".78rem" }}>{item.staffName}</small>
                              </div>
                            </td>

                            {/* Title & Kind */}
                            <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                              <strong style={{ display: "block", color: "#0f172a", fontSize: ".88rem" }}>{item.title}</strong>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                                {assignmentTypeBadge(item.kind)}
                                {item.maxMarks && (
                                  <small style={{ color: "#64748b", fontSize: ".76rem", fontWeight: 600 }}>
                                    {item.maxMarks} marks
                                  </small>
                                )}
                              </div>
                            </td>

                            {/* Assigned Date */}
                            <td style={{ padding: "10px 14px", verticalAlign: "middle", fontSize: ".84rem", color: "#475569" }}>
                              {formatDateDisplay(item.assignedOn)}
                            </td>

                            {/* Submission Date (Due Date) */}
                            <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <strong style={{ color: "#b91c1c", fontSize: ".86rem" }}>
                                  {formatDateDisplay(item.dueOn)}
                                </strong>
                                {submissionDateBadge(item.dueOn)}
                              </div>
                            </td>

                            {/* Topics Covered */}
                            <td style={{ padding: "10px 14px", textAlign: "center", verticalAlign: "middle" }}>
                              {item.topicIds.length > 0 || item.subtopicIds.length > 0 ? (
                                <span
                                  onClick={() => setInspectAssignment(item)}
                                  title="Click to view covered topics"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "2px 8px",
                                    borderRadius: 6,
                                    background: "var(--cobalt-soft)",
                                    color: "var(--cobalt-dark)",
                                    border: "1px solid var(--cobalt-line)",
                                    fontWeight: 700,
                                    fontSize: ".78rem",
                                    cursor: "pointer"
                                  }}
                                >
                                  {item.topicIds.length} Topics {item.subtopicIds.length > 0 ? `· ${item.subtopicIds.length} Subtopics` : ""}
                                </span>
                              ) : (
                                <span style={{ color: "#94a3b8", fontSize: ".8rem" }}>General</span>
                              )}
                            </td>

                            {/* Submissions */}
                            <td style={{ padding: "10px 14px", textAlign: "center", verticalAlign: "middle" }}>
                              <button
                                type="button"
                                onClick={() => setActiveRoster(item.item)}
                                title="Review and enter student submissions"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "3px 8px",
                                  borderRadius: 6,
                                  background: "#ecfdf5",
                                  color: "#047857",
                                  border: "1px solid #a7f3d0",
                                  fontWeight: 700,
                                  fontSize: ".78rem",
                                  cursor: "pointer"
                                }}
                              >
                                <ClipboardList size={12} />
                                <span>{item.submissionsCount} / {item.totalStudents}</span>
                              </button>
                            </td>

                            {/* Actions */}
                            <td style={{ padding: "10px 14px", textAlign: "right", verticalAlign: "middle" }}>
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <button
                                  type="button"
                                  onClick={() => setInspectAssignment(item)}
                                  title="View assignment details"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "4px 8px",
                                    borderRadius: 6,
                                    border: "1px solid #cbd5e1",
                                    background: "#ffffff",
                                    color: "#334155",
                                    fontSize: ".78rem",
                                    fontWeight: 600,
                                    cursor: "pointer"
                                  }}
                                >
                                  <Eye size={13} style={{ color: "var(--cobalt)" }} /> Details
                                </button>

                                {canEdit && (
                                  <button
                                    type="button"
                                    className="button button-secondary button-sm"
                                    style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 8px", fontSize: ".78rem", borderRadius: 6 }}
                                    onClick={() => setSelectedAssignment(item.item)}
                                    title="Edit assignment"
                                  >
                                    <Edit3 size={13} /> Edit
                                  </button>
                                )}

                                {canDelete && (
                                  <button
                                    type="button"
                                    className="button button-danger button-sm"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 3,
                                      padding: "4px 8px",
                                      fontSize: ".78rem",
                                      borderRadius: 6,
                                      color: "#dc2626",
                                      border: "1px solid #fecaca",
                                      background: "#fff5f5",
                                      cursor: "pointer"
                                    }}
                                    onClick={() => {
                                      setDeleteTarget({
                                        id: item.id,
                                        module: "assignments",
                                        label: `"${item.title}" for ${item.className} · ${item.batchName}`
                                      });
                                    }}
                                    title="Delete assignment"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="table-pagination" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderTop: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: ".82rem", color: "#64748b" }}>
                    Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filteredAssignments.length)} of {filteredAssignments.length} assignments
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="button button-ghost"
                      onClick={() => setPage(currentPage - 1)}
                      disabled={currentPage === 0}
                      style={{ padding: "4px 10px", fontSize: ".82rem" }}
                    >
                      Previous
                    </button>
                    <button
                      className="button button-ghost"
                      onClick={() => setPage(currentPage + 1)}
                      disabled={currentPage + 1 >= totalPages}
                      style={{ padding: "4px 10px", fontSize: ".82rem" }}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ padding: "40px 20px", textAlign: "center", color: "#64748b" }}>
                <FileText size={32} style={{ color: "#94a3b8", marginBottom: 8 }} />
                <p style={{ margin: 0, fontWeight: 700, fontSize: "1rem", color: "#334155" }}>No class session assignments found</p>
                <small style={{ fontSize: ".85rem", color: "#64748b" }}>
                  {isAdmin
                    ? "Assignments, quizzes, and seminars assigned by teaching staff will appear here."
                    : "Staff can assign quizzes, seminars, and written assignments with submission deadlines using \u201CNew Class Assignment\u201D."}
                </small>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 1: STUDENT ROSTER INSPECTION FOR ATTENDANCE
         ========================================================================= */}
      {inspectSession && (
        <Modal
          title={`Attendance Roster — ${inspectSession.className} · ${inspectSession.batchName}`}
          close={() => setInspectSession(null)}
          style={{ maxWidth: 840, width: "min(840px, calc(100% - 20px))", maxHeight: "92dvh" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "12px 16px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10 }}>
              <div>
                <strong style={{ fontSize: "1rem", color: "#0f172a" }}>{formatDateDisplay(inspectSession.date)}</strong>
                <span style={{ fontSize: ".85rem", color: "#64748b", marginLeft: 8 }}>{formatTimeDisplay(inspectSession)}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                  <span style={{ fontSize: ".8rem", fontWeight: 700, color: "var(--cobalt-dark)", background: "var(--cobalt-soft)", padding: "1px 7px", borderRadius: 4 }}>
                    {inspectSession.subjectName}
                  </span>
                  {inspectSession.classTypeLabel && (
                    <span style={{ fontSize: ".8rem", fontWeight: 700, color: "#4338ca", background: "#eef2ff", border: "1px solid #c7d2fe", padding: "1px 8px", borderRadius: 4 }}>
                      {inspectSession.classTypeLabel}
                    </span>
                  )}
                  <span style={{ fontSize: ".8rem", color: "#475569" }}>
                    Teacher: <strong>{inspectSession.staffName}</strong>
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ padding: "4px 9px", borderRadius: 6, background: "#ecfdf5", color: "#047857", fontWeight: 750, fontSize: ".82rem", border: "1px solid #a7f3d0" }}>
                  {inspectSession.presentCount} Present
                </span>
                <span style={{ padding: "4px 9px", borderRadius: 6, background: inspectSession.absentCount > 0 ? "#fef2f2" : "#f8fafc", color: inspectSession.absentCount > 0 ? "#dc2626" : "#64748b", fontWeight: 750, fontSize: ".82rem", border: inspectSession.absentCount > 0 ? "1px solid #fecaca" : "1px solid #e2e8f0" }}>
                  {inspectSession.absentCount} Absent
                </span>
                {inspectSession.lateCount > 0 && (
                  <span style={{ padding: "4px 9px", borderRadius: 6, background: "#fffbeb", color: "#b45309", fontWeight: 750, fontSize: ".82rem", border: "1px solid #fde68a" }}>
                    {inspectSession.lateCount} Late
                  </span>
                )}
                <span style={{ padding: "4px 9px", borderRadius: 6, background: "var(--cobalt-soft)", color: "var(--cobalt)", fontWeight: 750, fontSize: ".82rem", border: "1px solid var(--cobalt-line)" }}>
                  {inspectSession.attendanceRate}% Rate
                </span>
              </div>
            </div>

            {(inspectSession.classTypeLabel || inspectSession.practiceItems.length > 0) && (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f5f3ff", border: "1px solid #ddd6fe", borderRadius: 8 }}>
                {inspectSession.classTypeLabel && (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontSize: ".8rem", color: "#4c1d95" }}>Class Type:</strong>
                    <span style={{ padding: "2px 9px", borderRadius: 999, background: "#ede9fe", color: "#5b21b6", border: "1px solid #c4b5fd", fontSize: ".76rem", fontWeight: 700 }}>
                      {inspectSession.classTypeLabel}
                    </span>
                  </div>
                )}
                {inspectSession.practiceItems.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontSize: ".8rem", color: "#0f766e" }}>Practice Mode:</strong>
                    {inspectSession.practiceItems.map((item, idx) => (
                      <span key={idx} style={{ padding: "2px 9px", borderRadius: 999, background: "#ccfbf1", color: "#115e59", border: "1px solid #99f6e4", fontSize: ".76rem", fontWeight: 700 }}>
                        {item.chapterName && item.chapterName !== "—" ? `${item.chapterName}: ` : ""}
                        {item.activities.join(", ")}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(inspectSession.inProgressLabels.length > 0 || inspectSession.completedTopicLabels.length > 0) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "10px 14px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8 }}>
                {inspectSession.inProgressLabels.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontSize: ".8rem", color: "#92400e" }}>Taught · In Progress (not finished today):</strong>
                    {inspectSession.inProgressLabels.map(lbl => (
                      <span key={lbl} style={{ padding: "2px 8px", borderRadius: 999, background: "#fef3c7", color: "#b45309", border: "1px solid #fcd34d", fontSize: ".76rem", fontWeight: 700 }}>
                        {lbl}
                      </span>
                    ))}
                  </div>
                )}
                {inspectSession.completedTopicLabels.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontSize: ".8rem", color: "#166534" }}>{inspectSession.session.revision ? "Revised" : "Completed in session"}</strong>
                    {inspectSession.completedTopicLabels.map(lbl => (
                      <span key={lbl} style={{ padding: "2px 8px", borderRadius: 999, background: "#dcfce7", color: "#15803d", border: "1px solid #86efac", fontSize: ".76rem", fontWeight: 700 }}>
                        {lbl}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ position: "relative", flex: 1 }}>
                <Search size={14} style={{ position: "absolute", left: 10, top: 10, color: "#94a3b8" }} />
                <input
                  type="text"
                  placeholder="Filter student by name or admission number…"
                  value={inspectSearch}
                  onChange={e => setInspectSearch(e.target.value)}
                  style={{ width: "100%", height: 34, padding: "0 10px 0 30px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: ".84rem" }}
                />
              </div>
              {inspectSearch && (
                <button
                  type="button"
                  onClick={() => setInspectSearch("")}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", color: "#64748b", fontSize: ".8rem", cursor: "pointer" }}
                >
                  Clear
                </button>
              )}
            </div>

            <div style={{ maxHeight: 380, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", position: "sticky", top: 0, zIndex: 2 }}>
                    <th style={{ padding: "8px 12px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#64748b", width: 40 }}>#</th>
                    <th style={{ padding: "8px 12px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Roll No</th>
                    <th style={{ padding: "8px 12px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Student Name</th>
                    <th style={{ padding: "8px 12px", textAlign: "center", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Status</th>
                    <th style={{ padding: "8px 12px", textAlign: "center", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Attentive</th>
                    <th style={{ padding: "8px 12px", textAlign: "center", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Assignment</th>
                    <th style={{ padding: "8px 12px", textAlign: "left", fontSize: ".8rem", fontWeight: 700, color: "#64748b" }}>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectedStudents.length > 0 ? (
                    inspectedStudents.map(s => {
                      const isPresent = s.status === "present";
                      const isAbsent = s.status === "absent";
                      const isLate = s.status === "late";
                      const studentAlert = absenceAlerts.get(s.studentId);
                      const alertMeta = studentAlert ? formatAbsenceAlert(studentAlert, inspectSession?.subjectId) : null;
                      const showAbsenceAlert = Boolean(alertMeta) && !isPresent && !(isLate && list(data, "institution_settings")[0]?.late_present !== false);

                      return (
                        <tr key={s.id} style={{ borderBottom: "1px solid #f1f5f9", background: showAbsenceAlert ? "#fef2f2" : undefined }}>
                          <td style={{ padding: "8px 12px", fontSize: ".8rem", color: "#94a3b8" }}>{s.index}</td>
                          <td style={{ padding: "8px 12px", fontSize: ".82rem", fontWeight: 600, color: showAbsenceAlert ? "#b91c1c" : "#64748b" }}>{s.admissionNumber}</td>
                          <td style={{ padding: "8px 12px", fontSize: ".86rem", fontWeight: 600, color: "#0f172a" }}>
                            <span className={showAbsenceAlert ? "absence-alert-name" : undefined} title={showAbsenceAlert ? alertMeta?.title : undefined}>{s.name}</span>
                          </td>

                          <td style={{ padding: "8px 12px", textAlign: "center" }}>
                            {isPresent ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 999, background: "#ecfdf5", color: "#059669", fontWeight: 700, fontSize: ".76rem" }}>
                                <Check size={12} strokeWidth={3} /> Present
                              </span>
                            ) : isAbsent ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 999, background: "#fef2f2", color: "#dc2626", fontWeight: 700, fontSize: ".76rem" }}>
                                <X size={12} strokeWidth={3} /> Absent
                              </span>
                            ) : isLate ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 999, background: "#fffbeb", color: "#b45309", fontWeight: 700, fontSize: ".76rem" }}>
                                Late
                              </span>
                            ) : (
                              <span style={{ color: "#94a3b8", fontSize: ".8rem" }}>—</span>
                            )}
                          </td>

                          <td style={{ padding: "8px 12px", textAlign: "center" }}>
                            {s.attentive ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 4, background: "var(--cobalt-soft)", color: "var(--cobalt)", fontWeight: 700, fontSize: ".74rem" }}>
                                <Check size={11} strokeWidth={3} /> Attentive
                              </span>
                            ) : (
                              <span style={{ color: "#cbd5e1" }}>—</span>
                            )}
                          </td>

                          <td style={{ padding: "8px 12px", textAlign: "center" }}>
                            {s.assignmentSubmitted ? (
                              s.remarks?.toLowerCase().includes("late") ? (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 4, background: "#fffbeb", color: "#b45309", border: "1px solid #fde68a", fontWeight: 700, fontSize: ".74rem" }}>
                                  <Clock size={11} strokeWidth={2.5} /> Late
                                </span>
                              ) : (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 4, background: "#eff6ff", color: "#2563eb", fontWeight: 700, fontSize: ".74rem" }}>
                                  <Check size={11} strokeWidth={3} /> Submitted
                                </span>
                              )
                            ) : (
                              <span style={{ color: "#cbd5e1" }}>—</span>
                            )}
                          </td>

                          <td style={{ padding: "8px 12px", fontSize: ".8rem", color: "#475569" }}>
                            {s.remarks || <span style={{ color: "#cbd5e1" }}>—</span>}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} style={{ padding: "24px 12px", textAlign: "center", color: "#94a3b8", fontSize: ".85rem" }}>
                        No students found matching your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
              {canEdit && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    const sessionObj = inspectSession.session;
                    setInspectSession(null);
                    setSelected(sessionObj);
                  }}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 16px", borderRadius: 8, fontSize: ".86rem" }}
                >
                  <Edit3 size={14} /> Edit This Attendance
                </button>
              )}
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setInspectSession(null)}
                style={{ padding: "8px 20px", borderRadius: 8, fontSize: ".86rem" }}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 2: ASSIGNMENT DETAILS INSPECTION FOR CLASS SESSIONS
         ========================================================================= */}
      {inspectAssignment && (
        <Modal
          title={`Assignment Details — ${inspectAssignment.title}`}
          close={() => setInspectAssignment(null)}
          style={{ maxWidth: 720, width: "min(720px, calc(100% - 20px))" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, padding: "12px 16px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontWeight: 800, fontSize: "1.05rem", color: "#0f172a" }}>{inspectAssignment.title}</span>
                  {assignmentTypeBadge(inspectAssignment.kind)}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontSize: ".84rem", color: "#475569" }}>
                  <span>Class: <strong>{inspectAssignment.className}</strong> · Batch: <strong>{inspectAssignment.batchName}</strong></span>
                  <span>·</span>
                  <span>Subject: <strong>{inspectAssignment.subjectName}</strong></span>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                <span style={{ fontSize: ".76rem", color: "#64748b" }}>Submission Deadline:</span>
                <strong style={{ fontSize: ".9rem", color: "#b91c1c" }}>{formatDateDisplay(inspectAssignment.dueOn)}</strong>
                {submissionDateBadge(inspectAssignment.dueOn)}
              </div>
            </div>

            {/* Description / Instructions */}
            {inspectAssignment.instructionsText && (
              <div style={{ padding: "12px 14px", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                <span style={{ fontSize: ".8rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Instructions / Guidance:</span>
                <p style={{ margin: "6px 0 0 0", fontSize: ".88rem", color: "#334155", lineHeight: 1.5 }}>
                  {inspectAssignment.instructionsText}
                </p>
              </div>
            )}

            {/* Covered Topics */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: ".82rem", fontWeight: 700, color: "#475569" }}>
                Covered Topics & Subtopics:
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {inspectAssignment.topicIds.map(topId => {
                  const top = list(data, "topics").find(t => t.id === topId);
                  return (
                    <span
                      key={topId}
                      style={{
                        padding: "3px 10px",
                        borderRadius: 6,
                        background: "var(--cobalt-tint)",
                        color: "var(--cobalt-dark)",
                        fontWeight: 700,
                        fontSize: ".8rem",
                        border: "1px solid var(--cobalt-line)"
                      }}
                    >
                      {top?.name ? String(top.name) : "Topic " + topId}
                    </span>
                  );
                })}
                {inspectAssignment.subtopicIds.map(subId => {
                  const sub = list(data, "subtopics").find(st => st.id === subId);
                  return (
                    <span
                      key={subId}
                      style={{
                        padding: "3px 10px",
                        borderRadius: 6,
                        background: "#f1f5f9",
                        color: "#475569",
                        fontWeight: 600,
                        fontSize: ".78rem",
                        border: "1px solid #e2e8f0"
                      }}
                    >
                      {sub?.name ? String(sub.name) : "Subtopic"}
                    </span>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
              {canEdit && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    const item = inspectAssignment.item;
                    setInspectAssignment(null);
                    setActiveRoster(item);
                  }}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 16px", borderRadius: 8, fontSize: ".86rem" }}
                >
                  <ClipboardList size={14} /> Review Student Submissions
                </button>
              )}
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setInspectAssignment(null)}
                style={{ padding: "8px 20px", borderRadius: 8, fontSize: ".86rem" }}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 3: WORK ROSTER (STUDENT SUBMISSIONS TRACKING)
         ========================================================================= */}
      {activeRoster && (
        <Modal
          title={`Submissions — ${activeRoster.title}`}
          close={() => setActiveRoster(null)}
          style={{ maxWidth: 900, width: "min(900px, calc(100% - 20px))", maxHeight: "92dvh" }}
        >
          <WorkRoster
            kind="assignments"
            parent={activeRoster}
            data={data}
            demo={false}
            run={run}
            close={() => setActiveRoster(null)}
          />
        </Modal>
      )}

      {/* =========================================================================
          MODAL 4: DELETE CONFIRMATION
         ========================================================================= */}
      {deleteTarget && (
        <Modal
          title="Delete Record"
          close={() => !deleteBusy && setDeleteTarget(null)}
          style={{ maxWidth: 480 }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "12px 14px", background: "#fef2f2", border: "1px solid #fee2e2", borderRadius: 8 }}>
              <AlertCircle size={22} style={{ color: "#dc2626", flexShrink: 0, marginTop: 2 }} />
              <div>
                <p style={{ margin: 0, fontWeight: 700, fontSize: ".92rem", color: "#991b1b" }}>
                  Confirm Deletion
                </p>
                <p style={{ margin: "4px 0 0 0", fontSize: ".84rem", color: "#7f1d1d", lineHeight: 1.5 }}>
                  Are you sure you want to delete <strong>{deleteTarget.label}</strong>?
                  This action cannot be undone.
                </p>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDeleteTarget(null)}
                disabled={deleteBusy}
                style={{ padding: "8px 18px", borderRadius: 6, fontSize: ".86rem" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteBusy}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 20px",
                  borderRadius: 6,
                  fontWeight: 600,
                  fontSize: ".86rem",
                  background: "#dc2626",
                  color: "#ffffff",
                  border: "none",
                  cursor: deleteBusy ? "not-allowed" : "pointer"
                }}
              >
                <Trash2 size={14} /> {deleteBusy ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 5: ATTENDANCE EDITOR (ONLY FOR ATTENDANCE PAGE)
         ========================================================================= */}
      {selected && (
        <Modal
          title={selected === true ? "Mark Attendance" : "Edit Attendance"}
          close={() => setSelected(null)}
          style={{ maxWidth: 860, width: "min(860px, calc(100% - 20px))", maxHeight: "92dvh" }}
        >
          <AttendanceEditor
            data={data}
            entry={selected === true ? undefined : selected}
            run={run}
            close={() => setSelected(null)}
            role={role}
            staffId={staffId}
            userName={userName}
          />
        </Modal>
      )}

      {/* =========================================================================
          MODAL 6: CLASS SESSION ASSIGNMENT EDITOR (ONLY FOR CLASS SESSIONS PAGE)
         ========================================================================= */}
      {selectedAssignment && (
        <Modal
          title={selectedAssignment === true ? "New Class Assignment" : "Edit Class Assignment"}
          close={() => setSelectedAssignment(null)}
          style={{ maxWidth: 860, width: "min(860px, calc(100% - 20px))", maxHeight: "92dvh" }}
        >
          <ClassSessionAssignmentEditor
            data={data}
            entry={selectedAssignment === true ? undefined : selectedAssignment}
            run={run}
            close={() => setSelectedAssignment(null)}
            role={role}
            staffId={staffId}
            userName={userName}
          />
        </Modal>
      )}
    </>
  );
}
export function WorkRoster({ kind, parent, data, demo, run, close }: { kind: "marks" | "assignments"; parent: Item; data: Data; demo: boolean; run: RunCommand; close: () => void }) {
  const marks = kind === "marks";
  const statuses = marks ? scoreStatuses : workStatuses;
  const students = eligibleRoster(data, parent.staff_assignment_id, String(marks ? parent.assessment_on : parent.assigned_on));
  const previous = list(data, marks ? "assessment_scores" : "assignment_submissions").filter(r => r[marks ? "assessment_id" : "assignment_id"] === parent.id);
  const questions = marks ? list(data, "assessment_questions").filter(row => row.assessment_id === parent.id).sort((a, b) => Number(a.question_number) - Number(b.question_number)) : [];
  const [showQuestions, setShowQuestions] = useState(false);
  const [questionMarks, setQuestionMarks] = useState<Record<string, Record<string, string>>>(() => Object.fromEntries(students.map(student => {
    const score = previous.find(row => row.student_id === student.id);
    return [student.id, Object.fromEntries(list(data, "assessment_question_scores").filter(row => row.score_id === score?.id).map(row => [String(row.question_id), String(row.marks)]))];
  })));
  const [rows, setRows] = useState<Record<string, { status: string; marks: string; feedback: string }>>(() => Object.fromEntries(students.map(student => {
    const row = previous.find(record => record.student_id === student.id);
    return [student.id, { status: String(row?.status ?? (marks ? "not_evaluated" : "not_submitted")), marks: String(row?.marks ?? ""), feedback: String(row?.feedback ?? "") }];
  })));
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [schoolFilter, setSchoolFilter] = useState("");
  const studentSchool = (student: Item) =>
    typeof student.school_name === "string" && student.school_name.trim() ? student.school_name.trim() : null;
  const schools = [...new Set(students.map(studentSchool).filter((name): name is string => Boolean(name)))].sort((a, b) =>
    a.localeCompare(b)
  );
  const hasMissingSchool = students.some(student => studentSchool(student) === null);
  const visibleStudents = students.filter(
    student =>
      !schoolFilter ||
      (schoolFilter === "missing" ? studentSchool(student) === null : studentSchool(student) === schoolFilter.slice(7))
  );
  function change(id: string, field: "status" | "marks" | "feedback", value: string) {
    setRows(prev => {
      const current = prev[id];
      const nextStatus =
        field === "marks" && value !== ""
          ? marks || current.status === "not_submitted" || current.status === "submitted"
            ? "evaluated"
            : current.status
          : current.status;
      const clearMarks =
        field === "status" &&
        (marks ? value !== "evaluated" : value === "not_submitted" || value === "excused");
      return {
        ...prev,
        [id]: {
          ...current,
          [field]: value,
          ...(field === "marks" ? { status: nextStatus } : {}),
          ...(clearMarks ? { marks: "" } : {}),
        },
      };
    });
  }
  async function save(draft: boolean) {
    setBusy(true); setNotice("");
    try {
      const hasMax = parent.max_marks != null && Number(parent.max_marks) > 0;
      const maxCap = hasMax ? Number(parent.max_marks) : Infinity;
      const parsed = students.map(student => {
        const row = rows[student.id], value = row.marks === "" ? null : Number(row.marks);
        if ((marks && row.status === "evaluated" && value === null) || (value !== null && (!Number.isFinite(value) || value < 0 || value > maxCap))) throw new Error("Check the marks for " + student.name + ".");
        const question_marks: Record<string, number | null> = {};
        let mapped = 0;
        if (marks && row.status === "evaluated") for (const question of questions) {
          const raw = questionMarks[student.id]?.[question.id] ?? "";
          const score = raw === "" ? null : Number(raw);
          if (score !== null && (!Number.isFinite(score) || score < 0 || score > Number(question.max_marks))) throw new Error("Check question " + question.question_number + " for " + student.name + ".");
          if (score !== null) mapped += score;
          question_marks[question.id] = score;
        }
        if (value !== null && mapped > value) throw new Error("Mapped question marks exceed the total for " + student.name + ".");
        return { ...row, marks: value, student_id: student.id, ...(marks ? { question_marks } : {}) };
      });
      await run({ operation: "roster", kind, parent: parent.id, draft, rows: parsed }); close();
    } catch (error) { setNotice((error as Error).message); } finally { setBusy(false); }
  }
  async function importMarks(file?: File) {
    if (!file) return;
    setNotice("");
    try {
      const sheet = await readSpreadsheet(file);
      const updates: typeof rows = {};
      for (const line of sheet) {
        const student = students.find(s => s.id === line.student_id || s.admission_number === line.admission_number);
        if (!student) throw new Error("A spreadsheet row does not match an eligible admission number.");
        const raw = line.marks?.trim() ?? "";
        const hasMax = parent.max_marks != null && Number(parent.max_marks) > 0;
        if (raw !== "" && (!Number.isFinite(Number(raw)) || Number(raw) < 0 || (hasMax && Number(raw) > Number(parent.max_marks)))) throw new Error("Invalid marks for " + student.name + ".");
        const status = line.status || (raw !== "" ? "evaluated" : "not_evaluated");
        if (!(statuses as readonly string[]).includes(status)) throw new Error("Invalid status for " + student.name + ".");
        updates[student.id] = { status, marks: raw, feedback: line.feedback ?? "" };
      }
      setRows(value => ({ ...value, ...updates }));
    } catch (error) { setNotice((error as Error).message); }
  }
  return <Modal title={(marks ? "Marks · " : "Assignment Marks & Submissions · ") + parent.title} close={close}>
    <div className="record-form">
      {!marks && !demo && <RecordFile type="assignment" id={parent.id} exists={Boolean(list(data, "assignments").find(row => row.id === parent.id)?.attachment_path)} />}
      <p>{parent.max_marks != null ? "Maximum score " + parent.max_marks + ". " : ""}{schoolFilter ? `${visibleStudents.length} of ${students.length}` : students.length} eligible students.</p>
      <div className="row-field">
        {marks ? <label className="button button-secondary upload-label"><Upload size={15} /> Import scores<input aria-label="Import scores" type="file" accept=".csv,.xlsx" onChange={e => void importMarks(e.target.files?.[0])} /></label> : <KindSelect name="Set all submission statuses" blank="Set all statuses" options={statuses} onChange={value => { if (value) setRows(old => Object.fromEntries(Object.entries(old).map(([id, row]) => [id, { ...row, status: value }]))); }} />}
        {(schools.length > 0 || hasMissingSchool) && (
          <select aria-label="Filter by school" value={schoolFilter} onChange={e => setSchoolFilter(e.target.value)}>
            <option value="">All schools</option>
            {schools.map(name => <option key={name} value={`school:${name}`}>{name}</option>)}
            {hasMissingSchool && <option value="missing">School not recorded</option>}
          </select>
        )}
      </div>
      {questions.length > 0 && <label className="checkbox-field"><input type="checkbox" checked={showQuestions} onChange={e => setShowQuestions(e.target.checked)} /> Enter question marks</label>}
      {visibleStudents.length ? <div className="table-scroll roster-table"><table><thead><tr><th>Student</th><th>School</th><th>Status</th><th>Marks</th><th>Feedback</th>{showQuestions && questions.map(q => <th key={q.id}>Q{String(q.question_number)} / {String(q.max_marks)}</th>)}</tr></thead><tbody>{visibleStudents.map(s => <tr key={s.id}><td data-label="Student">{String(s.name)}</td><td data-label="School">{studentSchool(s) ?? "School not recorded"}</td><td data-label="Status"><KindSelect name={"Status for " + s.name} options={statuses} value={rows[s.id]?.status} onChange={value => { if (value) change(s.id, "status", value); }} /></td><td data-label="Marks"><input type="number" aria-label={"Marks for " + s.name} min="0" max={parent.max_marks != null ? Number(parent.max_marks) : undefined} step="any" disabled={marks ? rows[s.id].status === "absent" : rows[s.id].status === "excused"} value={rows[s.id]?.marks ?? ""} onChange={e => change(s.id, "marks", e.target.value)} /></td><td data-label="Feedback"><input aria-label={"Feedback for " + s.name} value={rows[s.id]?.feedback ?? ""} onChange={e => change(s.id, "feedback", e.target.value)} /></td>{showQuestions && questions.map(q => <td key={q.id} data-label={`Q${q.question_number} / ${q.max_marks}`}><input aria-label={"Question " + q.question_number + " marks for " + s.name} type="number" min="0" max={Number(q.max_marks)} step="any" disabled={rows[s.id].status !== "evaluated"} value={questionMarks[s.id]?.[q.id] ?? ""} onChange={e => setQuestionMarks(old => ({ ...old, [s.id]: { ...old[s.id], [q.id]: e.target.value } }))} /></td>)}</tr>)}</tbody></table></div> : <Empty title="No eligible students" />}
      {notice && <Notice type="error">{notice}</Notice>}
      <div className="form-actions"><button className="button button-secondary" onClick={close}>Close</button>{marks && !previous.some(row => row.draft === false) && <button className="button button-secondary" disabled={busy || !students.length} onClick={() => save(true)}>Save draft</button>}<button className="button button-primary" disabled={busy || !students.length} onClick={() => save(false)}>{marks ? "Submit final marks" : "Save marks & submissions"}</button></div>
    </div>
  </Modal>;
}
