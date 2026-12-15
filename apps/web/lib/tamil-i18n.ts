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
  "Workspace navigation": "பணியிட வழிசெலுத்தல்",
  "Workspace navigation drawer": "பணியிட வழிசெலுத்தல் பெட்டி",
  "Demo workspace": "மாதிரி பணியிடம்",
  "Switch to psychologist": "உளவியலாளருக்கு மாறு",
  "Switch to admin": "நிர்வாகிக்கு மாறு",
  "Switch to staff": "ஆசிரியருக்கு மாறு",

  // Notifications popover & inbox
  "Notifications": "அறிவிப்புகள்",
  "Messages & Updates": "செய்திகள் & புதுப்பிப்புகள்",
  "All caught up": "அனைத்தும் படிக்கப்பட்டது",
  "No messages or updates right now.": "தற்போது புதிய செய்திகள் அல்லது புதுப்பிப்புகள் இல்லை.",
  "Mark as read": "படித்ததாகக் குறி",
  "Up to date": "புதுப்பிக்கப்பட்டது",
  "Open inbox": "இன்பாக்ஸைத் திற",
  "Institutional update": "நிறுவன அறிவிப்பு",
  "Inbox": "அஞ்சல் பெட்டி",

  // Staff Sidebar Routes & Page Titles
  "Dashboard": "முகப்பு",
  "My classes": "என் வகுப்புகள்",
  "My Classes": "என் வகுப்புகள்",
  "Class sessions": "வகுப்பு அமர்வுகள்",
  "Class Sessions": "வகுப்பு அமர்வுகள்",
  "Attendance": "வருகைப் பதிவு",
  "Subjects & syllabus": "பாடங்கள் & பாடத்திட்டம்",
  "Subjects & Syllabus": "பாடங்கள் & பாடத்திட்டம்",
  "Upload marks": "மதிப்பெண்கள் பதிவேற்று",
  "Upload Marks": "மதிப்பெண்கள் பதிவேற்று",
  "School marks": "பள்ளி மதிப்பெண்கள்",
  "School Marks": "பள்ளி மதிப்பெண்கள்",
  "Student observations": "மாணவர் கண்காணிப்பு",
  "Student Observations": "மாணவர் கண்காணிப்பு",
  "Student performance": "மாணவர் செயல்திறன்",
  "Student Performance": "மாணவர் செயல்திறன்",
  "Shared guidance": "பகிரப்பட்ட வழிகாட்டல்",
  "Shared Guidance": "பகிரப்பட்ட வழிகாட்டல்",
  "Calendar & timetable": "நாட்காட்டி & கால அட்டவணை",
  "Calendar & Timetable": "நாட்காட்டி & கால அட்டவணை",
  "Timetable": "கால அட்டவணை",
  "Calendar": "நாட்காட்டி",
  "AI assistant": "AI உதவியாளர்",
  "AI Assistant": "AI உதவியாளர்",
  "Profile": "சுயவிவரம்",

  // Staff Dashboard & KPIs
  "Here's what's happening across your academic workspace today.": "இன்று உங்கள் கல்விப் பணியிடத்தில் நடப்பவை இங்கே.",
  "Today at a glance": "இன்றைய சுருக்கம்",
  "Classes and work that need your attention": "உங்கள் கவனம் தேவைப்படும் வகுப்புகள் மற்றும் பணிகள்",
  "Scheduled classes": "திட்டமிடப்பட்ட வகுப்புகள்",
  "Completed sessions": "நிறைவடைந்த அமர்வுகள்",
  "Pending session records": "நிலுவையிலுள்ள அமர்வு பதிவுகள்",
  "Overdue assignments": "தாமதமான பணிகள்",
  "Assessment average": "மதிப்பீட்டு சராசரி",
  "Subject performance": "பாட செயல்திறன்",
  "Average finalized score and weighted syllabus progress": "சராசரி இறுதி மதிப்பெண் மற்றும் பாடத்திட்ட முன்னேற்றம்",
  "Attendance overview": "வருகைப் பதிவு கண்ணோட்டம்",
  "Weekly trends for the selected academic scope": "தேர்ந்தெடுக்கப்பட்ட கல்விப் பிரிவின் வாராந்திர போக்கு",
  "Upcoming events": "வரவிருக்கும் நிகழ்வுகள்",
  "Classes, deadlines, and institutional dates": "வகுப்புகள், காலக்கெடு மற்றும் நிறுவன தேதிகள்",
  "No upcoming events": "வரவிருக்கும் நிகழ்வுகள் இல்லை",
  "Records will appear here when they're available.": "பதிவுகள் கிடைக்கும்போது இங்கே தோன்றும்.",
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
  "Assigned subjects": "ஒதுக்கப்பட்ட பாடங்கள்",
  "Assigned batches": "ஒதுக்கப்பட்ட பிரிவுகள்",
  "Syllabus progress": "பாடத்திட்ட முன்னேற்றம்",
  "Chapter practice": "அத்தியாய பயிற்சி",
  "Exam schedule": "தேர்வு அட்டவணை",
  "Upcoming exams": "வரவிருக்கும் தேர்வுகள்",

  // Common Buttons & Controls
  "Save": "சேமி",
  "Saving…": "சேமிக்கிறது…",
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
  "Refresh": "புதுப்பி",
  "View": "பார்",
  "View details": "விவரங்களைப் பார்",
  "Open": "திற",
  "Select": "தேர்ந்தெடு",
  "Select all": "அனைத்தையும் தேர்ந்தெடு",
  "Clear all": "அனைத்தையும் அழி",
  "Confirm": "உறுதி செய்",
  "Done": "முடிந்தது",
  "Send": "அனுப்பு",
  "Sending…": "அனுப்புகிறது…",
  "Reply": "பதிலளி",

  // Attendance & Class Sessions
  "Chapters & Topics Taught": "நடத்தப்பட்ட அத்தியாயங்கள் & தலைப்புகள்",
  "Tick the chapter, topic, and subtopics covered in this session": "இந்த அமர்வில் நடத்தப்பட்ட அத்தியாயம், தலைப்பு மற்றும் துணைத் தலைப்புகளைத் தேர்ந்தெடுக்கவும்",
  "Practice Mode": "பயிற்சி முறை",
  "Practice mode": "பயிற்சி முறை",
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
  "Mark all present": "அனைவரையும் வந்ததாகக் குறி",
  "Mark all absent": "அனைவரையும் வராததாகக் குறி",
  "Save attendance": "வருகையைச் சேமி",
  "Attendance saved.": "வருகைப் பதிவு சேமிக்கப்பட்டது.",
  "Student": "மாணவர்",
  "Students": "மாணவர்கள்",
  "Student name": "மாணவர் பெயர்",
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
  "Completed": "நிறைவடைந்தது",
  "Pending": "நிலுவையில்",
  "In progress": "நடைபெறுகிறது",
  "Scheduled": "திட்டமிடப்பட்டது",
  "Active": "செயலில்",
  "Inactive": "செயலற்றது",
  "Assignment submissions": "பணி சமர்ப்பிப்புகள்",
  "Submitted": "சமர்ப்பிக்கப்பட்டது",
  "Not submitted": "சமர்ப்பிக்கப்படவில்லை",
  "Verified": "சரிபார்க்கப்பட்டது",

  // Marks & Assessments
  "Assessment": "மதிப்பீடு",
  "Assessments": "மதிப்பீடுகள்",
  "Assignment": "பணி",
  "Assignments": "பணிகள்",
  "Marks": "மதிப்பெண்கள்",
  "Score": "மதிப்பெண்",
  "Max marks": "அதிகபட்ச மதிப்பெண்",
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
  "Save marks": "மதிப்பெண்களைச் சேமி",
  "Marks saved.": "மதிப்பெண்கள் சேமிக்கப்பட்டன.",
  "Create assessment": "மதிப்பீட்டை உருவாக்கு",
  "Exam": "தேர்வு",
  "Exams": "தேர்வுகள்",
  "Term": "பருவம்",

  // Student Observations & Performance & Guidance
  "Observation": "கண்காணிப்பு",
  "Observations": "கண்காணிப்புகள்",
  "Add observation": "கண்காணிப்பைச் சேர்",
  "Save observation": "கண்காணிப்பைச் சேமி",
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
  "No records found": "பதிவுகள் எதுவும் இல்லை",
  "No data available": "தகவல் எதுவும் இல்லை",
  "Loading…": "ஏற்றுகிறது…",
  "Loading...": "ஏற்றுகிறது...",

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
  "Today": "இன்று",
  "Week": "வாரம்",
  "Month": "மாதம்",
  "Day": "நாள்",

  // Common subjects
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
};

