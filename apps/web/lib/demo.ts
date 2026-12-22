import { type Data, type Item, list, rowName } from "./catalog";
import { dateKey, relativeDate } from "./metrics";
import { guidanceNarrativeFields, matchesGuidanceAudience, PSYCHOLOGY_SECTIONS, sectionPermissionsSchema } from "./psychology";
import { filterTimetableEntriesForStaff } from "./timetable-slots";
import { assignedSyllabusPlans } from "./syllabus-tracker-plans";
import { parseHandledSubjects } from "./staff-subjects";
import { demoSchoolExamSchedule } from "./exam-schedule";

const id = (value: number) => "00000000-0000-4000-8000-" + String(value).padStart(12, "0");

export function demoData(today = dateKey()): Data {
  const classes = Array.from({ length: 7 }, (_, i) => ({ id: id(100 + i), name: "Class " + (i + 6), description: "Academic year group" }));
  const year = { id: id(190), name: "2026–27", starts_on: "2026-04-01", ends_on: "2027-03-31" };
  const batches = classes.flatMap((entry, i) =>
    ["A", "B"].map((letter, j) => ({ id: id(200 + i * 2 + j), name: "Batch " + letter, class_id: entry.id, academic_year_id: year.id }))
  );
  const teacherNames = ["Priya Sharma", "Meera Iyer", "Kavya Menon", "Vikram Rao", "Ananya Das", "Arjun Nair", "Divya Raman", "Rohit Verma"];
  const staff = [
    ...teacherNames.map((name, i) => ({
      id: id(300 + i),
      name,
      email: name.toLowerCase().replace(" ", ".") + "@example.test",
      phone: "+91 98400 1000" + i,
      active: true,
      employment_status: "employed",
      email_consent: false,
      whatsapp_consent: false,
    })),
    {
      id: id(350),
      name: "Dr. Kavitha Nair",
      email: "kavitha.nair@example.test",
      phone: "+91 98400 22001",
      qualifications: "M.Sc. Counselling Psychology",
      joining_date: "2025-06-15",
      active: true,
      employment_status: "employed",
      email_consent: false,
      whatsapp_consent: false,
    },
  ];
  const subjects = ["Mathematics", "English", "Science", "Social Science", "Computer Science", "Tamil", "Physics", "Chemistry"].map((name, i) => ({ id: id(400 + i), name }));
  const cohortNames = ["Aarav Mehta", "Ananya Patel", "Ishaan Rao", "Diya Sharma", "Riya Krishnan", "Kabir Shah", "Myra Nair", "Vivaan Das", "Saanvi Iyer", "Rohan Gupta", "Aditya Ravi", "Sara Thomas", "Ira Menon", "Arun Kumar"];
  const students = Array.from({ length: 112 }, (_, i) => ({
    id: id(500 + i),
    name: cohortNames[i % 14] + (i >= 14 ? " " + ["", "S.", "R.", "M.", "A.", "P.", "K.", "V."][Math.floor(i / 14)] : ""),
    admission_number: "SCM-" + String(1001 + i),
    batch_id: batches[i % 14].id,
    school_name: Math.floor(i / 14) % 2 ? "Silver Oak School" : "Greenfield School",
    stream: i % 14 >= 10
      ? (Math.floor(i / 14) % 2 ? "Tamil, English, Physics, Chemistry, Mathematics, Computer Science" : "Tamil, English, Physics, Chemistry, Mathematics, Biology")
      : "Common (All Subjects)",
    active: true,
    academic_status: "enrolled",
  }));
  const staff_assignments = batches.map((batch, i) => ({ id: id(700 + i), batch_id: batch.id, subject_id: subjects[i % 8].id, staff_id: staff[i % 8].id, active: true }));
  const todayObj = new Date(today + "T12:00:00Z");
  const scheduleDay = todayObj.getUTCDay() === 0 ? relativeDate(today, 1) : today;
  const slotTimes = [
    ["06:00", "07:00"],
    ["18:00", "19:00"],
    ["19:00", "20:00"],
    ["06:00", "07:00"],
    ["18:00", "19:00"],
  ];
  const timetable_entries = staff_assignments.slice(0, 5).map((a, i) => ({
    id: id(800 + i),
    title: subjects[i].name,
    class_id: batches[i].class_id,
    staff_assignment_id: a.id,
    starts_at: scheduleDay + "T" + slotTimes[i][0] + ":00+05:30",
    ends_at: scheduleDay + "T" + slotTimes[i][1] + ":00+05:30",
    status: "scheduled",
  }));
  const class_sessions = Array.from({ length: 98 }, (_, i) => ({
    id: id(1000 + i),
    request_id: id(1000 + i),
    timetable_id: i < 2 ? timetable_entries[i].id : null,
    date: i < 2 ? today : relativeDate(today, -(1 + Math.floor((i - 2) / 2))),
    staff_assignment_id: staff_assignments[i % 14].id,
    duration_minutes: 45,
    status: "completed",
    notes: ["Topic review", "Group practice", "Guided discussion"][i % 3],
  }));
  const attendance_records = class_sessions.flatMap((session, i) =>
    students
      .filter(s => s.batch_id === staff_assignments[i % 14].batch_id)
      .map((s, j) => ({
        id: id(2000 + i * 8 + j),
        student_id: s.id,
        session_id: session.id,
        status: (i * 3 + j * 7) % 19 < (j === 0 ? 6 : 2) + (Math.floor(i / 14) % 3) ? "absent" : (i + j) % 22 === 0 ? "late" : "present",
      }))
  );
  const assessments = Array.from({ length: 28 }, (_, i) => ({
    id: id(3000 + i),
    title: ["Weekly review", "Unit test", "Monthly assessment"][i % 3],
    staff_assignment_id: staff_assignments[i % 14].id,
    assessment_on: relativeDate(today, -i * 2),
    assessment_type: "unit_test",
    max_marks: 50,
    pass_marks: 20,
  }));
  const assessment_scores = assessments.flatMap((entry, i) =>
    students
      .filter(s => s.batch_id === staff_assignments[i % 14].batch_id)
      .map((s, j) => ({
        id: id(4000 + i * 8 + j),
        assessment_id: entry.id,
        student_id: s.id,
        status: "evaluated",
        marks: j === 0 ? 17 + (i % 9) : 33 + ((i * 7 + j * 4) % 17),
        draft: false,
      }))
  );
  const syllabi = staff_assignments.map((a, i) => ({ id: id(7100 + i), name: "Subject curriculum", class_id: batches[i].class_id, academic_year_id: year.id, subject_id: a.subject_id }));
  const chapters = syllabi.map((a, i) => ({ id: id(7200 + i), name: "Core concepts", syllabus_id: a.id, position: 1 }));
  const topics = chapters.map((a, i) => ({
    id: id(5000 + i),
    name: ["Linear equations", "Reading comprehension", "Energy and motion", "Map interpretation", "Data and algorithms", "Literary analysis", "Electricity", "Chemical reactions"][i % 8],
    chapter_id: a.id,
    estimated_minutes: 120,
    weight: 1,
  }));
  const subtopics = topics.map((t, i) => ({
    id: id(5500 + i),
    name: ["Foundations & concepts", "Worked examples", "Applied problems", "Key definitions"][i % 4],
    topic_id: t.id,
    estimated_minutes: 45,
    weight: 1,
  }));
  const physicsSubject = subjects.find(s => s.name === "Physics");
  if (physicsSubject) {
    const physicsTemplates: Array<{ className: string; chapters: Array<{ name: string; position: number; topics: Array<{ name: string; minutes: number; subtopics: Array<{ name: string; minutes: number }> }> }> }> = [
      {
        className: "Class 11",
        chapters: [
          {
            name: "Units and Measurements",
            position: 1,
            topics: [
              { name: "SI Units and Dimensional Analysis", minutes: 50, subtopics: [{ name: "Fundamental and derived quantities", minutes: 20 }, { name: "Dimensional formulas and checking equations", minutes: 30 }] },
              { name: "Errors and Significant Figures", minutes: 45, subtopics: [{ name: "Absolute, relative, and percentage errors", minutes: 25 }, { name: "Significant figures and rounding off", minutes: 20 }] },
            ],
          },
          {
            name: "Kinematics",
            position: 2,
            topics: [
              { name: "Motion in a Straight Line", minutes: 60, subtopics: [{ name: "Velocity-time and position-time graphs", minutes: 30 }, { name: "Kinematic equations and free fall", minutes: 30 }] },
              { name: "Vectors and Projectile Motion", minutes: 60, subtopics: [{ name: "Vector resolution and dot/cross products", minutes: 30 }, { name: "Trajectory, range, and time of flight", minutes: 30 }] },
            ],
          },
          {
            name: "Laws of Motion",
            position: 3,
            topics: [
              { name: "Newton Laws and Free-Body Diagrams", minutes: 60, subtopics: [{ name: "Tension, normal reaction, and pulleys", minutes: 35 }, { name: "Conservation of linear momentum", minutes: 25 }] },
            ],
          },
        ],
      },
      {
        className: "Class 12",
        chapters: [
          {
            name: "Electric Charges and Fields",
            position: 1,
            topics: [
              { name: "Coulomb Law and Electric Field", minutes: 60, subtopics: [{ name: "Vector form of Coulomb law", minutes: 30 }, { name: "Electric dipole and field lines", minutes: 30 }] },
              { name: "Electric Flux and Gauss Law", minutes: 60, subtopics: [{ name: "Gauss theorem statement", minutes: 25 }, { name: "Field of wire, sheet, and spherical shell", minutes: 35 }] },
            ],
          },
          {
            name: "Current Electricity",
            position: 2,
            topics: [
              { name: "Ohm Law and Drift Velocity", minutes: 50, subtopics: [{ name: "Electron drift and mobility", minutes: 25 }, { name: "EMF, internal resistance, and cells", minutes: 25 }] },
              { name: "Kirchhoff Rules and Wheatstone Bridge", minutes: 60, subtopics: [{ name: "Junction and loop circuit analysis", minutes: 35 }, { name: "Balanced bridge and meter bridge", minutes: 25 }] },
            ],
          },
          {
            name: "Ray Optics and Optical Instruments",
            position: 3,
            topics: [
              { name: "Reflection, Refraction and TIR", minutes: 60, subtopics: [{ name: "Total internal reflection and optical fibers", minutes: 30 }, { name: "Prism deviation and dispersion", minutes: 30 }] },
              { name: "Lenses and Optical Instruments", minutes: 55, subtopics: [{ name: "Lens maker formula and thin lenses", minutes: 30 }, { name: "Compound microscope and telescope", minutes: 25 }] },
            ],
          },
        ],
      },
    ];
    let seq = 0;
    for (const tpl of physicsTemplates) {
      const cls = classes.find(c => c.name === tpl.className);
      if (!cls) continue;
      let sy = syllabi.find(s => s.class_id === cls.id && s.subject_id === physicsSubject.id);
      if (!sy) {
        sy = { id: id(9100 + seq++), name: `Physics Curriculum - ${tpl.className}`, class_id: cls.id, academic_year_id: year.id, subject_id: physicsSubject.id };
        syllabi.push(sy);
      }
      for (const ch of tpl.chapters) {
        const chId = id(9200 + seq++);
        chapters.push({ id: chId, name: ch.name, syllabus_id: sy.id, position: ch.position });
        for (const tp of ch.topics) {
          const tpId = id(9300 + seq++);
          topics.push({ id: tpId, name: tp.name, chapter_id: chId, estimated_minutes: tp.minutes, weight: 2 });
          for (const st of tp.subtopics) {
            subtopics.push({ id: id(9500 + seq++), name: st.name, topic_id: tpId, estimated_minutes: st.minutes, weight: 1 });
          }
        }
      }
    }
  }
  const topic_progress = staff_assignments.map((a, i) => ({ id: id(5100 + i), staff_assignment_id: a.id, topic_id: topics[i].id, completion: 50 + ((i * 13) % 51), target_on: relativeDate(today, i - 3), status: i === 0 ? "delayed" : "in_progress" }));
  const assignments = staff_assignments.map((a, i) => ({ id: id(6000 + i), title: ["Skills practice", "Chapter review", "Reading exercise"][i % 3], staff_assignment_id: a.id, assigned_on: relativeDate(today, -i), due_on: relativeDate(today, 5 - i), max_marks: 20 }));
  const assignment_submissions = assignments.flatMap((entry, i) =>
    students
      .filter(s => s.batch_id === staff_assignments[i % 14].batch_id)
      .map((s, j) => ({
        id: id(8000 + i * 8 + j),
        assignment_id: entry.id,
        student_id: s.id,
        status: (i + j) % 4 === 0 ? "not_submitted" : (i + j) % 5 === 0 ? "late" : "submitted",
      }))
  );
  const calendar_events = [
    { id: id(6500), title: "Faculty planning meeting", event_type: "meeting", starts_at: relativeDate(today, 1) + "T10:00:00+05:30", ends_at: relativeDate(today, 1) + "T11:00:00+05:30" },
    { id: id(6501), title: "Monthly assessment review", event_type: "assessment", starts_at: relativeDate(today, 3) + "T11:30:00+05:30", ends_at: relativeDate(today, 3) + "T12:15:00+05:30" },
    { id: id(6502), title: "Assignment submission deadline", event_type: "deadline", starts_at: relativeDate(today, 5) + "T15:00:00+05:30", ends_at: relativeDate(today, 5) + "T16:00:00+05:30" },
  ];

  // Psychologist Demo Records (strictly private by default, only shared reports project outward)
  const psychologistId = id(3001);
  const psychologist_profiles = [
    {
      id: psychologistId,
      staff_id: id(350),
      qualification: "M.Sc. Counselling Psychology",
      designation: "School Psychologist",
      account_status: "active",
      created_at: relativeDate(today, -120) + "T09:00:00Z",
    },
  ];
  const psychologist_scope_assignments = [
    { id: id(3101), psychologist_id: psychologistId, class_id: classes[0].id, batch_id: null, is_active: true },
    { id: id(3102), psychologist_id: psychologistId, class_id: classes[1].id, batch_id: null, is_active: true },
  ];
  const psychologist_student_assignments = [
    { id: id(3151), psychologist_id: psychologistId, student_id: students[0].id, is_active: true },
    { id: id(3152), psychologist_id: psychologistId, student_id: students[1].id, is_active: true },
    { id: id(3153), psychologist_id: psychologistId, student_id: students[2].id, is_active: true },
  ];

  const psychAssess1Id = id(3201);
  const psychAssess2Id = id(3202);
  const psychology_assessments = [
    {
      id: psychAssess1Id,
      psychologist_id: psychologistId,
      student_id: students[0].id,
      academic_year_id: year.id,
      assessment_date: relativeDate(today, -35),
      assessment_month: relativeDate(today, -35).slice(0, 7),
      status: "completed",
      overall_monthly_rating: 3,
      revision_number: 1,
      request_id: id(3291),
      created_at: relativeDate(today, -35) + "T10:00:00Z",
    },
    {
      id: psychAssess2Id,
      psychologist_id: psychologistId,
      student_id: students[0].id,
      academic_year_id: year.id,
      assessment_date: relativeDate(today, -5),
      assessment_month: today.slice(0, 7),
      status: "completed",
      overall_monthly_rating: 4,
      revision_number: 1,
      request_id: id(3292),
      created_at: relativeDate(today, -5) + "T11:30:00Z",
    },
  ];
  const psychology_assessment_sections = [
    {
      id: id(3301),
      assessment_id: psychAssess2Id,
      section_key: "emotional_wellbeing",
      selected_observations: ["Exam-related stress", "Willingness to express feelings"],
      observation_details: { "Exam-related stress": "area_requiring_support", "Willingness to express feelings": "strength" },
      manual_notes: "Student openly discussed pre-exam nervousness and responded well to calming breathing routines.",
      is_completed: true,
    },
    {
      id: id(3302),
      assessment_id: psychAssess2Id,
      section_key: "learning_attitude",
      selected_observations: ["Interest in learning", "Curiosity and willingness to ask questions"],
      observation_details: { "Interest in learning": "strength", "Curiosity and willingness to ask questions": "strength" },
      manual_notes: "Shows steady curiosity in problem-solving tasks when given clear milestones.",
      is_completed: true,
    },
    {
      id: id(3303),
      assessment_id: psychAssess2Id,
      section_key: "attention_concentration",
      selected_observations: ["Ability to remain focused", "Task completion"],
      observation_details: { "Ability to remain focused": "mixed_observation", "Task completion": "strength" },
      manual_notes: "Sustains attention for 20-minute blocks best when distraction triggers are minimised.",
      is_completed: true,
    },
    {
      id: id(3304),
      assessment_id: psychAssess2Id,
      section_key: "social_behaviour",
      selected_observations: ["Teamwork and cooperation", "Respect for others"],
      observation_details: { "Teamwork and cooperation": "strength", "Respect for others": "strength" },
      manual_notes: "Works respectfully in small pairs and responds well to peer encouragement.",
      is_completed: true,
    },
    {
      id: id(3305),
      assessment_id: psychAssess2Id,
      section_key: "personality_development",
      selected_observations: ["Responsibility", "Positive attitude"],
      observation_details: { Responsibility: "strength", "Positive attitude": "strength" },
      manual_notes: "Demonstrates consistent responsibility when checking homework planners.",
      is_completed: true,
    },
    {
      id: id(3306),
      assessment_id: psychAssess2Id,
      section_key: "academic_psychology",
      selected_observations: ["Student knows answers but lacks confidence.", "Exam fear affects student performance."],
      observation_details: { "Student knows answers but lacks confidence.": "area_requiring_support", "Exam fear affects student performance.": "area_requiring_support" },
      manual_notes: "Knows core concepts orally; hesitates during timed written tests due to fear of errors.",
      is_completed: true,
    },
    {
      id: id(3307),
      assessment_id: psychAssess2Id,
      section_key: "support_intervention",
      selected_observations: ["Confidence-building activities required", "Exam stress management required", "Teacher coordination required", "Follow-up session required"],
      observation_details: { "Confidence-building activities required": "area_requiring_support", "Exam stress management required": "area_requiring_support" },
      manual_notes: "Coordinate low-stakes timed practice checks with Mathematics teacher before monthly unit test.",
      is_completed: true,
    },
    {
      id: id(3308),
      assessment_id: psychAssess2Id,
      section_key: "monthly_assessment",
      selected_observations: ["Emotional well-being", "Learning attitude and mindset", "Academic psychology"],
      observation_details: {},
      manual_notes: "Overall steady improvement observed across classroom confidence and preparation routines.",
      is_completed: true,
    },
  ];
  const psychology_monthly_ratings = [
    { id: id(3401), assessment_id: psychAssess1Id, assessment_area: "emotional_wellbeing", rating: 2 },
    { id: id(3402), assessment_id: psychAssess1Id, assessment_area: "learning_attitude", rating: 3 },
    { id: id(3403), assessment_id: psychAssess1Id, assessment_area: "academic_psychology", rating: 3 },
    { id: id(3411), assessment_id: psychAssess2Id, assessment_area: "emotional_wellbeing", rating: 3 },
    { id: id(3412), assessment_id: psychAssess2Id, assessment_area: "learning_attitude", rating: 4 },
    { id: id(3413), assessment_id: psychAssess2Id, assessment_area: "attention_concentration", rating: 4 },
    { id: id(3414), assessment_id: psychAssess2Id, assessment_area: "social_behaviour", rating: 4 },
    { id: id(3415), assessment_id: psychAssess2Id, assessment_area: "personality_development", rating: 4 },
    { id: id(3416), assessment_id: psychAssess2Id, assessment_area: "academic_psychology", rating: 3 },
    { id: id(3417), assessment_id: psychAssess2Id, assessment_area: "support_intervention_progress", rating: 4 },
  ];
  const student_stress_assessments = [
    {
      id: id(3501),
      student_id: students[0].id,
      psychologist_id: psychologistId,
      stress_level: 4,
      assessment_date: relativeDate(today, -35),
      observation_source: "psychologist_observation",
      confidential_notes: "Private note: elevated exam worry prior to midterm schedule.",
      next_review_date: relativeDate(today, -15),
      created_at: relativeDate(today, -35) + "T10:00:00Z",
    },
    {
      id: id(3502),
      student_id: students[0].id,
      psychologist_id: psychologistId,
      stress_level: 3,
      assessment_date: relativeDate(today, -5),
      observation_source: "counselling_check_in",
      confidential_notes: "Private note: stress eased after structured revision schedule.",
      next_review_date: relativeDate(today, 14),
      created_at: relativeDate(today, -5) + "T11:30:00Z",
    },
  ];
  const guidanceReportId = id(3601);
  const psychology_guidance_reports = [
    {
      id: guidanceReportId,
      psychologist_id: psychologistId,
      student_id: students[0].id,
      assessment_id: psychAssess2Id,
      stress_assessment_id: id(3502),
      report_title: "Classroom Confidence & Exam Readiness Support",
      report_date: relativeDate(today, -4),
      next_review_date: relativeDate(today, 14),
      status: "published",
      shared_stress_level: 3,
      share_stress_level: true,
      share_stress_trend: true,
      share_with_student: true,
      section_permissions: {
        academic_psychology: { audience: "admin_and_staff", include_observations: true, include_notes: false },
        support_intervention: { audience: "admin_and_staff", include_observations: true, include_notes: false },
      },
      approved_report_content: {
        selected_sections: ["academic_psychology", "support_intervention"],
        selected_observations: {
          academic_psychology: ["Student knows answers but lacks confidence.", "Exam fear affects student performance."],
        },
        guidance_summary: "Aarav responds positively to structured check-ins and benefits from low-pressure oral confirmation before timed tasks.",
        recommended_academic_support: "Break practice worksheets into two 15-minute sets with brief checkpoint feedback.",
        recommended_emotional_support: "Normalise mistakes during revision and reinforce step-by-step effort.",
        recommended_classroom_adjustments: "Provide 2-minute transition cues before timed quizzes.",
        teacher_action_points: "Check conceptual understanding verbally before graded timed checks.",
        followup_instructions: "Follow-up review scheduled in two weeks to assess quiz confidence.",
      },
      student_approved_content: {
        summary: "You have shown strong curiosity and steady effort in your lessons this month.",
        encouragement_note: "Remember that taking time to check your steps carefully helps you show what you already know.",
        study_tips: "Try breaking your revision into two calm 20-minute blocks with a 5-minute stretch break between them.",
        next_steps: "Practice two untimed sample questions first before timing yourself.",
        include_stress_level: false,
      },
      created_at: relativeDate(today, -4) + "T12:00:00Z",
      updated_at: relativeDate(today, -4) + "T12:00:00Z",
    },
  ];
  const psychology_report_shares = [
    {
      id: id(3701),
      psychologist_id: psychologistId,
      student_id: students[0].id,
      resource_type: "guidance_report",
      resource_id: guidanceReportId,
      recipient_type: "admin_and_staff",
      approved_fields: {
        include_observations: true,
        include_manual_notes: false,
        section_keys: ["academic_psychology", "support_intervention"],
        include_monthly_ratings: false,
        include_stress_level: true,
        include_stress_trend: true,
        include_guidance_summary: true,
        include_academic_support: true,
        include_emotional_support: true,
        include_classroom_adjustments: true,
        include_teacher_actions: true,
        include_followup_instructions: true,
      },
      shared_at: relativeDate(today, -4) + "T12:05:00Z",
      revoked_at: null,
      is_active: true,
    },
    {
      id: id(3702),
      psychologist_id: psychologistId,
      student_id: students[0].id,
      resource_type: "guidance_report",
      resource_id: guidanceReportId,
      recipient_type: "student",
      approved_fields: { share_with_student: true, include_stress_level: false },
      shared_at: relativeDate(today, -4) + "T12:05:00Z",
      revoked_at: null,
      is_active: true,
    },
  ];
  const psychology_followups = [
    {
      id: id(3801),
      psychologist_id: psychologistId,
      student_id: students[0].id,
      assessment_id: psychAssess2Id,
      guidance_report_id: guidanceReportId,
      scheduled_date: relativeDate(today, 3),
      scheduled_time: "11:00",
      purpose: "Review pre-test confidence strategy and study pacing",
      progress_notes: "Initial calming routine agreed with student.",
      confidential_notes: "Private counselling note: verify sleep schedule before unit tests.",
      status: "pending",
      created_at: relativeDate(today, -4) + "T12:10:00Z",
    },
  ];

  const student_approved_guidance = [
    {
      id: guidanceReportId,
      student_id: students[0].id,
      report_title: "Classroom Confidence & Exam Readiness Support",
      report_date: relativeDate(today, -4),
      next_review_date: relativeDate(today, 14),
      psychologist_name: "Dr. Kavitha Nair",
      psychologist_designation: "School Psychologist",
      student_approved_content: psychology_guidance_reports[0].student_approved_content,
      shared_stress_level: null,
    },
  ];

  return {
    institutions: [{ id: id(1), name: "Northview Academy" }],
    institution_settings: [
      {
        id: id(2),
        institution_name: "Northview Academy",
        timezone: "Asia/Kolkata",
        working_days: [1, 2, 3, 4, 5, 6],
        class_minutes: 45,
        attendance_threshold: 75,
        assessment_threshold: 50,
        decline_threshold: 15,
        pending_threshold: 3,
        consecutive_absences: 3,
        ai_daily_limit: 20,
        retention_days: 365,
        syllabus_weighting: "weight",
        late_present: true,
        exclude_excused: true,
        ai_enabled: false,
      },
    ],
    classes,
    academic_years: [year],
    batches: [...batches, ...classes.map((group, i) => ({
      id: id(90000 + i), name: "No batch", is_class_roster: true,
      class_id: group.id, academic_year_id: year.id,
    }))],
    staff,
    subjects,
    students,
    staff_assignments,
    timetable_entries,
    class_sessions,
    attendance_records,
    assessments,
    assessment_scores,
    syllabi,
    chapters,
    topics,
    subtopics,
    topic_progress,
    assignments,
    assignment_submissions,
    calendar_events,
    session_topics: class_sessions.map((s, i) => ({ id: id(9000 + i), session_id: s.id, topic_id: topics[i % 14].id, revision: i % 11 === 0 })),
    session_subtopics: class_sessions.map((s, i) => ({ id: id(9500 + i), session_id: s.id, subtopic_id: subtopics[i % 14].id, revision: i % 11 === 0 })),
    student_enrollments: students.map((s, i) => ({ id: id(12000 + i), student_id: s.id, batch_id: s.batch_id, starts_on: "2026-04-01", ends_on: null })),
    notifications: [{ id: id(6600), title: "Faculty planning meeting", body: "Bring updated syllabus progress to the next faculty planning meeting.", published_at: today }],
    psychologist_profiles,
    psychologist_scope_assignments,
    psychologist_student_assignments,
    psychology_assessments,
    psychology_assessment_sections,
    psychology_monthly_ratings,
    student_stress_assessments,
    psychology_guidance_reports,
    psychology_report_shares,
    psychology_followups,
    psychology_audit_logs: [],
    student_approved_guidance,
  };
}

