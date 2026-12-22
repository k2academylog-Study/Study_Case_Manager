import { expect, test } from "@playwright/test";
import { demoData } from "../../lib/demo";
import { dateKey, relativeDate } from "../../lib/metrics";

test("admin can cancel or remove a subject from a class and add it back", async ({ page }) => {
  await page.goto("/scm/demo/admin/syllabus");
  await page.getByTitle("Create new subject").click();
  await page.getByPlaceholder("e.g. Physics, Economics, Geography").fill("Astronomy");
  await page.getByRole("button", { name: "Create & Add to Class" }).click();
  const remove = page.getByRole("button", { name: "Delete Astronomy from this class" });
  const dialog = page.getByRole("dialog", { name: "Delete subject from class" });
  await remove.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete from class" }).click();
  await expect(remove).toHaveCount(0);
  await page.locator(".other-subject-item").filter({ hasText: "Astronomy" }).getByRole("button").click();
  await expect(remove).toBeVisible();
  await page.goto("/scm/demo/staff/syllabus");
  await expect(page.locator(".subject-card").first()).toBeVisible();
  await expect(page.locator(".subject-delete")).toHaveCount(0);
});

test("admin can download the syllabus CSV and import it directly", async ({ page }) => {
  await page.goto("/scm/demo/admin/syllabus");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV template" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("syllabus-template.csv");
  await page.getByRole("button", { name: "Import CSV / Excel" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Download CSV template" })).toHaveAttribute("href", "/scm/syllabus-template.csv");
  const stream = await file.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  await dialog.getByLabel("Import syllabus spreadsheet").setInputFiles({
    name: file.suggestedFilename(), mimeType: "text/csv", buffer: Buffer.concat(chunks),
  });
  await expect(dialog.getByText("2 chapters", { exact: true })).toBeVisible();
  await expect(dialog.getByText("3 topics", { exact: true })).toBeVisible();
  await expect(dialog.getByText("2 subtopics", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("columnheader")).toHaveText(["Chapter No", "Chapter Name", "Topics", "Subtopics"]);
  await expect(dialog.getByRole("row").nth(2).getByRole("cell")).toHaveText(["1", "Foundations", "Core Principles", "Worked Examples"]);
  await dialog.getByRole("button", { name: "Import 4 rows" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Foundations", { exact: true })).toBeVisible();
});

test("the third class highlights two consecutive absences until the student attends", async ({ page }) => {
  const demo = demoData();
  const assignment = demo.staff_assignments[0];
  const [student, other] = demo.students.filter(row => row.batch_id === assignment.batch_id);
  const sessions = demo.class_sessions.slice(0, 2).map((row, i) => ({
    ...row, staff_assignment_id: assignment.id, date: relativeDate(dateKey(), i - 2),
  }));
  await page.addInitScript(data => localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(data)), {
    ...demo, staff_assignments: [assignment], class_sessions: sessions,
    attendance_records: sessions.flatMap(({ id }, i) => [
      { id: "a" + i, student_id: student.id, session_id: id, status: "absent" },
      { id: "b" + i, student_id: other.id, session_id: id, status: i ? "absent" : "present" },
    ]),
  });
  await page.goto("/scm/demo/staff/attendance?create=1");
  const rows = page.getByRole("dialog").locator(".attendance-roster-row");
  const row = rows.filter({ hasText: String(student.admission_number) });
  await expect(row).toHaveCSS("background-color", "rgb(254, 242, 242)");
  await expect(row).toContainText("2 consecutive absences");
  await expect(rows.filter({ hasText: String(other.admission_number) })).not.toHaveClass(/absence-alert-row/);
  await row.getByTitle(`Mark ${student.name} Present`).click();
  await expect(row).not.toHaveClass(/absence-alert-row/);
  await expect(row).not.toContainText("2 consecutive absences");
});

test("revision attendance saves only completed material and restores the revised selection", async ({ page }) => {
  const demo = demoData();
  const allocation = demo.staff_assignments[0];
  const topic = demo.topics[0];
  const standalone = { ...demo.topics[1], chapter_id: topic.chapter_id, name: "Number systems" };
  const done = demo.subtopics[0];
  const unfinished = { ...demo.subtopics[1], topic_id: topic.id, name: "Graphing" };
  const progress = [
    { id: "p1", staff_assignment_id: allocation.id, topic_id: topic.id, subtopic_id: done.id, status: "completed" },
    { id: "p2", staff_assignment_id: allocation.id, topic_id: topic.id, subtopic_id: unfinished.id, status: "in_progress" },
    { id: "p3", staff_assignment_id: allocation.id, topic_id: standalone.id, status: "completed" },
  ];
  await page.addInitScript(data => localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(data)), {
    ...demo, staff_assignments: [allocation], class_sessions: [], attendance_records: [], session_topics: [], session_subtopics: [],
    topics: [topic, standalone, { ...demo.topics[2], chapter_id: topic.chapter_id, name: "Untaught" }],
    subtopics: [done, unfinished], topic_progress: progress,
  });
  await page.goto("/scm/demo/staff/attendance?create=1");
  const dialog = page.getByRole("dialog");
  const type = dialog.getByLabel("Class Type");
  const picker = dialog.locator(".attendance-topic-picker");
  const checkbox = (name: string) => picker.getByRole("checkbox", { name, exact: true });
  await type.selectOption("lecture");
  await picker.getByRole("button", { name: "In Progress: Graphing" }).click();
  await type.selectOption("revision");
  await expect(picker).not.toContainText(/Graphing|Untaught|In Progress/i);
  await expect(picker.locator(".attendance-subtopic-progress")).toHaveCount(0);
  await expect(checkbox("Linear equations")).not.toBeChecked();
  await expect(checkbox("Number systems")).not.toBeChecked();
  await picker.getByLabel("Filter chapters or topics").fill("Graphing");
  await expect(picker).toContainText("No completed material matches your search");
  await picker.getByLabel("Filter chapters or topics").clear();
  await checkbox("Core concepts").click();
  await expect(checkbox("Foundations & concepts")).toBeChecked();
  await expect(checkbox("Number systems")).toBeChecked();
  await expect(picker).not.toContainText(/In Progress/i);
  await dialog.getByText("Mark all present", { exact: true }).click();
  await dialog.getByRole("button", { name: "Save Attendance" }).click();
  await expect(dialog).toBeHidden();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("study-case-manager-demo-v1")!));
  expect(saved.class_sessions).toMatchObject([{ revision: true, notes: "Class Type: Revision" }]);
  expect(saved.session_topics).toMatchObject([{ revision: true, topic_id: standalone.id }]);
  expect(saved.session_subtopics).toMatchObject([{ revision: true, subtopic_id: done.id }]);
  expect(saved.topic_progress).toEqual(progress);

  await page.getByTitle("Edit session attendance").click();
  await expect(type).toHaveValue("revision");
  await expect(checkbox("Core concepts")).toBeChecked();
  await checkbox("Linear equations").click();
  await expect(checkbox("Foundations & concepts")).not.toBeChecked();
  await expect(checkbox("Number systems")).toBeChecked();
  await type.selectOption("lecture");
  await expect(checkbox("Number systems")).toHaveCount(0);
  await expect(picker.getByRole("button", { name: "In Progress: Graphing" })).toBeVisible();
});

test("staff can mark twice on one day and edit a single session", async ({ page }) => {
  const demo = demoData();
  const allocation = demo.staff_assignments[0];
  await page.addInitScript(data => localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(data)), {
    ...demo, staff_assignments: [allocation], class_sessions: [], attendance_records: [], session_topics: [], session_subtopics: [],
  });
  await page.goto("/scm/demo/staff/attendance");
  const dialog = page.getByRole("dialog");
  const notes = dialog.getByLabel(/Additional remarks or homework/);
  for (const text of ["First lesson", "Second lesson"]) {
    await page.getByRole("button", { name: "Mark attendance", exact: true }).click();
    await expect(notes).toHaveValue("");
    await dialog.getByLabel("Class Type").selectOption("lecture");
    await dialog.getByText("Mark all present", { exact: true }).click();
    await notes.fill(text);
    await dialog.getByRole("button", { name: "Save Attendance" }).click();
    await expect(dialog).toBeHidden();
  }
  const edits = page.getByTitle("Edit session attendance");
  await expect(edits).toHaveCount(2);
  await edits.first().click();
  const original = await notes.inputValue();
  expect(["First lesson", "Second lesson"]).toContain(original);
  await notes.fill("Corrected lesson");
  await dialog.getByRole("button", { name: "Update Attendance" }).click();
  await expect(dialog).toBeHidden();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("study-case-manager-demo-v1")!).class_sessions
    .map((session: {notes:string}) => session.notes).sort());
  expect(saved).toEqual(["Corrected lesson", original === "First lesson" ? "Second lesson" : "First lesson"]);
});

