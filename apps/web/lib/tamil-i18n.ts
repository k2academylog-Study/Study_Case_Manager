export type StaffAssignmentRef = {
  staff_id?: unknown;
  subject_id?: unknown;
  active?: unknown;
  [key: string]: unknown;
};

export type StaffMemberRef = {
  id?: unknown;
  name?: unknown;
  email?: unknown;
  handled_subjects?: unknown;
  [key: string]: unknown;
};

export type SubjectRef = {
  id?: unknown;
  name?: unknown;
  code?: unknown;
  [key: string]: unknown;
};

function isTamilLabel(value: unknown): boolean {
  const text = String(value ?? "").trim().toLowerCase();
  return text.includes("tamil") || text.includes("தமிழ்");
}

function isTamilSubject(subject: SubjectRef | undefined): boolean {
  if (!subject) return false;
  if (isTamilLabel(subject.name)) return true;
  const code = String(subject.code ?? "").trim().toLowerCase();
  return code === "tam" || code.startsWith("tam");
}

/**
 * Returns true when a teaching staff member has access to a Tamil subject
 * via their staff profile (`handled_subjects`) or active `staff_assignments`.
 */
export function hasTamilSubjectAccess({
  role,
  staffId,
  userName,
  staffList = [],
  assignments,
  subjects,
}: {
  role: string;
  staffId?: string | null;
  userName?: string | null;
  staffList?: StaffMemberRef[];
  assignments: StaffAssignmentRef[];
  subjects: SubjectRef[];
}): boolean {
  if (role !== "staff") return false;

  const matchedStaff =
    (staffId ? staffList.find(s => String(s.id ?? "") === String(staffId)) : undefined) ??
    (!staffId && userName ? staffList.find(s => s.name === userName || s.email === userName) : undefined);

  if (matchedStaff && typeof matchedStaff.handled_subjects === "string") {
    const handled = matchedStaff.handled_subjects.split(",").map(part => part.trim()).filter(Boolean);
    if (handled.some(isTamilLabel)) return true;
  }

  const effectiveStaffId = matchedStaff?.id != null ? String(matchedStaff.id) : staffId ? String(staffId) : null;
  const subjectsById = new Map<string, SubjectRef>();
  for (const subject of subjects) {
    if (subject?.id != null) {
      subjectsById.set(String(subject.id), subject);
    }
  }

  const relevantAssignments = assignments.filter(a => {
    if (a.active === false) return false;
    if (effectiveStaffId) return String(a.staff_id ?? "") === effectiveStaffId;
    return staffList.length === 0;
  });

  return relevantAssignments.some(assignment => isTamilSubject(subjectsById.get(String(assignment.subject_id ?? ""))));
}