export function guidanceDemoReports(data: Data, role: "admin" | "staff", staffId?: string): Item[] {
  const shares = list(data, "psychology_report_shares");
  return list(data, "psychology_guidance_reports").flatMap(report => {
    if (report.status !== "published" && report.status !== "updated") return [];
    const grants = shares.filter(share =>
      share.resource_type === "guidance_report" && share.resource_id === report.id && share.is_active && !share.revoked_at &&
      matchesGuidanceAudience(share.recipient_type, role, [String(share.recipient_staff_id)], staffId)
    );
    if (!grants.length) return [];

    const parsed = sectionPermissionsSchema.safeParse(report.section_permissions);
    const permissions = parsed.success ? parsed.data : {};
    const source = (report.approved_report_content ?? {}) as Record<string, unknown>;
    const observations = (source.selected_observations ?? {}) as Record<string, string[]>;
    const notes = (source.manual_notes ?? {}) as Record<string, string>;
    const visible = PSYCHOLOGY_SECTIONS.filter(({ key }) => {
      const permission = permissions[key];
      return permission && matchesGuidanceAudience(permission.audience, role, permission.staff_ids, staffId) &&
        grants.some(share => {
          const keys = (share.approved_fields as Record<string, unknown> | undefined)?.section_keys;
          return share.recipient_type === permission.audience && Array.isArray(keys) && keys.includes(key);
        });
    });
    const writtenFields = grants.map(share => share.approved_fields as Record<string, unknown> | undefined)
      .find(fields => fields && fields.guidance_content !== false);
    if (!visible.length && !writtenFields) return [];

    const narrative = writtenFields ? Object.fromEntries(Object.entries(guidanceNarrativeFields)
      .filter(([, flag]) => writtenFields[flag] !== false)
      .map(([field]) => [field, source[field]])) : {};
    const psychologist = list(data, "psychologist_profiles").find(profile => profile.id === report.psychologist_id);
    return [{
      id: report.id,
      student_id: report.student_id,
      report_title: report.report_title,
      report_date: report.report_date,
      status: report.status,
      shared_at: report.shared_at,
      updated_at: report.updated_at,
      psychologist_name: rowName(data, "staff", psychologist?.staff_id),
      psychologist_designation: psychologist?.designation,
      next_review_date: writtenFields && writtenFields.include_followup_instructions !== false ? report.next_review_date : undefined,
      shared_stress_level: writtenFields?.include_stress_level && report.share_stress_level ? report.shared_stress_level : null,
      approved_content: {
        ...narrative,
        selected_sections: visible.map(({ key }) => key),
        selected_observations: Object.fromEntries(visible
          .filter(({ key }) => permissions[key]?.include_observations).map(({ key }) => [key, observations[key] ?? []])),
        manual_notes: Object.fromEntries(visible
          .filter(({ key }) => permissions[key]?.include_notes).map(({ key }) => [key, notes[key] ?? ""])),
        monthly_ratings: visible.some(({ key }) => key === "monthly_assessment" && permissions[key]?.include_observations)
          ? source.monthly_ratings : {},
      },
    }];
  });
}