test("schools and class subjects populate an exam schedule and dashboards show exams one week early", async ({ page }) => {
  const demo = demoData();
  const student = demo.students[0];
  const batch = demo.batches.find(item => item.id === student.batch_id)!;
  const today = dateKey(new Date(), "Asia/Kolkata");
  await page.goto(`/scm/demo/admin/students/${student.id}/edit`, { waitUntil: "networkidle" });
  const studentSchool = page.getByRole("combobox", { name: "School name", exact: true });
  await studentSchool.fill("ARR School");
  await expect(studentSchool).toHaveValue("ARR School");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/admin\/students$/);

  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Exam Schedule", exact: true }).click();
  const addExams = page.getByRole("button", { name: "Add exams", exact: true });
  await addExams.click();
  const dialog = page.getByRole("dialog", { name: "Add exams" });
  const schoolSelect = dialog.getByRole("combobox", { name: "School name", exact: true });
  const classSelect = dialog.getByRole("combobox", { name: "Class", exact: true });
  const saveExams = dialog.getByRole("button", { name: "Save exams", exact: true });
  await schoolSelect.selectOption({ label: "ARR School" });
  await classSelect.selectOption(String(batch.class_id));
  await expect(dialog.getByRole("rowheader")).toHaveText(["Tamil", "English", "Mathematics", "Science", "Social Science"]);
  await saveExams.click();
  await expect(dialog.getByText("Enter a date for at least one subject.")).toBeVisible();
  await dialog.getByLabel("Science exam date", { exact: true }).fill(relativeDate(today, 7));
  await dialog.getByLabel("Science start time", { exact: true }).fill("09:30");
  await dialog.getByLabel("Mathematics exam date", { exact: true }).fill(relativeDate(today, 8));
  await saveExams.click();
  await expect(page.getByText("2 exams saved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Science", exact: true })).toBeVisible();

  await addExams.click();
  await schoolSelect.selectOption({ label: "ARR School" });
  await classSelect.selectOption({ label: "Class 12" });
  await expect(dialog.getByRole("rowheader")).toHaveText(["Physics", "Chemistry", "Mathematics", "Computer Science", "Biology"]);
  await dialog.getByLabel("Physics exam date", { exact: true }).fill(relativeDate(today, 7));
  await saveExams.click();
  await expect(page.getByRole("cell", { name: "Physics", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(studentId => {
    const records = JSON.parse(localStorage.getItem("study-case-manager-demo-v1") ?? "{}");
    return {
      studentSchool: records.students?.find((item: { id: string }) => item.id === studentId)?.school_name,
      exams: records.school_exam_schedule?.map((item: { subject_name: string }) => item.subject_name).sort(),
      exam: records.school_exam_schedule?.find((item: { subject_name: string }) => item.subject_name === "Science"),
    };
  }, student.id)).toMatchObject({
    studentSchool: "ARR School",
    exams: ["Mathematics", "Physics", "Science"],
    exam: { class_id: batch.class_id, school_name: "ARR School", exam_on: relativeDate(today, 7), exam_time: "09:30" },
  });

  await page.goto("/scm/demo/admin/dashboard");
  const adminEvents = page.getByRole("region", { name: "Upcoming events", exact: true });
  await expect(adminEvents.getByText(/In 7 days.*Science exam/)).toBeVisible();
  await expect(adminEvents.getByText(/Mathematics exam/)).toHaveCount(0);

  await page.goto("/scm/demo/staff/dashboard");
  const upcoming = page.getByRole("region", { name: "Upcoming events", exact: true });
  await expect(upcoming.getByText(/In 7 days.*Science exam/)).toBeVisible();
  await expect(upcoming.getByText(/ARR School.*Class 6.*09:30/)).toBeVisible();
  await expect(upcoming.getByText(/Mathematics exam/)).toHaveCount(0);
  await expect(upcoming.getByText(/Physics exam/)).toHaveCount(0);
});