// Comprehensive English -> Tamil UI & academic dictionary for the Staff Portal.
const EXACT_PHRASES: Record<string, string> = {
  // Shell, navigation, topbar & account
  "Workspace": "பணியிடம்",
  "Management": "மேலாண்மை",
  "Student Guidance": "மாணவர் வழிகாட்டல்",
  "Staff portal": "ஆசிரியர் தளம்",
  "Administrator portal": "நிர்வாகத் தளம்",
  "Psychologist portal": "உளவியலாளர் தளம்",
  "Teaching staff": "கற்பிக்கும் ஆசிரியர்",
  "Sign out": "வெளியேறு",
  "Logout": "வெளியேறு",
  "Exit demo": "மாதிரியை விட்டு வெளியேறு",
  "Collapse sidebar": "பக்கப்பட்டியைச் சுருக்கு",
  "Expand sidebar": "பக்கப்பட்டியை விரிவாக்கு",
  "Open navigation": "வழிசெலுத்தலைத் திற",
  "Close navigation": "வழிசெலுத்தலை மூடு",
  "Close dialog": "உரையாடலை மூடு",
  "Dismiss message": "செய்தியை மூடு",
  "Workspace navigation": "பணியிட வழிசெலுத்தல்",
  "Workspace navigation drawer": "பணியிட வழிசெலுத்தல் பெட்டி",
  "Demo workspace": "மாதிரி பணியிடம்",
  "Switch to psychologist": "உளவியலாளருக்கு மாறு",
  "Switch to admin": "நிர்வாகிக்கு மாறு",
  "Switch to staff": "ஆசிரியருக்கு மாறு",

  // Notifications popover & inbox
  "Notifications": "அறிவிப்புகள்",
  "Review published institutional updates.": "வெளியிடப்பட்ட நிறுவன அறிவிப்புகளைப் பார்வையிடவும்.",
  "Messages & Updates": "செய்திகள் & புதுப்பிப்புகள்",
  "All caught up": "அனைத்தும் படிக்கப்பட்டது",
  "No messages or updates right now.": "தற்போது புதிய செய்திகள் அல்லது புதுப்பிப்புகள் இல்லை.",
  "No notifications yet": "இதுவரை அறிவிப்புகள் இல்லை",
  "No staff messages sent yet": "இதுவரை ஆசிரியர் செய்திகள் எதுவும் அனுப்பப்படவில்லை",
  "Recent in-app messages": "சமீபத்திய செயலி செய்திகள்",
  "Send a staff message": "ஆசிரியர் செய்தி அனுப்பு",
  "Mark as read": "படித்ததாகக் குறி",
  "Up to date": "புதுப்பிக்கப்பட்டது",
  "Open inbox": "அஞ்சல் பெட்டியைத் திற",
  "Institutional update": "நிறுவன அறிவிப்பு",
  "Inbox": "அஞ்சல் பெட்டி",
  "Communication & notifications": "தொடர்பு & அறிவிப்புகள்",
  "Search staff recipients": "ஆசிரியர்களைத் தேடு",

  // Staff Sidebar Routes & Page Titles / Details
  "Dashboard": "முகப்பு",
  "My classes": "என் வகுப்புகள்",
  "My Classes": "என் வகுப்புகள்",
  "See the classes, batches, and subjects assigned to you.": "உங்களுக்கு ஒதுக்கப்பட்ட வகுப்புகள், பிரிவுகள் மற்றும் பாடங்களைப் பார்க்கவும்.",
  "Assigned subjects": "ஒதுக்கப்பட்ட பாடங்கள்",
  "Subjects assigned to your staff profile and active batch allocations": "உங்கள் ஆசிரியர் சுயவிவரம் மற்றும் பிரிவுகளில் ஒதுக்கப்பட்ட பாடங்கள்",
  "No subjects have been assigned to your profile yet.": "உங்கள் சுயவிவரத்திற்கு இதுவரை பாடங்கள் ஒதுக்கப்படவில்லை.",
  "View syllabus": "பாடத்திட்டத்தைப் பார்",
  "Record session": "வகுப்பைப் பதிவு செய்",
  "Class sessions": "வகுப்பு அமர்வுகள்",
  "Class Sessions": "வகுப்பு அமர்வுகள்",
  "Class session": "வகுப்பு அமர்வு",
  "Record teaching activity, covered topics, and attendance in a single submission.": "கற்பித்தல் செயல்பாடு, நடத்தப்பட்ட தலைப்புகள் மற்றும் வருகையை ஒரே சமர்ப்பிப்பில் பதிவு செய்யவும்.",
  "Assign classwork, quizzes, seminars, and written assignments with syllabus topic coverage and submission deadlines.": "வகுப்புப் பணி, வினாடி-வினா, கருத்தரங்கு மற்றும் எழுத்துப் பணிகளைப் பாடத்திட்டத் தலைப்புகள் மற்றும் கடைசித் தேதியுடன் வழங்கவும்.",
  "View assignments, quizzes, seminars, and deadlines given by teaching staff.": "ஆசிரியர்கள் வழங்கிய பணிகள், வினாடி-வினாக்கள், கருத்தரங்குகள் மற்றும் கடைசித் தேதிகளைப் பார்வையிடவும்.",
  "Attendance": "வருகைப் பதிவு",
  "Review attendance by teaching session and student.": "கற்பித்தல் அமர்வு மற்றும் மாணவர் வாரியாக வருகையைப் பார்வையிடவும்.",
  "View and manage attendance by Class and Batch with real-time present, absent, attentiveness, and submission metrics.": "வகுப்பு மற்றும் பிரிவு வாரியாக வருகை, கவனிப்பு மற்றும் பணி சமர்ப்பிப்பு விவரங்களை உடனுக்குடன் பார்வையிட்டு நிர்வகிக்கவும்.",
  "Mark attendance": "வருகையைப் பதிவு செய்",
  "New Class Assignment": "புதிய வகுப்புப் பணி",
  "Subjects & syllabus": "பாடங்கள் & பாடத்திட்டம்",
  "Subjects & Syllabus": "பாடங்கள் & பாடத்திட்டம்",
  "Syllabus": "பாடத்திட்டம்",
  "Review the curriculum by chapter, topic, and subtopic and track teaching progress.": "அத்தியாயம், தலைப்பு மற்றும் துணைத் தலைப்பு வாரியாகப் பாடத்திட்டத்தை மதிப்பாய்வு செய்து முன்னேற்றத்தைக் கண்காணிக்கவும்.",
  "Select a class and batch to view subjects, manage chapters, and structure curriculum topics and subtopics.": "பாடங்களைக் காணவும், அத்தியாயங்கள், தலைப்புகள் மற்றும் துணைத் தலைப்புகளை நிர்வகிக்கவும் ஒரு வகுப்பையும் பிரிவையும் தேர்ந்தெடுக்கவும்.",
  "Upload marks": "மதிப்பெண்கள் பதிவேற்று",
  "Upload Marks": "மதிப்பெண்கள் பதிவேற்று",
  "Upload test marks and class session assignment marks for your assigned subjects. All uploaded scores reflect directly in student performance and admin reports.": "உங்களுக்கு ஒதுக்கப்பட்ட பாடங்களுக்கான தேர்வு மற்றும் வகுப்புப் பணி மதிப்பெண்களைப் பதிவேற்றவும். பதிவேற்றப்படும் மதிப்பெண்கள் மாணவர் செயல்திறன் மற்றும் நிர்வாக அறிக்கைகளில் உடனடியாகப் பிரதிபலிக்கும்.",
  "Select an assessment to enter or import scores for eligible students.": "தகுதியான மாணவர்களின் மதிப்பெண்களை உள்ளிட அல்லது இறக்குமதி செய்ய ஒரு மதிப்பீட்டைத் தேர்ந்தெடுக்கவும்.",
  "Create Test & Upload Marks": "தேர்வு உருவாக்கி மதிப்பெண்கள் பதிவேற்று",
  "School marks": "பள்ளி மதிப்பெண்கள்",
  "School Marks": "பள்ளி மதிப்பெண்கள்",
  "School": "பள்ளி",
  "All schools": "அனைத்து பள்ளிகள்",
  "School not recorded": "பள்ளி பதிவு செய்யப்படவில்லை",
  "Edit Marks": "மதிப்பெண்களைத் திருத்து",
  "Filter by school": "பள்ளி வாரியாக வடிகட்டு",
  "School marks entry": "பள்ளி மதிப்பெண் பதிவு",
  "Import school marks": "பள்ளி மதிப்பெண்களை இறக்குமதி செய்",
  "Import scores": "மதிப்பெண்களை இறக்குமதி செய்",
  "Student observations": "மாணவர் கண்காணிப்பு",
  "Student Observations": "மாணவர் கண்காணிப்பு",
  "Record and review student notes and behavioral observations that reflect in Student Performance.": "மாணவர் செயல்திறனில் பிரதிபலிக்கும் வகுப்பறைக் குறிப்புகள் மற்றும் நடத்தை கண்காணிப்புகளைப் பதிவு செய்து பார்வையிடவும்.",
  "Select students from your classes to record classroom notes and observations that reflect in Student Performance.": "வகுப்பறைக் குறிப்புகள் மற்றும் கண்காணிப்புகளைப் பதிவு செய்ய உங்கள் வகுப்புகளிலிருந்து மாணவர்களைத் தேர்ந்தெடுக்கவும்.",
  "Student performance": "மாணவர் செயல்திறன்",
  "Student Performance": "மாணவர் செயல்திறன்",
  "Review attendance and results for your authorized students.": "உங்கள் மாணவர்களின் வருகை மற்றும் மதிப்பெண் முடிவுகளைப் பார்வையிடவும்.",
  "Shared guidance": "பகிரப்பட்ட வழிகாட்டல்",
  "Shared Guidance": "பகிரப்பட்ட வழிகாட்டல்",
  "Guidance Reports": "வழிகாட்டல் அறிக்கைகள்",
  "No guidance reports shared": "பகிரப்பட்ட வழிகாட்டல் அறிக்கைகள் இல்லை",
  "No guidance reports yet": "இதுவரை வழிகாட்டல் அறிக்கைகள் இல்லை",
  "No shared guidance reports": "பகிரப்பட்ட வழிகாட்டல் அறிக்கைகள் எதுவும் இல்லை",
  "Calendar & timetable": "நாட்காட்டி & கால அட்டவணை",
  "Calendar & Timetable": "நாட்காட்டி & கால அட்டவணை",
  "Academic calendar": "கல்வி நாட்காட்டி",
  "Academic Calendar": "கல்வி நாட்காட்டி",
  "Timetable": "கால அட்டவணை",
  "Calendar": "நாட்காட்டி",
  "Schedule agenda": "நிகழ்ச்சி நிரல்",
  "Tap any event to inspect or edit full details.": "முழு விவரங்களைப் பார்க்க அல்லது திருத்த எந்த நிகழ்வையும் தட்டவும்.",
  "Timetable recommendations": "கால அட்டவணைப் பரிந்துரைகள்",
  "Review additional eligible teaching time for overdue syllabus topics.": "காலதாமதமான பாடத்திட்டத் தலைப்புகளுக்கான கூடுதல் கற்பித்தல் நேரத்தை மதிப்பாய்வு செய்யவும்.",
  "AI assistant": "AI உதவியாளர்",
  "AI Assistant": "AI உதவியாளர்",
  "Academic assistant": "கல்வி உதவியாளர்",
  "Ask about your academic workspace…": "உங்கள் கல்விப் பணியிடத்தைப் பற்றிக் கேளுங்கள்…",
  "What would you like to know?": "நீங்கள் என்ன அறிய விரும்புகிறீர்கள்?",
  "Your question": "உங்கள் கேள்வி",
  "Supporting academic records": "ஆதரவு கல்விப் பதிவுகள்",
  "Conversations": "உரையாடல்கள்",
  "Search conversations": "உரையாடல்களைத் தேடு",
  "Profile": "சுயவிவரம்",
  "My Profile": "என் சுயவிவரம்",
  "Review your staff and contact information.": "உங்கள் ஆசிரியர் மற்றும் தொடர்பு விவரங்களைப் பார்வையிடவும்.",

  // Staff Dashboard (all headings, descriptions, cards)
  "YOUR TEACHING WORKSPACE": "உங்கள் கற்பித்தல் பணியிடம்",
  "Your teaching workspace": "உங்கள் கற்பித்தல் பணியிடம்",
  "Teaching quick actions": "விரைவுக் கற்பித்தல் செயல்கள்",
  "Mark your class": "வகுப்பு வருகையைப் பதிவு செய்",
  "Record the lesson": "நடத்திய பாடத்தைப் பதிவு செய்",
  "Track your coverage": "பாடத்திட்ட முன்னேற்றத்தைக் கண்காணி",
  "Plan your teaching": "உங்கள் கற்பித்தலைத் திட்டமிடுங்கள்",
  "Explore academic insights": "கல்வி விவரங்களைப் பார்வையிடவும்",
  "Ask AI assistant": "AI உதவியாளரிடம் கேள்",
  "Your teaching overview": "உங்கள் கற்பித்தல் சுருக்கம்",
  "A clear picture of your classes and students": "உங்கள் வகுப்புகள் மற்றும் மாணவர்களின் தெளிவான நிலை",
  "Across your teaching allocation": "உங்களுக்கு ஒதுக்கப்பட்ட வகுப்புகளில்",
  "In the selected academic scope": "தேர்ந்தெடுக்கப்பட்ட கல்விப் பிரிவில்",
  "Recorded attendance rate": "பதிவு செய்யப்பட்ட வருகை விகிதம்",
  "Completed today": "இன்று முடிந்தவை",
  "Sessions recorded for today": "இன்று பதிவு செய்யப்பட்ட வகுப்புகள்",
  "Here's what's happening across your academic workspace today.": "இன்று உங்கள் கல்விப் பணியிடத்தில் நடப்பவை இங்கே.",
  "Today at a glance": "இன்றைய சுருக்கம்",
  "Classes and work that need your attention": "உங்கள் கவனம் தேவைப்படும் வகுப்புகள் மற்றும் பணிகள்",
  "Scheduled classes": "திட்டமிடப்பட்ட வகுப்புகள்",
  "Completed sessions": "நிறைவடைந்த அமர்வுகள்",
  "Pending session records": "நிலுவையிலுள்ள அமர்வுப் பதிவுகள்",
  "Overdue assignments": "தாமதமான பணிகள்",
  "Assessment average": "மதிப்பீட்டுச் சராசரி",
  "Subject performance": "பாடச் செயல்திறன்",
  "Average finalized score and weighted syllabus progress": "சராசரி இறுதி மதிப்பெண் மற்றும் பாடத்திட்ட முன்னேற்றம்",
  "Your subject insights will appear here": "உங்கள் பாட விவரங்கள் இங்கே தோன்றும்",
  "Record sessions or assessments to see progress.": "முன்னேற்றத்தைக் காண வகுப்பு அமர்வுகள் அல்லது மதிப்பீடுகளைப் பதிவு செய்யவும்.",
  "Attendance & daily activity": "வருகைப் பதிவு & தினசரி செயல்பாடு",
  "Follow participation and keep session records up to date": "மாணவர் பங்கேற்பைப் பின்தொடர்ந்து அமர்வுப் பதிவுகளைப் புதுப்பித்து வைத்திருங்கள்",
  "Academic trends": "கல்விப் போக்குகள்",
  "Attendance overview": "வருகைப் பதிவு கண்ணோட்டம்",
  "Weekly trends for the selected academic scope": "தேர்ந்தெடுக்கப்பட்ட பிரிவின் வாராந்திர போக்குகள்",
  "Upcoming events": "வரவிருக்கும் நிகழ்வுகள்",
  "School exams, classes, and deadlines": "பள்ளித் தேர்வுகள், வகுப்புகள் மற்றும் கடைசித் தேதிகள்",
  "Classes, deadlines, and institutional dates": "வகுப்புகள், கடைசித் தேதிகள் மற்றும் நிறுவன தேதிகள்",
  "No upcoming events": "வரவிருக்கும் நிகழ்வுகள் இல்லை",
  "New classes and academy dates will appear here.": "புதிய வகுப்புகள் மற்றும் நிறுவனத் தேதிகள் இங்கே தோன்றும்.",
  "Records will appear here when they're available.": "பதிவுகள் கிடைக்கும்போது இங்கே தோன்றும்.",
  "Records will appear here when they’re available.": "பதிவுகள் கிடைக்கும்போது இங்கே தோன்றும்.",
  "Syllabus & next steps": "பாடத்திட்டம் & அடுத்த படிகள்",
  "Keep your coverage and upcoming targets in focus": "உங்கள் பாடத்திட்ட நிறைவையும் இலக்குகளையும் கவனத்தில் கொள்ளுங்கள்",
  "Teaching progress against target": "இலக்குக்கு எதிரான கற்பித்தல் முன்னேற்றம்",
  "Weighted topic completion across assigned classes": "ஒதுக்கப்பட்ட வகுப்புகளில் தலைப்புகளின் நிறைவு விகிதம்",
  "Actual completion": "நிறைவடைந்த அளவு",
  "Planned completion": "திட்டமிட்ட அளவு",
  "Actual syllabus completion": "உண்மையான பாடத்திட்ட நிறைவு",
  "Planned syllabus completion": "திட்டமிட்ட பாடத்திட்ட நிறைவு",
  "Review syllabus": "பாடத்திட்டத்தை மதிப்பாய்வு செய்",
  "Syllabus deadlines": "பாடத்திட்டக் கடைசித் தேதிகள்",
  "Upcoming targets in your syllabus": "உங்கள் பாடத்திட்டத்தின் வரவிருக்கும் இலக்குகள்",
  "No upcoming syllabus deadlines": "வரவிருக்கும் பாடத்திட்ட இலக்குகள் இல்லை",
  "Your next scheduled topic targets will appear here.": "உங்கள் அடுத்த தலைப்பு இலக்குகள் இங்கே தோன்றும்.",
  "Target Syllabus": "இலக்குப் பாடத்திட்டம்",
  "Filters": "வடிகட்டிகள்",
  "View reports": "அறிக்கைகளைப் பார்",
  "Today's classes": "இன்றைய வகுப்புகள்",
  "Take attendance": "வருகை எடு",
  "Resume": "தொடர்",
  "Start class": "வகுப்பைத் தொடங்கு",
  "Open class": "வகுப்பைத் திற",
  "Quick actions": "விரைவுச் செயல்கள்",
  "Recent activity": "சமீபத்திய செயல்பாடு",
  "No classes scheduled today": "இன்று வகுப்புகள் எதுவும் திட்டமிடப்படவில்லை",
  "Assigned batches": "ஒதுக்கப்பட்ட பிரிவுகள்",
  "Syllabus progress": "பாடத்திட்ட முன்னேற்றம்",
  "Chapter practice": "அத்தியாயப் பயிற்சி",
  "Exam schedule": "தேர்வு அட்டவணை",
  "Upcoming exams": "வரவிருக்கும் தேர்வுகள்",

  // Common Buttons & Controls
  "Save": "சேமி",
  "Saving…": "சேமிக்கிறது…",
  "Saving...": "சேமிக்கிறது…",
  "Saved": "சேமிக்கப்பட்டது",
  "Submit": "சமர்ப்பி",
  "Submitting…": "சமர்ப்பிக்கிறது…",
  "Cancel": "ரத்து செய்",
  "Close": "மூடு",
  "Edit": "திருத்து",
  "Delete": "நீக்கு",
  "Remove": "அகற்று",
  "Add": "சேர்",
  "Create": "உருவாக்கு",
  "Update": "புதுப்பி",
  "Reset": "மீட்டமை",
  "Clear": "அழி",
  "Clear date": "தேதியை அழி",
  "Search": "தேடு",
  "Filter": "வடிகட்டு",
  "Apply": "பயன்படுத்து",
  "Export": "ஏற்றுமதி செய்",
  "Export CSV": "CSV ஏற்றுமதி",
  "Print": "அச்சிடு",
  "Download": "பதிவிறக்கு",
  "Upload": "பதிவேற்று",
  "Back": "பின்செல்",
  "Next": "அடுத்து",
  "Previous": "முந்தைய",
  "Previous day": "முந்தைய நாள்",
  "Next day": "அடுத்த நாள்",
  "Previous week": "முந்தைய வாரம்",
  "Next week": "அடுத்த வாரம்",
  "Previous month": "முந்தைய மாதம்",
  "Next month": "அடுத்த மாதம்",
  "Refresh": "புதுப்பி",
  "Retry": "மீண்டும் முயற்சி செய்",
  "View": "பார்",
  "View details": "விவரங்களைப் பார்",
  "Open": "திற",
  "Select": "தேர்ந்தெடு",
  "Select all": "அனைத்தையும் தேர்ந்தெடு",
  "Clear all": "அனைத்தையும் அழி",
  "Confirm": "உறுதி செய்",
  "Confirm Deletion": "நீக்கத்தை உறுதி செய்",
  "Delete Record": "பதிவை நீக்கு",
  "Done": "முடிந்தது",
  "Send": "அனுப்பு",
  "Sending…": "அனுப்புகிறது…",
  "Reply": "பதிலளி",
  "Yes": "ஆம்",
  "No": "இல்லை",

  // Attendance, Sessions, Practice Mode & Roster
  "Chapters & Topics Taught": "நடத்தப்பட்ட அத்தியாயங்கள் & தலைப்புகள்",
  "Tick the chapter, topic, and subtopics covered in this session": "இந்த அமர்வில் நடத்தப்பட்ட அத்தியாயம், தலைப்பு மற்றும் துணைத் தலைப்புகளைத் தேர்ந்தெடுக்கவும்",
  "Class Type": "வகுப்பு வகை",
  "Class Type:": "வகுப்பு வகை:",
  "Practice Mode:": "பயிற்சி முறை:",
  "Select class type…": "வகுப்பு வகையைத் தேர்ந்தெடுக்கவும்…",
  "Select the teaching mode conducted in this session": "இந்த அமர்வில் நடைபெற்ற கற்பித்தல் வகையைத் தேர்ந்தெடுக்கவும்",
  "Lecture": "விரிவுரை",
  "Numerical Problem": "எண்ணியல் கணக்கு",
  "* Required": "* கட்டாயம்",
  "Practice Mode": "பயிற்சி முறை",
  "Practice mode": "பயிற்சி முறை",
  "Practice mode activities": "பயிற்சி முறை செயல்பாடுகள்",
  "Practice Mode to record:": "பதிவு செய்ய வேண்டிய பயிற்சி முறை:",
  "Problem Solving": "கணக்குத் தீர்வு",
  "Problem solving": "கணக்குத் தீர்வு",
  "Activity": "செயல்பாடு",
  "Self Study": "சுய படிப்பு",
  "Self study": "சுய படிப்பு",
  "Revision": "திருப்புதல்",
  "Library": "நூலகம்",
  "Handwriting": "கையெழுத்துப் பயிற்சி",
  "Hand writing": "கையெழுத்துப் பயிற்சி",
  "Present": "வந்தவர்",
  "Absent": "வராதவர்",
  "Late": "தாமதம்",
  "Excused": "அனுமதி",
  "present": "வந்தவர்",
  "absent": "வராதவர்",
  "late": "தாமதம்",
  "excused": "அனுமதி",
  "Mark all present": "அனைவரையும் வந்ததாகக் குறி",
  "Mark all absent": "அனைவரையும் வராததாகக் குறி",
  "Mark All Submitted": "அனைத்தும் சமர்ப்பிக்கப்பட்டதாகக் குறி",
  "Mark All Late": "அனைத்தும் தாமதம் எனக் குறி",
  "Undo submission": "சமர்ப்பிப்பைத் திரும்பப் பெறு",
  "Save attendance": "வருகையைச் சேமி",
  "Attendance saved.": "வருகைப் பதிவு சேமிக்கப்பட்டது.",
  "Attendance class": "வருகை வகுப்பு",
  "Attendance batch": "வருகைப் பிரிவு",
  "Attendance Breakdown": "வருகைப் பகுப்பாய்வு",
  "Attendance Rate": "வருகை விகிதம்",
  "Attentive": "கவனிப்பு",
  "Attentiveness & Work": "கவனிப்பு & வகுப்புப் பணி",
  "Assignment Submitted": "பணி சமர்ப்பிக்கப்பட்டது",
  "Assignment Submissions": "பணி சமர்ப்பிப்புகள்",
  "Assignment Title & Kind": "பணி தலைப்பு & வகை",
  "Assigned On": "வழங்கப்பட்ட தேதி",
  "Assigned / Due": "வழங்கப்பட்டது / கடைசித் தேதி",
  "Submission Date (Due)": "சமர்ப்பிக்க வேண்டிய கடைசித் தேதி",
  "Topics Covered": "நடத்தப்பட்ட தலைப்புகள்",
  "Date & Timing": "தேதி & நேரம்",
  "Class & Batch": "வகுப்பு & பிரிவு",
  "Subject & Staff": "பாடம் & ஆசிரியர்",
  "Student Name": "மாணவர் பெயர்",
  "Student name": "மாணவர் பெயர்",
  "Student roster": "மாணவர் பட்டியல்",
  "Student scope": "மாணவர் தேர்வு",
  "Roll No": "வரிசை எண்",
  "Class start time": "வகுப்புத் தொடக்க நேரம்",
  "Class end time": "வகுப்பு முடிவு நேரம்",
  "Detect and record current real time": "தற்போதைய நேரத்தைத் தானாகப் பதிவு செய்",
  "Student": "மாணவர்",
  "Students": "மாணவர்கள்",
  "Admission no": "சேர்க்கை எண்",
  "Admission number": "சேர்க்கை எண்",
  "Class": "வகுப்பு",
  "Classes": "வகுப்புகள்",
  "Batch": "பிரிவு",
  "Batches": "பிரிவுகள்",
  "Section": "பிரிவு",
  "Sections": "பிரிவுகள்",
  "Subject": "பாடம்",
  "Subjects": "பாடங்கள்",
  "Topic": "தலைப்பு",
  "Topics": "தலைப்புகள்",
  "Chapter": "அத்தியாயம்",
  "Chapters": "அத்தியாயங்கள்",
  "Subtopic": "துணைத் தலைப்பு",
  "Subtopics": "துணைத் தலைப்புகள்",
  "Session": "அமர்வு",
  "Sessions": "அமர்வுகள்",
  "Date": "தேதி",
  "Time": "நேரம்",
  "Start time": "தொடக்க நேரம்",
  "End time": "முடிவு நேரம்",
  "Duration": "கால அளவு",
  "Minutes": "நிமிடங்கள்",
  "Status": "நிலை",
  "Notes": "குறிப்புகள்",
  "Remarks": "கருத்துகள்",
  "Action": "செயல்",
  "Actions": "செயல்கள்",
  "All classes": "அனைத்து வகுப்புகள்",
  "All batches": "அனைத்து பிரிவுகள்",
  "All subjects": "அனைத்து பாடங்கள்",
  "All students": "அனைத்து மாணவர்கள்",
  "All statuses": "அனைத்து நிலைகள்",
  "Filter by class": "வகுப்பு வாரியாக வடிகட்டு",
  "Filter by batch": "பிரிவு வாரியாக வடிகட்டு",
  "Filter by subject": "பாடம் வாரியாக வடிகட்டு",
  "Filter chapters or topics": "அத்தியாயங்கள் அல்லது தலைப்புகளை வடிகட்டு",
  "Filter chapters or topics...": "அத்தியாயங்கள் அல்லது தலைப்புகளை வடிகட்டு…",
  "Search topics or subtopics...": "தலைப்புகள் அல்லது துணைத் தலைப்புகளைத் தேடு…",
  "Search student or roll…": "மாணவர் அல்லது சேர்க்கை எண்ணைத் தேடு…",
  "Filter student by name or admission number…": "பெயர் அல்லது சேர்க்கை எண் மூலம் மாணவரைத் தேடு…",
  "Search session, teacher…": "அமர்வு, ஆசிரியரைத் தேடு…",
  "Search assignment title…": "பணித் தலைப்பைத் தேடு…",
  "Search student, subject, or note…": "மாணவர், பாடம் அல்லது குறிப்பைத் தேடு…",
  "Search student observations": "மாணவர் கண்காணிப்புகளைத் தேடு",
  "Search test or assignment...": "தேர்வு அல்லது பணியைத் தேடு…",
  "Completed": "நிறைவடைந்தது",
  "completed": "நிறைவடைந்தது",
  "Pending": "நிலுவையில்",
  "pending": "நிலுவையில்",
  "In progress": "நடைபெறுகிறது",
  "in progress": "நடைபெறுகிறது",
  "Not started": "தொடங்கவில்லை",
  "not started": "தொடங்கவில்லை",
  "Delayed": "தாமதம்",
  "delayed": "தாமதம்",
  "Revision required": "திருப்புதல் தேவை",
  "revision required": "திருப்புதல் தேவை",
  "Scheduled": "திட்டமிடப்பட்டது",
  "scheduled": "திட்டமிடப்பட்டது",
  "Rescheduled": "மறுஅட்டவணை",
  "rescheduled": "மறுஅட்டவணை",
  "Cancelled": "ரத்து செய்யப்பட்டது",
  "cancelled": "ரத்து செய்யப்பட்டது",
  "Active": "செயலில்",
  "active": "செயலில்",
  "Inactive": "செயலற்றது",
  "Employed": "பணியில்",
  "employed": "பணியில்",
  "Enrolled": "சேர்க்கப்பட்டவர்",
  "enrolled": "சேர்க்கப்பட்டவர்",
  "School exam": "பள்ளித் தேர்வு",
  "school exam": "பள்ளித் தேர்வு",
  "Class schedule": "வகுப்பு அட்டவணை",
  "Holiday": "விடுமுறை",
  "Assignment due": "பணி கடைசித் தேதி",
  "Day after tomorrow": "நாளை மறுநாள்",
  "In 3 days": "இன்னும் 3 நாட்களில்",
  "In 4 days": "இன்னும் 4 நாட்களில்",
  "In 5 days": "இன்னும் 5 நாட்களில்",
  "In 6 days": "இன்னும் 6 நாட்களில்",
  "In 7 days": "இன்னும் 7 நாட்களில்",
  "Upcoming": "வரவிருக்கும்",
  "Assignment submissions": "பணி சமர்ப்பிப்புகள்",
  "Submissions": "சமர்ப்பிப்புகள்",
  "Submitted": "சமர்ப்பிக்கப்பட்டது",
  "submitted": "சமர்ப்பிக்கப்பட்டது",
  "Not submitted": "சமர்ப்பிக்கப்படவில்லை",
  "Verified": "சரிபார்க்கப்பட்டது",
  "Evaluated": "மதிப்பிடப்பட்டது",
  "evaluated": "மதிப்பிடப்பட்டது",
  "Delivered": "அனுப்பப்பட்டது",
  "delivered": "அனுப்பப்பட்டது",
  "Approved": "அங்கீகரிக்கப்பட்டது",
  "approved": "அங்கீகரிக்கப்பட்டது",

  // Marks, Assessments, Observations, Reports & Profile
  "Assessment": "மதிப்பீடு",
  "Assessments": "மதிப்பீடுகள்",
  "Assignment": "பணி",
  "Assignments": "பணிகள்",
  "Test / Exam": "தேர்வு / பரீட்சை",
  "Marks": "மதிப்பெண்கள்",
  "Marks Progress": "மதிப்பெண் முன்னேற்றம்",
  "Grading Progress": "மதிப்பீட்டு முன்னேற்றம்",
  "Marks upload category": "மதிப்பெண் பதிவேற்ற வகை",
  "Score": "மதிப்பெண்",
  "Max marks": "அதிகபட்ச மதிப்பெண்",
  "Max Marks": "அதிகபட்ச மதிப்பெண்",
  "Max. marks": "அதிகபட்ச மதிப்பெண்",
  "Max / Pass": "அதிகபட்ச / தேர்ச்சி",
  "Maximum marks": "அதிகபட்ச மதிப்பெண்",
  "Percentage": "சதவீதம்",
  "Average": "சராசரி",
  "Total": "மொத்தம்",
  "Grade": "தரம்",
  "Rank": "தரவரிசை",
  "Pass": "தேர்ச்சி",
  "Fail": "தோல்வி",
  "Finalized": "இறுதி செய்யப்பட்டது",
  "Draft": "வரைவு",
  "draft": "வரைவு",
  "Save marks": "மதிப்பெண்களைச் சேமி",
  "Marks saved.": "மதிப்பெண்கள் சேமிக்கப்பட்டன.",
  "Create assessment": "மதிப்பீட்டை உருவாக்கு",
  "Exam": "தேர்வு",
  "Exams": "தேர்வுகள்",
  "Term": "பருவம்",
  "Observation": "கண்காணிப்பு",
  "Observations": "கண்காணிப்புகள்",
  "Observation date": "கண்காணிப்புத் தேதி",
  "Observation note": "கண்காணிப்புக் குறிப்பு",
  "Observation Note": "கண்காணிப்புக் குறிப்பு",
  "Add observation": "கண்காணிப்பைச் சேர்",
  "Save observation": "கண்காணிப்பைச் சேமி",
  "Delete observation record": "கண்காணிப்புப் பதிவை நீக்கு",
  "Category": "வகை",
  "Severity": "தீவிரம்",
  "Low": "குறைவு",
  "Medium": "நடுத்தரம்",
  "High": "அதிகம்",
  "Critical": "மிக முக்கியம்",
  "Behaviour": "நடத்தை",
  "Behavior": "நடத்தை",
  "Academic": "கல்வி",
  "Health": "உடல்நலம்",
  "Support": "ஆதரவு",
  "Recommendations": "பரிந்துரைகள்",
  "Guidance": "வழிகாட்டல்",
  "Ratings": "மதிப்பீடுகள்",
  "Saved analyses": "சேமிக்கப்பட்ட பகுப்பாய்வுகள்",
  "Saved reports": "சேமிக்கப்பட்ட அறிக்கைகள்",
  "Evidence-based academic review": "ஆதார அடிப்படையிலான கல்வி மதிப்பாய்வு",
  "Subject-wise Attendance %": "பாடம் வாரியான வருகை %",
  "Subject-wise Scores": "பாடம் வாரியான மதிப்பெண்கள்",
  "Attendance & Assessment Trend": "வருகை & மதிப்பீட்டுப் போக்கு",
  "Syllabus Target vs Actual Covered %": "பாடத்திட்ட இலக்கு மற்றும் உண்மை நிறைவு %",
  "Syllabus Topic Status": "பாடத்திட்டத் தலைப்பு நிலை",
  "Session Delivery Breakdown": "அமர்வு கற்பித்தல் பகுப்பாய்வு",
  "Subjects handled": "கற்பிக்கும் பாடங்கள்",
  "Employment status": "பணி நிலை",
  "Staff member": "ஆசிரியர்",
  "Teaching assignment": "கற்பித்தல் ஒதுக்கீடு",
  "Full name": "முழுப் பெயர்",
  "Name": "பெயர்",
  "Email": "மின்னஞ்சல்",
  "Phone": "தொலைபேசி",
  "No records found": "பதிவுகள் எதுவும் இல்லை",
  "No records yet": "இதுவரை பதிவுகள் இல்லை",
  "No matching records": "பொருந்தும் பதிவுகள் இல்லை",
  "Try a different search.": "வேறு தேடலை முயற்சிக்கவும்.",
  "Add records to start tracking this area.": "இந்தப் பிரிவைக் கண்காணிக்கப் பதிவுகளைச் சேர்க்கவும்.",
  "No data available": "தகவல் எதுவும் இல்லை",
  "No chapters defined yet": "இதுவரை அத்தியாயங்கள் உருவாக்கப்படவில்லை",
  "No students in this roster": "இந்தப் பட்டியலில் மாணவர்கள் இல்லை",
  "No eligible students": "தகுதியான மாணவர்கள் இல்லை",
  "No tests found": "தேர்வுகள் எதுவும் இல்லை",
  "No assigned classes": "ஒதுக்கப்பட்ட வகுப்புகள் இல்லை",
  "No class session assignments found": "வகுப்பு அமர்வுப் பணிகள் எதுவும் இல்லை",
  "No student observations recorded yet": "இதுவரை மாணவர் கண்காணிப்புகள் பதிவு செய்யப்படவில்லை",
  "No findings for this scope": "இந்தப் பிரிவுக்கு முடிவுகள் எதுவும் இல்லை",
  "Retrieving academic records": "கல்விப் பதிவுகளைப் பெறுகிறது…",
  "Loading…": "ஏற்றுகிறது…",
  "Loading...": "ஏற்றுகிறது…",

  // Days & Months
  "Monday": "திங்கள்",
  "Tuesday": "செவ்வாய்",
  "Wednesday": "புதன்",
  "Thursday": "வியாழன்",
  "Friday": "வெள்ளி",
  "Saturday": "சனி",
  "Sunday": "ஞாயிறு",
  "Mon": "திங்",
  "Tue": "செவ்",
  "Wed": "புத",
  "Thu": "வியா",
  "Fri": "வெள்",
  "Sat": "சனி",
  "Sun": "ஞாயி",
  "January": "ஜனவரி",
  "February": "பிப்ரவரி",
  "March": "மார்ச்",
  "April": "ஏப்ரல்",
  "May": "மே",
  "June": "ஜூன்",
  "July": "ஜூலை",
  "August": "ஆகஸ்ட்",
  "September": "செப்டம்பர்",
  "October": "அக்டோபர்",
  "November": "நவம்பர்",
  "December": "டிசம்பர்",
  "Jan": "ஜன",
  "Feb": "பிப்",
  "Mar": "மார்",
  "Apr": "ஏப்",
  "Jun": "ஜூன்",
  "Jul": "ஜூலை",
  "Aug": "ஆக",
  "Sep": "செப்",
  "Oct": "அக்",
  "Nov": "நவ",
  "Dec": "டிச",
  "Today": "இன்று",
  "Tomorrow": "நாளை",
  "Yesterday": "நேற்று",
  "Week": "வாரம்",
  "Month": "மாதம்",
  "Day": "நாள்",

  // Subjects
  "Tamil": "தமிழ்",
  "English": "ஆங்கிலம்",
  "Maths": "கணிதம்",
  "Mathematics": "கணிதம்",
  "Science": "அறிவியல்",
  "Physics": "இயற்பியல்",
  "Chemistry": "வேதியியல்",
  "Biology": "உயிரியல்",
  "Social Science": "சமூக அறிவியல்",
  "Social Studies": "சமூக அறிவியல்",
  "History": "வரலாறு",
  "Geography": "புவியியல்",
  "Computer Science": "கணினி அறிவியல்",
  "Hindi": "இந்தி",
  "General": "பொது",
};