const LOWERCASE_PHRASES: Record<string, string> = Object.fromEntries(
  Object.entries(EXACT_PHRASES).map(([k, v]) => [k.toLowerCase(), v])
);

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
  // Preserve IDs/codes like ADM-001, K2-2026, 10A, etc.
  if (/\d/.test(token) && /^[A-Za-z0-9_-]+$/.test(token)) return true;
  if (/^[A-Z0-9_-]{2,}$/.test(token) && token === token.toUpperCase() && token.length <= 5) return true;
  return false;
}

function transliterateWord(word: string): string {
  if (isSkippableToken(word)) return word;
  const lowerMatch = LOWERCASE_PHRASES[word.toLowerCase()];
  if (lowerMatch) return lowerMatch;

  const w = word.toLowerCase();
  let i = 0;
  let out = "";

  while (i < w.length) {
    const rest = w.slice(i);

    // Handle initial / standalone vowels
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

    // Handle consonant + optional vowel
    let cons: [string, string] | undefined;
    for (const pair of CONSONANTS) {
      if (rest.startsWith(pair[0])) {
        cons = pair;
        break;
      }
    }

    if (cons) {
      let [enCons, taCons] = cons;
      // Use alveolar ந் -> ன் at word end or before consonant, and ன for medial 'n'
      if (enCons === "n" && i > 0) {
        taCons = "ன";
      }
      if (enCons === "c" && (rest.startsWith("ce") || rest.startsWith("ci"))) {
        taCons = "ச";
      }
      i += enCons.length;

      // Collapse doubled identical consonant like 'ss', 'kk', 'tt', 'll', 'nn', 'mm', 'pp', 'rr'
      const nextRest = w.slice(i);
      if (nextRest.startsWith(enCons) && enCons.length === 1 && !"aeiou".includes(enCons)) {
        out += taCons + "்";
        i += 1;
        continue;
      }

      // Check following vowel
      let vMatch = "";
      for (const v of ["aa", "ee", "ii", "oo", "uu", "ae", "ai", "oa", "au", "ou", "a", "i", "u", "e", "o"]) {
        if (w.slice(i).startsWith(v)) {
          vMatch = v;
          break;
        }
      }

      if (vMatch) {
        out += taCons + (VOWEL_SIGNS[vMatch] ?? "");
        i += vMatch.length;
      } else {
        out += taCons + "்";
      }
      continue;
    }

    // Fallback for stray vowels inside word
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

/**
 * Translates UI strings, academic patterns, and dynamic names into Tamil.
 */
export function translateStaffTextToTamil(raw: string): string {
  if (!raw || !/[a-zA-Z]/.test(raw)) return raw;
  const leading = raw.match(/^\s*/)?.[0] ?? "";
  const trailing = raw.match(/\s*$/)?.[0] ?? "";
  const trimmed = raw.trim();
  if (!trimmed || isSkippableToken(trimmed)) return raw;

  const exact = EXACT_PHRASES[trimmed] ?? LOWERCASE_PHRASES[trimmed.toLowerCase()];
  if (exact) return `${leading}${exact}${trailing}`;

  // Dynamic academic patterns
  let dynamic = trimmed;
  const classMatch = dynamic.match(/^(?:Class|Grade|Std)\s+([A-Za-z0-9-]+)(.*)$/i);
  if (classMatch) {
    const rest = classMatch[2]?.trim() ? ` ${translateStaffTextToTamil(classMatch[2].trim())}` : "";
    return `${leading}வகுப்பு ${classMatch[1]}${rest}${trailing}`;
  }

  const batchMatch = dynamic.match(/^(?:Section|Batch|Sec)\s+([A-Za-z0-9-]+)(.*)$/i);
  if (batchMatch) {
    const rest = batchMatch[2]?.trim() ? ` ${translateStaffTextToTamil(batchMatch[2].trim())}` : "";
    return `${leading}பிரிவு ${batchMatch[1]}${rest}${trailing}`;
  }

  const rangeRecordsMatch = dynamic.match(/^(\d+[–-]\d+)\s+of\s+(\d+)\s+records$/i);
  if (rangeRecordsMatch) {
    return `${leading}${rangeRecordsMatch[2]} பதிவுகளில் ${rangeRecordsMatch[1]}${trailing}`;
  }

  const syllabusPctMatch = dynamic.match(/^([\d.]+%)\s+syllabus$/i);
  if (syllabusPctMatch) {
    return `${leading}${syllabusPctMatch[1]} பாடத்திட்டம்${trailing}`;
  }

  const fromSenderMatch = dynamic.match(/^From\s+(.+?)(\s*·\s*.*)?$/i);
  if (fromSenderMatch) {
    const sender = translateStaffTextToTamil(fromSenderMatch[1].trim());
    return `${leading}அனுப்புநர்: ${sender}${fromSenderMatch[2] ?? ""}${trailing}`;
  }

  // Fallback: translate known dictionary tokens and transliterate remaining English words (like student names)
  dynamic = transliterateEnglishToTamil(dynamic);
  return `${leading}${dynamic}${trailing}`;
}