export function sharedStressDemo(data: Data, role: "admin" | "staff", staffId?: string): Item[] {
  const assessments = list(data, "student_stress_assessments");
  const reports = list(data, "psychology_guidance_reports");
  const shared = new Map<string, Item>();
  const shares = list(data, "psychology_report_shares")
    .filter(share => share.is_active && !share.revoked_at &&
      matchesGuidanceAudience(share.recipient_type, role, [String(share.recipient_staff_id)], staffId))
    .sort((a, b) => String(b.shared_at).localeCompare(String(a.shared_at)));

  for (const share of shares) {
    const studentId = String(share.student_id);
    if (shared.has(studentId)) continue;
    const fields = (share.approved_fields ?? {}) as Record<string, unknown>;
    const matchesStudent = (item: Item) => item.student_id === share.student_id && item.psychologist_id === share.psychologist_id;
    const report = share.resource_type === "guidance_report" && fields.guidance_content !== false && fields.include_stress_level === true
      ? reports.find(item => matchesStudent(item) && item.id === share.resource_id &&
          (item.status === "published" || item.status === "updated") && item.share_stress_level === true)
      : undefined;
    const assessmentId = share.resource_type === "stress_assessment" ? share.resource_id : report?.stress_assessment_id;
    const assessment = assessments.find(item => matchesStudent(item) && item.id === assessmentId);
    const level = report ? report.shared_stress_level : assessment?.stress_level;
    if (level == null) continue;

    const date = String(report?.report_date ?? assessment?.assessment_date);
    const cutoffDate = String(assessment?.assessment_date ?? date);
    const cutoffTime = String(assessment?.created_at ?? share.shared_at);
    const content = report?.approved_report_content as Record<string, unknown> | undefined;
    shared.set(studentId, {
      id: studentId,
      student_id: studentId,
      has_shared_stress: true,
      stress_level: level,
      assessment_date: date,
      updated_at: report?.updated_at ?? share.shared_at,
      guidance_summary: fields.include_guidance_summary !== false ? content?.guidance_summary : undefined,
      trend: fields.include_stress_trend === true && (!report || report.share_stress_trend === true)
        ? assessments.filter(item => matchesStudent(item) && item.stress_level != null &&
            String(item.assessment_date) <= cutoffDate && String(item.created_at) <= cutoffTime &&
            String(item.created_at) <= String(share.shared_at))
            .sort((a, b) => String(b.assessment_date).localeCompare(String(a.assessment_date)))
            .slice(0, 12).reverse()
            .map(item => ({ assessment_date: item.assessment_date, stress_level: item.stress_level }))
        : undefined,
    });
  }
  return [...shared.values()];
}