const LOWERCASE_PHRASES: Record<string, string> = Object.fromEntries(
  Object.entries(EXACT_PHRASES).map(([k, v]) => [k.toLowerCase(), v])
);

// Common Tamil/Indian student & staff first/last names for natural, accurate Tamil spelling.
const COMMON_NAMES: Record<string, string> = {
  hassan: "ஹசன்",
  hussein: "ஹுசைன்",
  hussain: "ஹுசைன்",
  mohammed: "முகமது",
  muhammad: "முகமது",
  mohammad: "முகமது",
  ahmed: "அகமது",
  ahmad: "அகமது",
  ali: "அலி",
  ibrahim: "இப்ராஹிம்",
  imran: "இம்ரான்",
  yusuf: "யூசுப்",
  salman: "சல்மான்",
  ayesha: "ஆயிஷா",
  aisha: "ஆயிஷா",
  fatima: "பாத்திமா",
  fathima: "பாத்திமா",
  zainab: "ஜைனப்",
  karthik: "கார்த்திக்",
  karthikeyan: "கார்த்திகேயன்",
  suresh: "சுரேஷ்",
  ramesh: "ரமேஷ்",
  mahesh: "மகேஷ்",
  ganesh: "கணேஷ்",
  dinesh: "தினேஷ்",
  rajesh: "ராஜேஷ்",
  vignesh: "விக்னேஷ்",
  yogesh: "யோகேஷ்",
  prakash: "பிரகாஷ்",
  praveen: "பிரவீன்",
  kishore: "கிஷோர்",
  santhosh: "சந்தோஷ்",
  santosh: "சந்தோஷ்",
  harish: "ஹரிஷ்",
  naveen: "நவீன்",
  vinoth: "வினோத்",
  ashok: "அசோக்",
  anand: "ஆனந்த்",
  arjun: "அர்ஜுன்",
  arun: "அருண்",
  kumar: "குமார்",
  kumaran: "குமரன்",
  vijay: "விஜய்",
  ajith: "அஜித்",
  surya: "சூர்யா",
  vikram: "விக்ரம்",
  sanjay: "சஞ்சய்",
  rahul: "ராகுல்",
  rohit: "ரோஹித்",
  deepak: "தீபக்",
  deepa: "தீபா",
  priya: "பிரியா",
  divya: "திவ்யா",
  kavya: "காவ்யா",
  anitha: "அனிதா",
  kavitha: "கவிதா",
  meena: "மீனா",
  revathi: "ரேவதி",
  nandhini: "நந்தினி",
  nandini: "நந்தினி",
  swathi: "ஸ்வாதி",
  sruthi: "ஸ்ருதி",
  shruti: "ஸ்ருதி",
  sneha: "ஸ்நேகா",
  pooja: "பூஜா",
  ramya: "ரம்யா",
  aishwarya: "ஐஸ்வர்யா",
  nithya: "நித்யா",
  pavithra: "பவித்ரா",
  keerthana: "கீர்த்தனா",
  lakshmi: "லட்சுமி",
  krishna: "கிருஷ்ணா",
  manoj: "மநோஜ்",
  murugan: "முருகன்",
  senthil: "செந்தில்",
  saravanan: "சரவணன்",
  sundar: "சுந்தர்",
  subramanian: "சுப்பிரமணியன்",
  venkatesh: "வெங்கடேஷ்",
  natarajan: "நடராஜன்",
  shankar: "சங்கர்",
  siva: "சிவா",
  shiva: "சிவா",
  ravi: "ரவி",
  mohan: "மோகன்",
  madhan: "மதன்",
  hari: "ஹரி",
  gopi: "கோபி",
  gokul: "கோகுல்",
  ashwin: "அஸ்வின்",
  varun: "வருண்",
  tharun: "தருண்",
  tarun: "தருண்",
  vishal: "விஷால்",
  bharath: "பாரத்",
  bala: "பாலா",
  mani: "மணி",
  raja: "ராஜா",
  vel: "வேல்",
  selvam: "செல்வம்",
  selvi: "செல்வி",
  tamilselvi: "தமிழ்ச்செல்வி",
  tamilselvan: "தமிழ்ச்செல்வன்",
  thenmozhi: "தேன்மொழி",
  elango: "இளங்கோ",
  kavin: "கவின்",
  dhanush: "தனுஷ்",
  mithun: "மிதுன்",
  nishanth: "நிஷாந்த்",
  prashanth: "பிரசாந்த்",
  prabhu: "பிரபு",
  prabu: "பிரபு",
  thirumalai: "திருமலை",
  ezhil: "எழில்",
  arul: "அருள்",
  inba: "இன்பா",
  kalai: "கலை",
  malar: "மலர்",
  sharma: "சர்மா",
  iyer: "ஐயர்",
  pillai: "பிள்ளை",
  naidu: "நாயுடு",
  nair: "நாயர்",
  reddy: "ரெட்டி",
  rao: "ராவ்",
  singh: "சிங்",
  khan: "கான்",
  academy: "அகாடமி",
  northview: "நார்த்வியூ",
  school: "பள்ளி",
};