test("admin opens the Chapter Practice Agent alongside existing agents", async ({ page }) => {
  await page.goto("/scm/demo/admin/ai");
  const navigation = page.getByRole("navigation", { name: "AI agents navigation" });
  await navigation.getByRole("link", { name: "Chapter Practice", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chapter Practice Agent" })).toBeVisible();
  const workflow = page.getByRole("region", { name: "Reminder sequence" });
  await expect(workflow.getByText("Problem Solving", { exact: true })).toBeVisible();
  await expect(workflow.getByText("Two calendar days after Problem Solving is recorded.")).toBeVisible();
  await expect(workflow.getByText("Class Test", { exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Communication", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Academic assistant", exact: true })).toBeVisible();
});

test("class attendance practice activities update chapter gaps in admin staff analytics", async ({ page }) => {
  const { classes, batches } = demoData();
  const classId = classes.find(item => item.name === "Class 6")!.id;
  const batchId = batches.find(item => item.class_id === classId && item.name === "Batch A")!.id;
  await page.goto("/scm/demo/staff/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Attendance class" }).selectOption(classId);
  await dialog.getByRole("combobox", { name: "Attendance batch" }).selectOption(batchId);
  await dialog.getByRole("button", { name: "Select Practice" }).click();
  await dialog.getByRole("combobox", { name: "Practice chapter" }).selectOption({ label: "Core concepts" });
  const activities = dialog.getByRole("group", { name: "Practice mode activities" });
  await expect(activities.getByRole("button", { name: "Class Test", exact: true })).toBeEnabled();
  for (const activity of ["Problem Solving", "Activity", "Self Study", "Class Test", "Library", "Handwriting"]) {
    await activities.getByRole("button", { name: activity, exact: true }).click();
  }
  await dialog.getByLabel("Class Type").selectOption("activity");
  await dialog.getByText("Mark all present", { exact: true }).click();
  await dialog.getByRole("button", { name: "Save Attendance" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("study-case-manager-demo-v1") ?? "{}");
    return (data.class_sessions ?? []).some((session: { practice_entries?: { activities: string[] }[] }) =>
      session.practice_entries?.some(entry => entry.activities.includes("Class Test")));
  })).toBe(true);

  await page.goto("/scm/demo/admin/analytics/staff");
  const coverage = page.getByRole("region", { name: "Practice Mode gaps", exact: true });
  const row = coverage.getByRole("row").filter({ hasText: /Priya Sharma.*Class 6.*Batch A.*Mathematics.*Core concepts/ });
  await expect(row.getByRole("cell", { name: "Revision", exact: true })).toBeVisible();
});