export function demoStaffMessageRecipients(data: Data): Item[] {
  const psychologistStaffIds = new Set(list(data, "psychologist_profiles").map(profile => profile.staff_id));
  return list(data, "staff").filter(staff => staff.active === true && !psychologistStaffIds.has(staff.id));
}

export function staffDemo(data: Data): Data {
  const staff = list(data, "staff").slice(0, 1);
  const staff_assignments = list(data, "staff_assignments").filter(r => r.staff_id === staff[0]?.id && r.active);
  const matched = (rows: Item[], key: string, ids: unknown[]) => rows.filter(r => ids.includes(r[key]));
  const assignmentIds = staff_assignments.map(r => r.id);
  const batches = matched(list(data, "batches"), "id", staff_assignments.map(r => r.batch_id));
  const batchIds = batches.map(r => r.id);
  const pick = (key: string) => matched(list(data, key), "staff_assignment_id", assignmentIds);
  const class_sessions = pick("class_sessions"),
    assessments = pick("assessments"),
    assignments = pick("assignments");
  const handledNames = new Set(parseHandledSubjects(staff[0]?.handled_subjects).map(name => name.toLowerCase()));
  const assignedSubIds = new Set(staff_assignments.map(r => r.subject_id));
  const subjects = list(data, "subjects").filter(
    r => assignedSubIds.has(r.id) || handledNames.has(String(r.name ?? "").trim().toLowerCase())
  );
  const syllabi = list(data, "syllabi").filter(
    r =>
      subjects.some(subject => subject.id === r.subject_id) &&
      (batches.length === 0 || batches.some(batch => batch.class_id === r.class_id))
  );
  const chapters = matched(list(data, "chapters"), "syllabus_id", syllabi.map(r => r.id));
  const topics = matched(list(data, "topics"), "chapter_id", chapters.map(r => r.id));
  const sessionRecords = (key: string) => matched(list(data, key), "session_id", class_sessions.map(r => r.id));
  const allowedStudents = matched(list(data, "students"), "batch_id", batchIds);
  const allowedStudentIds = new Set(allowedStudents.map(s => s.id));
  const schoolExams = matched(list(data, "school_exams"), "batch_id", batchIds);
  const teacherTimetable = filterTimetableEntriesForStaff(data, staff[0]?.id ? String(staff[0].id) : null);
  const visibleClassIds = new Set([
    ...batches.map(r => r.class_id),
    ...syllabi.map(r => r.class_id).filter(Boolean),
    ...teacherTimetable.map(t => t.class_id).filter(Boolean),
  ]);
  return {
    institutions: list(data, "institutions"),
    institution_settings: list(data, "institution_settings"),
    academic_years: list(data, "academic_years"),
    staff,
    staff_assignments,
    batches,
    classes: list(data, "classes").filter(c => visibleClassIds.has(c.id)),
    subjects,
    students: allowedStudents,
    school_exam_schedule: demoSchoolExamSchedule(data, batches, allowedStudents),
    school_exams: schoolExams,
    school_marks: matched(list(data, "school_marks"), "exam_id", schoolExams.map(exam => exam.id))
      .filter(mark => allowedStudentIds.has(String(mark.student_id))),
    student_enrollments: matched(list(data, "student_enrollments"), "batch_id", batchIds),
    class_sessions,
    timetable_entries: teacherTimetable,
    assessments,
    assignments,
    syllabi,
    chapters,
    topics,
    subtopics: matched(list(data, "subtopics"), "topic_id", topics.map(r => r.id)),
    topic_progress: pick("topic_progress"),
    syllabus_targets: pick("syllabus_targets"),
    syllabus_tracker_plans: assignedSyllabusPlans(data, staff_assignments),
    attendance_records: sessionRecords("attendance_records"),
    student_observations: list(data, "student_observations").filter(
      r => (r.session_id && class_sessions.some(cs => cs.id === r.session_id)) || allowedStudentIds.has(String(r.student_id))
    ),
    session_topics: sessionRecords("session_topics"),
    session_subtopics: sessionRecords("session_subtopics"),
    assessment_scores: matched(list(data, "assessment_scores"), "assessment_id", assessments.map(r => r.id)),
    assignment_submissions: matched(list(data, "assignment_submissions"), "assignment_id", assignments.map(r => r.id)),
    assessment_questions: matched(list(data, "assessment_questions"), "assessment_id", assessments.map(r => r.id)),
    assessment_question_scores: matched(list(data, "assessment_question_scores"), "score_id", matched(list(data, "assessment_scores"), "assessment_id", assessments.map(r => r.id)).map(r => r.id)),
    assessment_topics: matched(list(data, "assessment_topics"), "assessment_id", assessments.map(r => r.id)),
    assignment_topics: matched(list(data, "assignment_topics"), "assignment_id", assignments.map(r => r.id)),
    calendar_events: list(data, "calendar_events").filter(r => !r.batch_id || batchIds.includes(String(r.batch_id))),
    notifications: list(data, "notifications").flatMap(({ notification_staff_recipients: recipients, ...message }) => {
      const visible = message.staff_message_audience
        ? Array.isArray(recipients) && recipients.some(recipient => recipient.staff_id === staff[0]?.id)
        : !message.staff_id || message.staff_id === staff[0]?.id;
      return visible ? [message] : [];
    }),
    shared_guidance_reports: guidanceDemoReports(data, "staff", staff[0]?.id).filter(
      report => allowedStudentIds.has(String(report.student_id))
    ),
    shared_student_stress: sharedStressDemo(data, "staff", staff[0]?.id).filter(r => allowedStudentIds.has(String(r.student_id))),
    student_approved_guidance: list(data, "student_approved_guidance").filter(r => allowedStudentIds.has(String(r.student_id))),
  };
}

export const demoPerson = (data: Data) => rowName(data, "staff", list(data, "staff")[0]?.id);