const DATE_TOKEN_MAP: Record<string, string> = {
  monday: "திங்கள்",
  tuesday: "செவ்வாய்",
  wednesday: "புதன்",
  thursday: "வியாழன்",
  friday: "வெள்ளி",
  saturday: "சனி",
  sunday: "ஞாயிறு",
  mon: "திங்",
  tue: "செவ்",
  wed: "புத",
  thu: "வியா",
  fri: "வெள்",
  sat: "சனி",
  sun: "ஞாயி",
  january: "ஜனவரி",
  february: "பிப்ரவரி",
  march: "மார்ச்",
  april: "ஏப்ரல்",
  may: "மே",
  june: "ஜூன்",
  july: "ஜூலை",
  august: "ஆகஸ்ட்",
  september: "செப்டம்பர்",
  october: "அக்டோபர்",
  november: "நவம்பர்",
  december: "டிசம்பர்",
  jan: "ஜன",
  feb: "பிப்",
  mar: "மார்",
  apr: "ஏப்",
  jun: "ஜூன்",
  jul: "ஜூலை",
  aug: "ஆக",
  sep: "செப்",
  oct: "அக்",
  nov: "நவ",
  dec: "டிச",
};

// Stop/UI words that indicate an unmapped English UI sentence rather than a student/proper name.
const ENGLISH_UI_WORDS = new Set([
  "the", "an", "is", "are", "was", "were", "be", "been", "being", "will", "would", "can", "could",
  "should", "may", "might", "must", "have", "has", "had", "do", "does", "did", "this", "that",
  "these", "those", "your", "our", "their", "my", "its", "here", "there", "when", "where", "which",
  "who", "whom", "whose", "what", "how", "why", "with", "without", "from", "into", "onto", "about",
  "above", "below", "between", "across", "through", "during", "before", "after", "until", "while",
  "unless", "if", "not", "only", "any", "each", "every", "some", "more", "most", "other", "another",
  "please", "select", "choose", "click", "tap", "enter", "open", "view", "show", "hide", "unable",
  "available", "unavailable", "found", "required", "optional", "selected", "recorded", "assigned",
  "completed", "pending", "appear", "including", "showing", "remaining", "unmarked", "eligible",
  "outside", "changes", "saved", "failed", "error", "warning", "successfully", "automatically",
]);