test("admin targets appear read-only on the assigned staff dashboard and syllabus", async ({ page }) => {
  const demo = demoData();
  const assignment = demo.staff_assignments[0];
  await page.goto("/scm/demo/admin/syllabus-tracker");
  const target = page.getByRole("region", { name: "Target Syllabus", exact: true });
  for (const period of ["Week wise", "Month wise"]) {
    await page.getByRole("tab", { name: period }).click();
    await target.getByRole("button", { name: "Set target" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Subject and roster").selectOption(`${assignment.batch_id}:${assignment.subject_id}`);
    await dialog.getByRole("checkbox", { name: period === "Week wise" ? /Linear equations/ : "Foundations & concepts" }).check();
    await dialog.getByRole("button", { name: "Save target" }).click();
    await expect(dialog).toBeHidden();
    await expect(target).toContainText("Linear equations");
  }
  for (const route of ["dashboard", "syllabus"]) {
    await page.goto("/scm/demo/staff/" + route);
    if (route === "syllabus") {
      await page.getByLabel("Select Class").selectOption({label:"Class 6"});
      await page.getByLabel("Select Batch").selectOption(String(assignment.batch_id));
    }
    await expect(target).toContainText("Weekly");
    await expect(target).toContainText("Monthly");
    await expect(target).toContainText("Linear equations");
    await expect(target).toContainText("Foundations & concepts");
    await expect(target.getByRole("button")).toHaveCount(0);
  }
  await page.getByLabel("Select Class").selectOption({label:"Class 10"});
  await expect(target).toHaveCount(0);
});

test("admin saves weekly and monthly syllabus targets by subject without a teaching assignment", async ({ page }) => {
  const demo = demoData();
  const assignment = demo.staff_assignments[0];
  const scopeKey = `${assignment.batch_id}:${assignment.subject_id}`;
  demo.staff_assignments = demo.staff_assignments.filter(item => item.id !== assignment.id);
  await page.addInitScript(value => {
    if (!localStorage.getItem("study-case-manager-demo-v1")) {
      localStorage.setItem("study-case-manager-demo-v1", value);
    }
  }, JSON.stringify(demo));
  await page.goto("/scm/demo/admin/syllabus-tracker");
  const target = page.getByRole("region", { name: "Target Syllabus", exact: true });
  const actual = page.getByRole("region", { name: "Actual Syllabus", exact: true });
  await page.getByRole("tab", { name: "Week wise" }).click();
  await page.getByLabel("Select date", { exact: true }).fill("2026-06-01");
  await target.getByRole("button", { name: "Set target" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Subject and roster" }).selectOption(scopeKey);
  await dialog.getByRole("checkbox", { name: /Linear equations/ }).check();
  await dialog.getByRole("button", { name: "Save target" }).click();
  await expect(target.getByText("Core concepts · Linear equations", { exact: true })).toBeVisible();
  await expect(actual.getByText("Core concepts · Linear equations", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Month wise" }).click();
  await expect(target.getByText("No targets for this period")).toBeVisible();
  await target.getByRole("button", { name: "Set target" }).click();
  await dialog.getByRole("combobox", { name: "Subject and roster" }).selectOption(scopeKey);
  await dialog.getByRole("checkbox", { name: "Foundations & concepts", exact: true }).check();
  await dialog.getByRole("button", { name: "Save target" }).click();
  await expect(actual.getByText("Core concepts · Linear equations → Foundations & concepts", { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole("tab", { name: "Week wise" }).click();
  await page.getByLabel("Select date", { exact: true }).fill("2026-06-01");
  await expect(target.getByText("Core concepts · Linear equations", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Month wise" }).click();
  await expect(target.getByText("Core concepts · Linear equations → Foundations & concepts", { exact: true })).toBeVisible();
});

test("staff imports school marks and sees only eligible subjects per student", async ({ page }) => {
  const demo = demoData();
  const teacherId = demo.staff[0].id;
  const middleBatch = "00000000-0000-4000-8000-000000000200";
  const seniorBatch = "00000000-0000-4000-8000-000000000210";
  demo.staff_assignments = demo.staff_assignments.map(assignment =>
    assignment.batch_id === seniorBatch ? { ...assignment, staff_id: teacherId } : assignment
  );
  await page.addInitScript(value => {
    if (!localStorage.getItem("study-case-manager-demo-v1")) {
      localStorage.setItem("study-case-manager-demo-v1", value);
    }
  }, JSON.stringify(demo));

  await page.goto("/scm/demo/staff/dashboard");
  await page.getByRole("link", { name: "School Marks", exact: true }).click();
  await page.getByRole("combobox", { name: "Class", exact: true }).selectOption({ label: "Class 6" });
  await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption(middleBatch);
  await expect(page.getByRole("columnheader")).toHaveText([
    "Student", "School", "Tamil", "English", "Mathematics", "Science", "Social Science",
  ]);
  await page.getByRole("combobox", { name: "School", exact: true }).selectOption({ label: "Greenfield School" });
  await expect(page.getByRole("cell", { name: "Silver Oak School" })).toHaveCount(0);
  await page.getByLabel("Exam name").fill("Quarterly exam");
  await page.getByLabel("Exam date").fill("2026-12-10");
  await page.getByLabel("Import school marks").setInputFiles({
    name: "school-marks.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Admission number,Tam,Mathematics\nSCM-1001,0,78.5\n"),
  });
  await expect(page.getByText("2 marks imported for review", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Save marks" }).click();
  await expect(page.getByText("School marks saved.")).toBeVisible();

  await page.reload();
  await page.getByRole("combobox", { name: "Class", exact: true }).selectOption({ label: "Class 6" });
  await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption(middleBatch);
  await page.getByRole("combobox", { name: "School exam", exact: true }).selectOption({ label: "Quarterly exam · 2026-12-10" });
  await expect(page.getByLabel("Aarav Mehta, Tamil, SCM-1001")).toHaveValue("0");
  await expect(page.getByLabel("Aarav Mehta, Mathematics, SCM-1001")).toHaveValue("78.5");

  await page.getByRole("combobox", { name: "Class", exact: true }).selectOption({ label: "Class 11" });
  await page.getByRole("combobox", { name: "Batch", exact: true }).selectOption(seniorBatch);
  await expect(page.getByLabel("Aditya Ravi, Biology, SCM-1011")).toBeVisible();
  await expect(page.getByLabel("Aditya Ravi, Computer Science, SCM-1011")).toHaveCount(0);
  await expect(page.getByLabel("Aditya Ravi S., Computer Science, SCM-1025")).toBeVisible();
});

for (const portal of ["admin", "staff"] as const) {
  test(`${portal} views guidance within the page without downloading`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let downloads = 0;
    page.on("download", () => downloads++);
    await page.goto(`/scm/demo/${portal}/guidance-reports`);
    if (portal === "admin") {
      await page.getByLabel("Guidance Report PIN").fill("0235");
      await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
    }
    const url = page.url();
    await page.getByRole("button", { name: "View", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Guidance Summary", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(page.url()).toBe(url);
    expect(downloads).toBe(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
  });
}

test("public navigation and restricted institutional routes",async({page})=>{
  await page.goto("/scm/");
  await expect(page.getByRole("heading",{name:"Welcome Back"})).toBeVisible();
  await page.getByRole("link",{name:"Login as Admin"}).click();
  await expect(page.getByRole("heading",{name:"Administrator login"})).toBeVisible();
  await page.getByRole("link",{name:"Go to staff login"}).click();
  await expect(page.getByRole("heading",{name:"Staff login",exact:true})).toBeVisible();
  await page.goto("/scm/admin/dashboard");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("enroll a demo student and see their record after navigation",async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto("/scm/demo/admin/dashboard");
  await expect(page.getByText("Demo workspace")).toBeVisible();
  await page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Students",exact:true}).click();
  await page.getByRole("link",{name:"Add student"}).click();
  await page.getByLabel("Full name").fill("Test Student");
  await page.getByLabel("Admission number").fill("SCM-E2E-100");
  await page.getByLabel("Batch",{exact:false}).selectOption({label:"Class 6 · Batch A"});
  await page.getByRole("button",{name:"Save record"}).click();
  await expect(page).toHaveURL(/\/demo\/admin\/students$/);
  await page.getByLabel("Search records").fill("SCM-E2E-100");
  await expect(page.getByRole("cell",{name:"Test Student"})).toBeVisible();
  await page.getByRole("link",{name:"View",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Test Student"})).toBeVisible();
  expect(errors).toEqual([]);
});

test("a student and teacher can use attendance without a named batch", async ({ page }) => {
  const demo = demoData();
  const group = demo.classes[0];
  const teacher = demo.staff[0];
  const subject = demo.subjects[0];
  demo.batches = demo.batches.filter(b => b.class_id !== group.id || b.is_class_roster);
  demo.staff_assignments = demo.staff_assignments.filter(a => a.staff_id !== teacher.id);
  await page.addInitScript(value => {
    const key = "study-case-manager-demo-v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, JSON.stringify(demo));
  await page.goto("/scm/demo/admin/students/add");
  await page.getByLabel("Full name").fill("Class Only Student");
  await page.locator('select[name="class_id"]').selectOption(group.id);
  await expect(page.getByLabel("Batch (optional)")).toHaveValue("");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page).toHaveURL(/students$/);
  await page.goto("/scm/demo/admin/teaching-assignments");
  await page.getByRole("button", { name: "Add record" }).click();
  await page.getByLabel("Staff member").selectOption(teacher.id);
  await page.locator('select[name="class_id"]').selectOption(group.id);
  await page.locator('select[name="subject_id"]').selectOption(subject.id);
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByText("Record saved.")).toBeVisible();
  await page.goto("/scm/demo/staff/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Class Only Student", { exact: true })).toBeVisible();
});

test("student and teacher forms offer the same fixed subject list",async({page})=>{
  await page.goto("/scm/demo/admin/staff/add");
  const options=page.getByRole("group",{name:"Subjects handled options"});
  const subjects=[
    "Tamil","English","Mathematics","Science","Social Science",
    "Physics","Chemistry","Biology","Computer Science",
  ];
  await expect(options.getByRole("button")).toHaveText(subjects);
  const search=page.getByPlaceholder("Search the teacher subject list...");
  await search.fill("French");
  await expect(options.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Add "French"/})).toHaveCount(0);
  await search.press("Enter");
  await expect(page.getByText("0 selected")).toBeVisible();
  await search.fill("maths");
  await expect(options.getByRole("button")).toHaveText(["Mathematics"]);

  await page.goto("/scm/demo/admin/students/add");
  for (const grade of ["Class 11", "Class 12"]) {
    await page.locator('select[name="class_id"]').selectOption({label:grade});
    const studentOptions=page.getByRole("group",{name:"Subjects (Class 11 & 12) options"});
    await expect(studentOptions.getByRole("button")).toHaveText(subjects);
  }
  const studentSearch=page.getByPlaceholder("Search subjects...",{exact:true});
  await studentSearch.fill("French");
  await expect(page.getByRole("button",{name:/Add "French"/})).toHaveCount(0);
  await studentSearch.press("Enter");
  await expect(page.getByTitle("Remove French")).toHaveCount(0);
  await studentSearch.fill("maths");
  await studentSearch.press("Enter");
  await expect(page.getByTitle("Remove Mathematics")).toBeVisible();
});

test("staff marks attendance and reviews completed records",async({page})=>{
  await page.goto("/scm/demo/staff/attendance?create=1");
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("heading",{name:"Mark Attendance"})).toBeVisible();
  await dialog.getByLabel("Class Type").selectOption("lecture");
  await dialog.getByText("Mark all present",{exact:true}).click();
  await dialog.getByRole("button",{name:"Save Attendance",exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button",{name:"View Roster"}).first().click();
  await expect(page.getByRole("dialog").getByRole("cell",{name:"Present",exact:true}).first()).toBeVisible();
});

test("demo report exports a PDF",async({page})=>{
  await page.goto("/scm/demo/admin/reports/students/00000000-0000-4000-8000-000000000500");
  await expect(page.getByRole("heading",{name:"Aarav Mehta"})).toBeVisible();
  const downloadPromise=page.waitForEvent("download");
  await page.getByRole("button",{name:"Download PDF"}).click();
  expect((await downloadPromise).suggestedFilename()).toBe("demo-academic-report.pdf");
});

test("in-app messages reach the selected staff Notifications inbox", async ({ page, context }) => {
  const inbox = await context.newPage();
  await inbox.goto("/scm/demo/staff/notifications");
  await expect(inbox.getByRole("heading", { name: "Faculty planning meeting" })).toBeVisible();

  await page.goto("/scm/demo/admin/ai/communication");
  const compose = page.getByRole("region", { name: "Compose in-app staff message" });
  await expect(page.getByRole("button", { name: "Quick send", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scheduled messaging", exact: true })).toHaveCount(0);
  await expect(compose.getByRole("button", { name: "Send message" })).toBeDisabled();
  await compose.getByLabel("Search staff recipients").fill("Meera");
  await compose.getByRole("checkbox", { name: "Meera Iyer" }).check();
  await compose.getByLabel("Title", { exact: true }).fill("Individual check-in");
  await compose.getByLabel("Message", { exact: true }).fill("Please review your timetable.");
  await compose.getByRole("button", { name: "Send message" }).click();
  await expect(compose.getByText("Message sent to 1 staff member.")).toBeVisible();

  await compose.getByRole("radio", { name: /All staff/ }).check();
  await compose.getByLabel("Title", { exact: true }).fill("Faculty briefing");
  await compose.getByLabel("Message", { exact: true }).fill("The briefing starts at 10:00.");
  await compose.getByRole("button", { name: "Send message" }).click();
  await expect(compose.getByText("Message sent to 8 staff members.")).toBeVisible();
  await expect(inbox.getByRole("heading", { name: "Faculty briefing" })).toBeVisible();
  await expect(inbox.getByRole("heading", { name: "Individual check-in" })).toHaveCount(0);

  await compose.getByRole("checkbox", { name: "Priya Sharma" }).check();
  await compose.getByLabel("Title", { exact: true }).fill("Classroom reminder");
  await compose.getByLabel("Message", { exact: true }).fill("Please confirm your classroom.\nThe timetable has changed.");
  await compose.getByRole("button", { name: "Send message" }).click();
  await expect(inbox.getByRole("heading", { name: "Classroom reminder" })).toBeVisible();
  await expect(inbox.getByText("Please confirm your classroom. The timetable has changed.")).toBeVisible();
  await page.getByText("Classroom reminder", { exact: true }).click();
  await expect(page.getByText("To Priya Sharma", { exact: true })).toBeVisible();

  await page.goto("/scm/demo/admin/ai/communication?student=00000000-0000-4000-8000-000000000500");
  await expect(compose.getByRole("checkbox", { name: "Priya Sharma" })).toBeChecked();
  await expect(compose.getByRole("checkbox", { name: "Meera Iyer" })).not.toBeChecked();
  await page.goto("/scm/demo/admin/ai/communication?recipient=00000000-0000-4000-8000-000000000301");
  await expect(compose.getByRole("checkbox", { name: "Meera Iyer" })).toBeChecked();
  await expect(compose.getByRole("checkbox", { name: "Priya Sharma" })).not.toBeChecked();
  const externalApi = await page.request.post("/scm/api/ai/communication/send", { data: {} });
  expect(externalApi.status()).toBe(404);
});

test("a student report displays only its own shared stress level", async ({ page }) => {
  const reportPath = "/scm/demo/admin/reports/students/00000000-0000-4000-8000-000000000";
  await page.goto(reportPath + "500");
  await expect(page.getByText(/^Level 3:/)).toBeVisible();

  await page.goto(reportPath + "501");
  await expect(page.getByRole("heading", { name: "Ananya Patel" })).toBeVisible();
  await expect(page.getByText("No stress level has been shared.")).toBeVisible();
  await expect(page.getByText(/^Level 3:/)).toHaveCount(0);
});

test("an approved standalone stress level appears for the intended staff or admin viewer", async ({ page, context }) => {
  const studentId = "00000000-0000-4000-8000-000000000514";
  const studentName = "Aarav Mehta S.";
  await page.goto(`/scm/demo/staff/psychology/stress?student=${studentId}`);
  await expect(page.getByLabel("Assigned Student")).toHaveValue(studentId);
  await expect(page.getByLabel("Visibility Scope").locator("option")).toHaveText(["Psychologist only", "Admin", "Selected staff"]);
  await page.getByRole("button", { name: /^Level 4/ }).click();
  await page.getByLabel("Optional Confidential Stress Notes").fill("Private assessment note");
  await page.getByLabel("Visibility Scope").selectOption("specific_staff");
  await page.getByRole("checkbox", { name: "Priya Sharma" }).check();
  await page.getByRole("button", { name: "Record Stress Assessment" }).click();
  await expect(page.getByText(/stress record saved with explicit sharing permission/)).toBeVisible();

  await page.goto("/scm/demo/staff/student-performance");
  await page.getByRole("row").filter({ hasText: studentName }).getByRole("button", { name: "View performance" }).click();
  const performance = page.getByRole("dialog");
  await expect(performance.getByText(/^Level 4:/)).toBeVisible();
  await performance.getByRole("button", { name: "Guidance Reports & Stress Level" }).click();
  await expect(performance.getByText(/^Level 4:/)).toBeVisible();
  await expect(performance.getByText("No guidance reports shared")).toBeVisible();
  await expect(performance.getByText("Private assessment note")).toHaveCount(0);

  await page.goto(`/scm/demo/admin/reports/students/${studentId}`);
  await expect(page.getByText("No stress level has been shared.")).toBeVisible();

  await page.goto("/scm/demo/admin/reports");
  await page.getByRole("combobox", { name: "Report type" }).selectOption("student");
  await page.getByRole("combobox", { name: "Report subject" }).selectOption(studentId);
  await expect(page.getByText("No stress level has been shared.")).toBeVisible();
  const psychologist = await context.newPage();
  await psychologist.goto(`/scm/demo/staff/psychology/stress?student=${studentId}`);
  await psychologist.getByRole("button", { name: /^Level 5/ }).click();
  await psychologist.getByLabel("Visibility Scope").selectOption("admin");
  await psychologist.getByRole("button", { name: "Record Stress Assessment" }).click();
  await expect(page.getByText(/^Level 5:/)).toBeVisible();
});

test("the timetable validates visible form inputs and renders calendar views",async({page})=>{
  const demo=demoData();
  demo.academic_years[0].starts_on=relativeDate(dateKey(),-30);
  demo.academic_years[0].ends_on=relativeDate(dateKey(),60);
  demo.timetable_entries=[];
  demo.calendar_events=[];
  await page.addInitScript(data=>{
    if (!localStorage.getItem("study-case-manager-demo-v1")) localStorage.setItem("study-case-manager-demo-v1",JSON.stringify(data));
  },demo);
  await page.goto("/scm/demo/admin/timetable");
  const schedule=page.getByRole("region",{name:"Monday to Saturday fixed timetable"});
  await expect(schedule).toBeVisible();
  await expect(schedule.getByText("Monday",{exact:true})).toBeVisible();
  await expect(schedule.getByText("Saturday",{exact:true})).toBeVisible();
  await expect(schedule.getByText("Sunday",{exact:true})).toHaveCount(0);
  await expect(schedule.getByRole("tab",{name:"All Classes"})).toHaveCount(0);
  await expect(page.getByRole("combobox",{name:"All classes"})).toHaveCount(0);
  await expect(schedule.getByRole("tab",{name:"Class 6",exact:true})).toHaveAttribute("aria-selected","true");
  await expect(schedule.locator(".timetable-day-card").first().locator(".timetable-slot-head span")).toHaveText([
    "Morning · 6:00–7:00 AM", "Evening · 6:00–7:00 PM", "Evening · 7:00–8:00 PM"
  ]);
  await schedule.getByRole("tab",{name:"Class 12"}).click();
  await expect(schedule.locator(".timetable-day-card").first().locator(".timetable-slot-head span")).toHaveText([
    "Morning · 5:00–6:00 AM", "Evening · 7:00–9:00 PM"
  ]);
  await schedule.getByRole("button",{name:/Schedule Monday Morning/}).click();
  const senior=page.getByRole("dialog");
  await expect(senior).toContainText("5:00–6:00 AM");
  await expect(senior.locator("input, select, textarea")).toHaveCount(1);
  await senior.getByRole("button",{name:"Cancel",exact:true}).click();
  await schedule.getByRole("tab",{name:"Class 6",exact:true}).click();
  const batch=page.getByRole("combobox",{name:"All batches"});
  await batch.selectOption(demo.batches[0].id);
  await schedule.getByRole("button",{name:/Schedule Monday Morning/}).click();
  await expect(senior).toContainText("Class 6 · Batch A");
  await senior.getByLabel("Subject").selectOption(demo.subjects[0].id);
  await senior.getByRole("button",{name:"Save schedule"}).click();
  await expect(senior).toBeHidden();
  await schedule.getByRole("button",{name:"Next week"}).click();
  await expect(schedule.locator(".timetable-slot-entry")).toContainText("Mathematics");
  await batch.selectOption(demo.batches[1].id);
  await expect(schedule.locator(".timetable-slot-entry")).toHaveCount(0);
  await page.goto("/scm/demo/staff/timetable");
  await expect(schedule.locator(".timetable-slot-entry")).toContainText("Mathematics");

  await page.goto("/scm/demo/admin/calendar");
  await page.getByRole("button",{name:"Schedule class"}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByLabel("Session title").fill("New session");
  await dialog.getByLabel("Teaching assignment").selectOption({index:1});

  // Off-slot time should fail validation cleanly
  await dialog.getByLabel(/Starts/).fill("2030-02-04T10:00");
  await dialog.getByLabel(/Ends/).fill("2030-02-04T10:45");
  await dialog.getByRole("button",{name:"Save record"}).click();
  await expect(dialog.getByText(/Monday–Saturday fixed slots/)).toBeVisible();

  // Clicking the Morning fixed slot preset sets 06:00–07:00 and saves cleanly
  await dialog.getByRole("button",{name:"Morning · 6:00–7:00 AM"}).click();
  await dialog.getByRole("button",{name:"Save record"}).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("Calendar updated.")).toBeVisible();

  // Scheduling a class WITHOUT selecting a teaching assignment succeeds (optional field)
  await page.getByRole("button",{name:"Schedule class"}).click();
  await dialog.getByLabel("Class",{exact:false}).first().selectOption(demo.classes[4].id);
  await dialog.getByLabel("Session title").fill("General study session");
  await dialog.getByLabel("Teaching assignment").selectOption("");
  await dialog.getByRole("button",{name:"Evening · 7:00–9:00 PM"}).click();
  await dialog.getByLabel(/Starts/).fill("2030-02-05T19:00");
  await dialog.getByLabel(/Ends/).fill("2030-02-05T21:00");
  await dialog.getByRole("button",{name:"Save record"}).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("Calendar updated.")).toBeVisible();
});

test("the staff portal keeps retired marks and assessment pages inaccessible", async ({ page }) => {
  for (const route of ["marks", "assessments"]) {
    await page.goto(`/scm/demo/staff/${route}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("admin manages psychologists and psychologist completes assessment flow in demo",async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",error=>errors.push(error.message));

  await page.goto("/scm/demo/admin/psychologists");
  await expect(page.getByRole("heading",{name:"Psychologist Management"})).toBeVisible();
  await page.getByRole("button",{name:"Add Psychologist"}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("heading",{name:"Add Psychologist"})).toBeVisible();
  await dialog.getByLabel("Cancel").or(dialog.getByRole("button",{name:"Cancel"})).click();

  await page.goto("/scm/demo/staff/psychology/dashboard");
  await expect(page.getByText("Confidentiality by default")).toBeVisible();
  await page.goto("/scm/demo/staff/psychology/assessment");
  await expect(page.getByText("Section 1 of 8")).toBeVisible();
  await expect(page.getByText("Section 8 of 8")).toBeVisible();
  await expect(page.getByText("0 / 250 words").first()).toBeVisible();

  await page.goto("/scm/demo/staff/psychology/stress");
  await expect(page.getByRole("heading",{name:"Student Stress Level Tracking"})).toBeVisible();

  await page.goto("/scm/demo/admin/guidance-reports");
  await expect(page.getByRole("heading", { name: "Guidance Reports Locked" })).toBeVisible();
  await page.getByLabel("Guidance Report PIN").fill("9999");
  await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  await expect(page.getByText("Incorrect Guidance Report PIN.")).toBeVisible();
  await page.getByLabel("Guidance Report PIN").fill("0235");
  await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  await expect(page.getByRole("heading",{name:"Guidance Reports"})).toBeVisible();
  await page.goto("/scm/demo/admin/dashboard");
  await page.goto("/scm/demo/admin/guidance-reports");
  await expect(page.getByRole("heading", { name: "Guidance Reports Locked" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("guidance shares only the sections and notes approved for each recipient", async ({ page, context }) => {
  const title = "Section permissions test report";
  const admin = await context.newPage();
  await admin.goto("/scm/demo/admin/guidance-reports");
  await admin.getByLabel("Guidance Report PIN").fill("0235");
  await admin.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  const sharedReport = admin.getByRole("button", { name: new RegExp(title) });
  await expect(sharedReport).toHaveCount(0);
  await page.goto("/scm/demo/staff/psychology/guidance");
  await expect(page.getByRole("combobox", { name: /^Section \d access$/ })).toHaveCount(8);
  const writtenAudience = page.getByLabel("Share written guidance with");
  const writtenStaff = page.getByRole("group", { name: "Staff for written guidance" });
  const accessOptions = ["Psychologist only", "Admin", "Selected staff"];
  await expect(writtenAudience.locator("option")).toHaveText(accessOptions);
  await expect(page.getByLabel("Section 6 access").locator("option")).toHaveText(accessOptions);
  await expect(page.getByRole("checkbox", { name: /Share with Student/ })).toHaveCount(0);
  await page.getByLabel("Report Title").fill(title);
  await page.getByLabel("Section 3 notes").fill("Psychologist’s private notes");
  await page.getByLabel("Section 6 notes").fill("Support approved for admin");
  await page.getByLabel("Section 6 access").selectOption("admin");
  await page.getByRole("checkbox", { name: "Share notes from this section" }).check();
  await page.getByLabel("Section 8 access").selectOption("admin");
  await writtenAudience.selectOption("specific_staff");
  await page.getByRole("button", { name: "Publish / Share Report" }).click();
  await expect(page.getByText("Select at least one assigned teaching staff member when sharing with specific staff.")).toBeVisible();
  await writtenStaff.getByRole("checkbox", { name: "Priya Sharma" }).check();
  await page.getByRole("button", { name: "Save Draft" }).click();
  await expect(page.getByText(/Guidance report saved as Draft/)).toBeVisible();
  await page.reload();
  await page.getByRole("row", { name: new RegExp(title) }).getByRole("button", { name: "Edit / Permissions" }).click();
  await expect(writtenAudience).toHaveValue("specific_staff");
  await expect(writtenStaff.getByRole("checkbox", { name: "Priya Sharma" })).toBeChecked();
  await expect(page.getByLabel("Section 6 access")).toHaveValue("admin");
  await writtenAudience.selectOption("psychologist_only");
  await page.getByRole("button", { name: "Preview Before Publishing" }).click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByText("Support approved for admin")).toBeVisible();
  await expect(preview.getByText("Psychologist’s private notes")).toHaveCount(0);
  await preview.getByRole("button", { name: "Staff View" }).click();
  await expect(preview.getByText("This recipient has no access to this report.")).toBeVisible();
  await preview.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Publish / Share Report" }).click();
  await expect(page.getByText("Guidance report published with selective recipient permissions enforced.")).toBeVisible();

  await sharedReport.click();
  await expect(admin.getByText("Support approved for admin")).toBeVisible();
  await expect(admin.getByText(/^Section 8 ·/)).toBeVisible();
  await expect(admin.getByText(/^Section 3 ·/)).toHaveCount(0);
  await expect(admin.getByText("Psychologist’s private notes")).toHaveCount(0);

  await page.goto("/scm/demo/staff/psychology/guidance");
  await page.getByRole("row", { name: new RegExp(title) }).getByRole("button", { name: "Edit / Permissions" }).click();
  await expect(page.getByLabel("Section 3 notes")).toHaveValue("Psychologist’s private notes");
  await expect(page.getByLabel("Section 6 access")).toHaveValue("admin");
  await page.getByLabel("Section 6 access").selectOption("psychologist_only");
  await writtenAudience.selectOption("specific_staff");
  await writtenStaff.getByRole("checkbox", { name: "Priya Sharma" }).check();
  await page.getByLabel("Guidance Summary").fill("Guidance for the selected teacher");
  await page.getByRole("button", { name: "Publish / Share Report" }).click();
  await expect(page.getByText("Guidance report published with selective recipient permissions enforced.")).toBeVisible();

  await expect(sharedReport).toContainText("updated");
  await expect(admin.getByText(/^Section 8 ·/)).toBeVisible();
  await expect(admin.getByText(/^Section 6 ·/)).toHaveCount(0);
  await expect(admin.getByText("Guidance for the selected teacher")).toHaveCount(0);

  await page.goto("/scm/demo/staff/guidance-reports");
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await expect(page.getByText("Guidance for the selected teacher")).toBeVisible();
  await expect(page.getByText(/^Section 8 ·/)).toHaveCount(0);
});

test("republishing a guidance report replaces older student and broad staff shares", async ({ page }) => {
  const title = "Classroom Confidence & Exam Readiness Support";
  await page.goto("/scm/demo/staff/psychology/guidance");
  const report = page.getByRole("row", { name: new RegExp(title) });
  await expect(report.getByText("student", { exact: true })).toBeVisible();
  await report.getByRole("button", { name: "Edit / Permissions" }).click();
  await expect(page.getByText(/Saving this report replaces its previous sharing permissions/)).toBeVisible();
  await expect(page.getByLabel("Share written guidance with")).toHaveValue("psychologist_only");
  await expect(page.getByLabel("Section 6 access")).toHaveValue("psychologist_only");
  await page.getByLabel("Share written guidance with").selectOption("admin");
  await page.getByRole("button", { name: "Publish / Share Report" }).click();
  await expect(page.getByText("Guidance report published with selective recipient permissions enforced.")).toBeVisible();
  await expect(report.getByText("student", { exact: true })).toHaveCount(0);

  await page.goto("/scm/demo/staff/guidance-reports");
  await expect(page.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
  await page.goto("/scm/demo/admin/guidance-reports");
  await page.getByLabel("Guidance Report PIN").fill("0235");
  await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  await expect(page.getByRole("button", { name: new RegExp(title) })).toBeVisible();
});

test("admin can change guidance report PIN in settings using numeric digits only", async ({ page }) => {
  await page.goto("/scm/demo/admin/settings");
  await page.getByLabel("Current guidance report PIN").fill("0235");
  await page.getByLabel("New guidance report PIN").fill("ab4567");
  await expect(page.getByLabel("New guidance report PIN")).toHaveValue("4567");
  await page.getByLabel("Confirm new guidance report PIN").fill("4567");
  await page.getByRole("button", { name: "Update guidance PIN" }).click();
  await expect(page.getByText("Guidance Report PIN updated.")).toBeVisible();

  await page.goto("/scm/demo/admin/guidance-reports");
  await page.getByLabel("Guidance Report PIN").fill("0235");
  await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  await expect(page.getByText("Incorrect Guidance Report PIN.")).toBeVisible();
  await page.getByLabel("Guidance Report PIN").fill("4567");
  await page.getByRole("button", { name: "Unlock Guidance Reports" }).click();
  await expect(page.getByRole("heading", { name: "Guidance Reports" })).toBeVisible();
});

test("admin deletes single and multiple teaching assignment records", async ({ page }) => {
  await page.goto("/scm/demo/admin/teaching-assignments");
  const initialCount = await page.locator("tbody tr").count();
  expect(initialCount).toBeGreaterThanOrEqual(4);

  // Single row deletion
  await page.locator("tbody tr").first().getByRole("button", { name: "Delete" }).click();
  const singleModal = page.getByRole("dialog", { name: "Delete teaching assignment" });
  await expect(singleModal).toBeVisible();
  await singleModal.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText("Record deleted successfully.")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(initialCount - 1);

  // Batch multi-select deletion
  await page.locator("tbody tr").nth(0).getByRole("checkbox").check();
  await page.locator("tbody tr").nth(1).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete selected (2)" }).click();
  const batchModal = page.getByRole("dialog", { name: "Delete 2 teaching assignments" });
  await expect(batchModal).toBeVisible();
  await batchModal.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText("2 teaching assignments deleted successfully.")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(initialCount - 3);
});

test("psychologist Student Details shows the selected student's tests, school marks, and attendance", async ({ page }) => {
  const data = demoData();
  const student = data.students[0];
  const secondStudent = data.students[1];
  const outOfScope = data.students[10];
  data.school_exams = [{ id: "school-exam", title: "Quarterly school exam", exam_on: "2026-12-10", max_marks: 100 }];
  data.school_marks = [
    { id: "school-mark-1", exam_id: "school-exam", student_id: student.id, subject: "Science", marks: 0 },
    { id: "school-mark-2", exam_id: "school-exam", student_id: secondStudent.id, subject: "English", marks: 91 },
  ];
  await page.addInitScript(demo => {
    localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(demo));
  }, data);
  await page.goto("/scm/demo/staff/psychology/dashboard", { waitUntil: "networkidle" });
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Student Details", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Student Details", exact: true })).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search students" });
  const picker = page.getByRole("combobox", { name: "Student", exact: true });
  await search.fill(String(outOfScope.admission_number));
  await expect(picker.locator("option")).toHaveText(["No matching students"]);
  await search.fill(String(student.admission_number));
  await picker.selectOption(student.id);
  await expect(page.getByRole("heading", { name: String(student.name), exact: true })).toBeVisible();
  const tests = page.getByRole("region", { name: "Test results", exact: true });
  const schoolMarks = page.getByRole("region", { name: "School marks", exact: true });
  const attendance = page.getByRole("region", { name: "Attendance", exact: true });
  await expect(tests.getByRole("cell", { name: "Weekly review", exact: true }).first()).toBeVisible();
  await expect(schoolMarks.getByRole("row").filter({ hasText: "Quarterly school exam" })).toContainText("Science");
  await expect(schoolMarks.getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await expect(attendance.getByRole("cell", { name: "absent", exact: true }).first()).toBeVisible();
  await expect(attendance.getByText(/% attendance/)).toBeVisible();

  await search.fill(String(secondStudent.admission_number));
  await picker.selectOption(secondStudent.id);
  await expect(schoolMarks.getByRole("cell", { name: "91", exact: true })).toBeVisible();
  await expect(schoolMarks.getByRole("cell", { name: "0", exact: true })).toHaveCount(0);
});

test("read staff notifications stay read through refreshes and changes to their timestamp", async ({ page }) => {
  await page.addInitScript(data => {
    const key = "study-case-manager-demo-v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, demoData());
  const dashboard = "/scm/demo/staff/dashboard";
  await page.goto(dashboard);
  await page.getByRole("button", { name: "Notifications (1 message is available)" }).click();
  await page.getByRole("button", { name: "Mark as read" }).click();

  const caughtUp = page.getByRole("button", { name: "Notifications (no new messages)" });
  await expect(caughtUp).toBeVisible();
  await page.reload();
  await expect(caughtUp).toBeVisible();

  await page.evaluate(() => {
    const key = "study-case-manager-demo-v1";
    const data = JSON.parse(localStorage.getItem(key)!);
    data.notifications[0].published_at = "2099-01-01T00:00:00Z";
    data.notifications.push({
      id: crypto.randomUUID(),
      title: "A different notification",
      body: "The older publication time does not mark this message as read.",
      published_at: "2000-01-01T00:00:00Z",
    });
    localStorage.setItem(key, JSON.stringify(data));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  await page.getByRole("button", { name: "Notifications (1 message is available)" }).click();
  const preview = page.getByRole("dialog", { name: "Notifications preview" });
  await expect(preview.getByRole("link", { name: /Faculty planning meeting/ })).not.toHaveClass(/is-unread/);
  await expect(preview.getByRole("link", { name: /A different notification/ })).toHaveClass(/is-unread/);
  await preview.getByRole("link", { name: "Open inbox" }).click();
  await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await page.goto(dashboard);
  await expect(caughtUp).toBeVisible();
});

test("staff and psychologist topbar bell displays unread messages and quick preview popover", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // Staff portal shows initial notification indicator
  await page.goto("/scm/demo/staff/dashboard");
  const staffBell = page.getByRole("button", { name: /Notifications \(1 message is available\)/ });
  await expect(staffBell).toBeVisible();
  await expect(staffBell).toContainText("1 message available");
  await staffBell.click();
  const popover = page.getByRole("dialog", { name: "Notifications preview" });
  await expect(popover).toBeVisible();
  await expect(popover.getByText("Faculty planning meeting", { exact: true })).toBeVisible();
  await popover.getByRole("button", { name: "Mark as read" }).click();
  await expect(page.getByRole("button", { name: "Notifications (no new messages)" })).toBeVisible();

  // Psychologist portal shows topbar bell and message preview cleanly on desktop and mobile
  await page.goto("/scm/demo/staff/psychology/dashboard");
  const psychBell = page.getByRole("button", { name: /Notifications \(1 message is available\)/ });
  await expect(psychBell).toBeVisible();
  await psychBell.click();
  await expect(page.getByRole("dialog", { name: "Notifications preview" })).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(mobileOverflow).toBe(0);
  await expect(page.getByRole("button", { name: /Notifications/ })).toBeVisible();
});

test("staff timetable shows the allocated subject even for a custom session title", async ({page}) => {
  const demo = demoData();
  demo.timetable_entries[0].title="Revision";
  demo.timetable_entries[1].title="Another teacher";
  await page.addInitScript(data=>localStorage.setItem("study-case-manager-demo-v1",JSON.stringify(data)),demo);
  await page.goto("/scm/demo/staff/timetable");
  const grid=page.getByRole("region",{name:"Monday to Saturday fixed timetable"});
  await grid.getByRole("tab",{name:"Class 6",exact:true}).click();
  await expect(grid.getByText("Mathematics · Revision",{exact:true})).toBeVisible();
  await expect(grid.getByText(/Another teacher/)).toHaveCount(0);
});

test("staff academic assistant keeps the current chat without a history panel", async ({page}) => {
  await page.goto("/scm/demo/staff/ai/assistant");
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(page.getByLabel("Your question")).toBeVisible();
    await expect(page.getByRole("button", {name:"New chat", exact:true})).toBeVisible();
    await expect(page.locator(".chat-history, .chat-history-mobile-bar")).toHaveCount(0);
  }
});