const VOWEL_SIGNS: Record<string, string> = {
  a: "",
  aa: "ா",
  i: "ி",
  ee: "ீ",
  ii: "ீ",
  u: "ு",
  oo: "ூ",
  uu: "ூ",
  e: "ெ",
  ee2: "ே",
  ae: "ே",
  ai: "ை",
  o: "ொ",
  oa: "ோ",
  au: "ௌ",
  ou: "ௌ",
};

const INDEPENDENT_VOWELS: Record<string, string> = {
  aa: "ஆ",
  ai: "ஐ",
  au: "ஔ",
  ou: "ஔ",
  ee: "ஈ",
  ii: "ஈ",
  oo: "ஊ",
  uu: "ஊ",
  ae: "ஏ",
  oa: "ஓ",
  a: "அ",
  i: "இ",
  u: "உ",
  e: "எ",
  o: "ஒ",
};

const CONSONANTS: Array<[string, string]> = [
  ["ksh", "க்ஷ"],
  ["sh", "ஷ"],
  ["ch", "ச"],
  ["th", "த"],
  ["dh", "த"],
  ["bh", "ப"],
  ["ph", "ப"],
  ["gh", "க"],
  ["kh", "க"],
  ["ng", "ங"],
  ["nj", "ஞ"],
  ["zh", "ழ"],
  ["k", "க"],
  ["c", "க"],
  ["g", "க"],
  ["j", "ஜ"],
  ["t", "ட"],
  ["d", "ட"],
  ["n", "ந"],
  ["p", "ப"],
  ["b", "ப"],
  ["m", "ம"],
  ["y", "ய"],
  ["r", "ர"],
  ["l", "ல"],
  ["v", "வ"],
  ["w", "வ"],
  ["s", "ச"],
  ["h", "ஹ"],
  ["f", "ப"],
  ["z", "ஜ"],
  ["q", "க"],
  ["x", "க்ஸ்"],
];

function isSkippableToken(token: string): boolean {
  if (!token || !/[a-zA-Z]/.test(token)) return true;
  if (/[\u0B80-\u0BFF]/.test(token)) return true;
  if (/^https?:\/\//i.test(token) || /@/.test(token)) return true;
  if (/\d/.test(token) && /^[A-Za-z0-9_-]+$/.test(token)) return true;
  // Preserve short uppercase abbreviations/codes like ADM, PDF, CSV, AI, API, UTC, AM, PM
  if (/^[A-Z0-9_-]{1,5}$/.test(token) && token === token.toUpperCase()) return true;
  return false;
}

function transliterateWord(word: string): string {
  if (isSkippableToken(word)) return word;
  const lower = word.toLowerCase();
  if (COMMON_NAMES[lower]) return COMMON_NAMES[lower];
  if (DATE_TOKEN_MAP[lower]) return DATE_TOKEN_MAP[lower];
  if (LOWERCASE_PHRASES[lower]) return LOWERCASE_PHRASES[lower];

  const w = lower;
  let i = 0;
  let out = "";

  while (i < w.length) {
    const rest = w.slice(i);

    if (i === 0 || !/[a-z]/.test(w[i - 1] ?? "")) {
      let matchedVowel = "";
      for (const v of Object.keys(INDEPENDENT_VOWELS)) {
        if (rest.startsWith(v)) {
          matchedVowel = v;
          break;
        }
      }
      if (matchedVowel) {
        out += INDEPENDENT_VOWELS[matchedVowel];
        i += matchedVowel.length;
        continue;
      }
    }

    let cons: [string, string] | undefined;
    for (const pair of CONSONANTS) {
      if (rest.startsWith(pair[0])) {
        cons = pair;
        break;
      }
    }

    if (cons) {
      let [enCons, taCons] = cons;
      if (enCons === "n" && i > 0) {
        taCons = "ன";
      }
      if (enCons === "c" && (rest.startsWith("ce") || rest.startsWith("ci") || rest.startsWith("cy"))) {
        taCons = "ச";
      }
      if (enCons === "s" && i > 0 && w[i - 1] === "s") {
        // Already emitted previous s; avoid turning "ss" into doubled "ச்ச"
      }
      i += enCons.length;

      // Collapse double 'ss' cleanly into a single sibilant without forcing a geminate pulli
      const afterCons = w.slice(i);
      if (enCons === "s" && afterCons.startsWith("s")) {
        i += 1;
      } else if (afterCons.startsWith(enCons) && enCons.length === 1 && !"aeiou".includes(enCons)) {
        out += taCons + "்";
        i += 1;
        continue;
      }

      const vowelRest = w.slice(i);
      let vMatch = "";
      for (const v of ["aa", "ee", "ii", "oo", "uu", "ae", "ai", "oa", "au", "ou", "a", "i", "u", "e", "o"]) {
        if (vowelRest.startsWith(v)) {
          vMatch = v;
          break;
        }
      }

      if (vMatch) {
        let sign = VOWEL_SIGNS[vMatch] ?? "";
        // In Indian names (Ramesh, Suresh, Dinesh, Ganesh, Kavin, Mohan), e/o before final consonant(s) is usually long (ே / ோ)
        const afterVowel = vowelRest.slice(vMatch.length);
        if (vMatch === "e" && afterVowel.length >= 1 && afterVowel.length <= 2 && /^[a-z]+$/.test(afterVowel) && !/[aeiou]/.test(afterVowel)) {
          sign = "ே";
        } else if (vMatch === "o" && afterVowel.length >= 1 && afterVowel.length <= 2 && /^[a-z]+$/.test(afterVowel) && !/[aeiou]/.test(afterVowel)) {
          sign = "ோ";
        }
        out += taCons + sign;
        i += vMatch.length;
      } else {
        out += taCons + "்";
      }
      continue;
    }

    let vInner = "";
    for (const v of Object.keys(INDEPENDENT_VOWELS)) {
      if (rest.startsWith(v)) {
        vInner = v;
        break;
      }
    }
    if (vInner) {
      out += INDEPENDENT_VOWELS[vInner];
      i += vInner.length;
      continue;
    }

    out += w[i];
    i += 1;
  }

  return out;
}

/**
 * Phonetic English-to-Tamil transliterator for student names, sections, and custom labels.
 */
export function transliterateEnglishToTamil(text: string): string {
  if (!text || !/[a-zA-Z]/.test(text)) return text;
  if (/[\u0B80-\u0BFF]/.test(text) && !/[a-zA-Z]{2,}/.test(text)) return text;
  return text.replace(/[A-Za-z0-9@._:/-]+/g, token => transliterateWord(token));
}

function translateDateTokens(text: string): string {
  return text.replace(/\b[A-Za-z]{3,9}\b/g, word => DATE_TOKEN_MAP[word.toLowerCase()] ?? word);
}

function looksLikeDateText(text: string): boolean {
  const words = text.toLowerCase().match(/\b[a-z]+\b/g) ?? [];
  return words.length > 0 && words.every(w => Boolean(DATE_TOKEN_MAP[w]) || w === "am" || w === "pm" || w === "utc" || w === "ist");
}

function looksLikeUnmappedSentence(text: string): boolean {
  const words = text.toLowerCase().match(/\b[a-z]+\b/g) ?? [];
  if (words.length >= 4 && words.some(w => ENGLISH_UI_WORDS.has(w))) return true;
  if (words.length >= 2 && words.some(w => ["no", "please", "select", "click", "unable", "could", "the", "your", "when"].includes(w))) {
    return true;
  }
  return false;
}

/**
 * Translates UI strings, academic templates, dates, and student/proper names into Tamil.
 * Avoids phonetically mangling unmapped English UI sentences.
 */
export function translateStaffTextToTamil(raw: string): string {
  if (!raw || !/[a-zA-Z]/.test(raw)) return raw;
  const leading = raw.match(/^\s*/)?.[0] ?? "";
  const trailing = raw.match(/\s*$/)?.[0] ?? "";
  const trimmed = raw.trim();
  if (!trimmed || isSkippableToken(trimmed)) return raw;

  const exact = EXACT_PHRASES[trimmed] ?? LOWERCASE_PHRASES[trimmed.toLowerCase()];
  if (exact) return `${leading}${exact}${trailing}`;

  // Dynamic UI & academic sentence templates
  const welcomeMatch = trimmed.match(/^Welcome back,\s*(.+?)\.\s*Here[’']s your teaching day at a glance\.$/i);
  if (welcomeMatch) {
    return `${leading}நல்வரவு, ${transliterateEnglishToTamil(welcomeMatch[1].trim())}. இன்றைய உங்கள் கற்பித்தல் சுருக்கம் இங்கே.${trailing}`;
  }

  const yourSubjectsMatch = trimmed.match(/^Your subjects\s*·\s*(.+?)\s*\(([^)]+)\)$/i);
  if (yourSubjectsMatch) {
    return `${leading}உங்கள் பாடங்கள் · ${translateStaffTextToTamil(yourSubjectsMatch[1])} (${yourSubjectsMatch[2]})${trailing}`;
  }

  const selectSlotsMatch = trimmed.match(/^Select a class to view its available slots \(([^)]+)\)\.?$/i);
  if (selectSlotsMatch) {
    return `${leading}கிடைக்கும் நேர அட்டவணையைப் பார்க்க ஒரு வகுப்பைத் தேர்ந்தெடுக்கவும் (${selectSlotsMatch[1]}).${trailing}`;
  }

  const scheduleReviewMatch = trimmed.match(/^Schedule and review academic activities in ([^.]+)\.?$/i);
  if (scheduleReviewMatch) {
    return `${leading}${scheduleReviewMatch[1]} நேர வலயத்தில் கல்வி செயல்பாடுகளைத் திட்டமிட்டு மதிப்பாய்வு செய்யவும்.${trailing}`;
  }

  const pastTargetMatch = trimmed.match(/^(\d+)\s+topics?\s+past\s+target$/i);
  if (pastTargetMatch) {
    return `${leading}இலக்கைத் தாண்டிய தலைப்புகள்: ${pastTargetMatch[1]}${trailing}`;
  }

  const selectedTopicsMatch = trimmed.match(/^(\d+)\s+Topics?\s*·\s*(\d+)\s+Subtopics?\s+selected$/i);
  if (selectedTopicsMatch) {
    return `${leading}${selectedTopicsMatch[1]} தலைப்புகள் · ${selectedTopicsMatch[2]} துணைத் தலைப்புகள் தேர்ந்தெடுக்கப்பட்டன${trailing}`;
  }

  const targetDateMatch = trimmed.match(/^Target\s+(.+)$/i);
  if (targetDateMatch) {
    return `${leading}இலக்கு தேதி: ${translateDateTokens(targetDateMatch[1])}${trailing}`;
  }

  const dueDateMatch = trimmed.match(/^Due\s+(.+)$/i);
  if (dueDateMatch) {
    return `${leading}கடைசித் தேதி: ${translateDateTokens(dueDateMatch[1])}${trailing}`;
  }

  const weeklyMatch = trimmed.match(/^(Weekly|Monthly)\s*·\s*(.+)$/i);
  if (weeklyMatch) {
    const prefix = weeklyMatch[1].toLowerCase() === "weekly" ? "வாராந்திர" : "மாதாந்திர";
    return `${leading}${prefix} · ${translateDateTokens(weeklyMatch[2])}${trailing}`;
  }

  const completionPctMatch = trimmed.match(/^([\d.]+%)\s+completion$/i);
  if (completionPctMatch) {
    return `${leading}${completionPctMatch[1]} நிறைவு${trailing}`;
  }

  const previousTargetsMatch = trimmed.match(/^Previous targets\s*\((\d+)\)$/i);
  if (previousTargetsMatch) {
    return `${leading}முந்தைய இலக்குகள் (${previousTargetsMatch[1]})${trailing}`;
  }

  const subjectAvgMatch = trimmed.match(/^(.+?)\s+average score$/i);
  if (subjectAvgMatch) {
    return `${leading}${translateStaffTextToTamil(subjectAvgMatch[1])} சராசரி மதிப்பெண்${trailing}`;
  }

  const subjectExamMatch = trimmed.match(/^(.+?)\s+exam$/i);
  if (subjectExamMatch) {
    return `${leading}${translateStaffTextToTamil(subjectExamMatch[1])} தேர்வு${trailing}`;
  }

  const markAllRemainingMatch = trimmed.match(/^Please mark attendance for all\s+(\d+)\s+students\s*\((\d+)\s+remaining unmarked\)\.?$/i);
  if (markAllRemainingMatch) {
    return `${leading}தயவுசெய்து அனைத்து ${markAllRemainingMatch[1]} மாணவர்களுக்கும் வருகையைப் பதிவு செய்யவும் (${markAllRemainingMatch[2]} மீதமுள்ளன).${trailing}`;
  }

  const classMatch = trimmed.match(/^(?:Class|Grade|Std)\s+([A-Za-z0-9-]+)(.*)$/i);
  if (classMatch) {
    const rest = classMatch[2]?.trim() ? ` ${translateStaffTextToTamil(classMatch[2].trim())}` : "";
    return `${leading}வகுப்பு ${classMatch[1]}${rest}${trailing}`;
  }

  const batchMatch = trimmed.match(/^(?:Section|Batch|Sec)\s+([A-Za-z0-9-]+)(.*)$/i);
  if (batchMatch) {
    const rest = batchMatch[2]?.trim() ? ` ${translateStaffTextToTamil(batchMatch[2].trim())}` : "";
    return `${leading}பிரிவு ${batchMatch[1]}${rest}${trailing}`;
  }

  const rangeRecordsMatch = trimmed.match(/^(\d+[–-]\d+)\s+of\s+(\d+)\s+records$/i);
  if (rangeRecordsMatch) {
    return `${leading}${rangeRecordsMatch[2]} பதிவுகளில் ${rangeRecordsMatch[1]}${trailing}`;
  }

  const syllabusPctMatch = trimmed.match(/^(—|[\d.]+%)\s+syllabus$/i);
  if (syllabusPctMatch) {
    return `${leading}${syllabusPctMatch[1]} பாடத்திட்டம்${trailing}`;
  }

  const fromSenderMatch = trimmed.match(/^From\s+(.+?)(\s*·\s*.*)?$/i);
  if (fromSenderMatch) {
    const sender = translateStaffTextToTamil(fromSenderMatch[1].trim());
    return `${leading}அனுப்புநர்: ${sender}${fromSenderMatch[2] ? translateDateTokens(fromSenderMatch[2]) : ""}${trailing}`;
  }

  // Handle formatted date strings like "Tuesday, 15 December 2026"
  if (looksLikeDateText(trimmed)) {
    return `${leading}${translateDateTokens(trimmed)}${trailing}`;
  }

  // Translate compound middot / comma-separated lists cleanly segment by segment
  if (trimmed.includes(" · ")) {
    const translated = trimmed.split(" · ").map(part => translateStaffTextToTamil(part)).join(" · ");
    return `${leading}${translated}${trailing}`;
  }
  if (trimmed.includes(", ") && !looksLikeUnmappedSentence(trimmed)) {
    const translated = trimmed.split(", ").map(part => translateStaffTextToTamil(part)).join(", ");
    return `${leading}${translated}${trailing}`;
  }

  // Never turn unmapped English UI sentences into phonetic gibberish
  if (looksLikeUnmappedSentence(trimmed)) {
    return raw;
  }

  // Transliterate proper names (students, staff, schools, custom batch/section names) cleanly into Tamil
  return `${leading}${transliterateEnglishToTamil(trimmed)}${trailing}`;
}
