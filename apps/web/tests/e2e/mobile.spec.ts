import { expect, test } from "@playwright/test";
import { list } from "../../lib/catalog";
import { demoData } from "../../lib/demo";
import { dateKey, relativeDate } from "../../lib/metrics";

const MOBILE_VIEWPORTS = [320, 375, 430, 768, 1280] as const;

const CORE_ROUTES = [
  "/scm/",
  "/scm/admin/login",
  "/scm/demo/admin/dashboard",
  "/scm/demo/admin/students",
  "/scm/demo/admin/calendar",
  "/scm/demo/admin/ai/assistant",
  "/scm/demo/admin/ai/student-performance",
  "/scm/demo/admin/ai/communication",
  "/scm/demo/admin/subjects",
  "/scm/demo/staff/attendance?create=1",
  "/scm/demo/staff/psychology/dashboard",
  "/scm/demo/staff/psychology/assessment",
  "/scm/demo/staff/psychology/guidance",
  "/scm/demo/staff/psychology/stress",
] as const;

test.describe("Mobile navigation drawer & scroll locking", () => {
  test("locks background scroll, allows drawer scroll, traps focus, and closes via all triggers", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/admin/students");
    await page.waitForLoadState("networkidle");

    // Scroll page down first so scroll restoration is meaningfully tested
    await page.evaluate(() => window.scrollTo({ top: 320, behavior: "instant" }));
    const initialScrollY = await page.evaluate(() => window.scrollY);
    expect(initialScrollY).toBeGreaterThan(150);

    const openBtn = page.getByRole("button", { name: "Open navigation" });
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    const drawer = page.getByRole("dialog", { name: "Workspace navigation drawer" });
    await expect(drawer).toBeVisible();

    // Background workspace is inert while drawer is open
    await expect(page.locator(".workspace-right")).toHaveAttribute("inert", "");

    // HTML/body fixed-position scroll lock preserves visual offset via body.style.top
    const lockState = await page.evaluate(() => ({
      htmlOverflow: document.documentElement.style.overflow,
      bodyPosition: document.body.style.position,
      bodyTop: document.body.style.top,
      sideMenuOverflowY: getComputedStyle(document.querySelector(".side-menu")!).overflowY,
    }));
    expect(lockState.htmlOverflow).toBe("hidden");
    expect(lockState.bodyPosition).toBe("fixed");
    expect(lockState.bodyTop).toBe(`-${initialScrollY}px`);
    expect(lockState.sideMenuOverflowY).toBe("auto");

    // Attempt background wheel/scroll while drawer is open — page scroll must remain locked
    await page.mouse.wheel(0, 500);
    await page.evaluate(() => window.scrollTo(0, 0));
    const stillLockedTop = await page.evaluate(() => document.body.style.top);
    expect(stillLockedTop).toBe(`-${initialScrollY}px`);

    // Drawer width respects mobile proportion (~80–85% viewport, capped)
    const drawerBox = await drawer.boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(drawerBox!.width).toBeGreaterThanOrEqual(290);
    expect(drawerBox!.width).toBeLessThanOrEqual(330);

    // Independent drawer scrolling works without moving body lock top
    await page.evaluate(() => {
      const nav = document.querySelector(".side-menu") as HTMLElement | null;
      if (nav) nav.scrollTop = 80;
    });
    expect(await page.evaluate(() => document.body.style.top)).toBe(`-${initialScrollY}px`);

    // 1) Close via close button restores exact scroll position & focus
    await drawer.getByRole("button", { name: "Close navigation" }).click();
    await expect(drawer).not.toBeVisible();
    await expect(page.locator(".workspace-right")).not.toHaveAttribute("inert", "");
    expect(await page.evaluate(() => window.scrollY)).toBe(initialScrollY);
    await expect(openBtn).toBeFocused();

    // 2) Close via Escape key
    await openBtn.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).not.toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(initialScrollY);

    // 3) Close via backdrop click
    await openBtn.click();
    await expect(drawer).toBeVisible();
    await page.locator("button.mobile-scrim").click({ position: { x: 350, y: 300 }, force: true });
    await expect(drawer).not.toBeVisible();

    // 4) Close automatically on desktop viewport resize
    await openBtn.click();
    await expect(drawer).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole("button", { name: "Open navigation" })).not.toBeVisible();
    expect(await page.evaluate(() => document.body.style.position)).toBe("");

    // 5) Close automatically when selecting a navigation link
    await page.setViewportSize({ width: 375, height: 812 });
    await openBtn.click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/demo\/admin\/dashboard$/);
    await expect(drawer).not.toBeVisible();
  });
});

test.describe("Mobile notification preview", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 640 } });

  test("fits narrow screens and keeps inbox actions reachable on short screens", async ({ page }) => {
    const data = demoData();
    data.notifications = Array.from({ length: 5 }, (_, index) => ({
      id: `mobile-message-${index}`,
      title: `Update ${index + 1} ${"LongNotificationTitle".repeat(8)}`,
      body: "Review the latest schedule and share it with your class before the next session.",
      published_at: `2026-12-0${5 - index}`,
    }));
    await page.addInitScript(demo => {
      localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(demo));
    }, data);

    await page.goto("/scm/demo/staff/dashboard", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^Notifications/ }).tap();
    const preview = page.getByRole("dialog", { name: "Notifications preview" });
    await expect(preview).toBeInViewport({ ratio: 1 });
    const list = preview.locator(".notification-popover-list");
    expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);

    await page.setViewportSize({ width: 640, height: 300 });
    const markRead = preview.getByRole("button", { name: "Mark as read" });
    const inbox = preview.getByRole("link", { name: "Open inbox" });
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(markRead).toBeInViewport({ ratio: 1 });
    await expect(inbox).toBeInViewport({ ratio: 1 });
    expect(await list.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    })).toBeGreaterThan(0);
    await expect(preview.getByRole("link", { name: /^Update 5 / })).toBeInViewport();
    await markRead.tap();
    await expect(preview.getByText("All caught up")).toBeVisible();
    await inbox.tap();
    await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  });
});

test.describe("Mobile attendance editor", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 700 } });

  test("attendance ends at the current time and starts one class duration earlier", async ({ page }) => {
    const data = demoData();
    await page.addInitScript(demo => {
      localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(demo));
    }, { ...data, class_sessions: [] });

    await page.goto("/scm/demo/staff/attendance?create=1");
    const dialog = page.getByRole("dialog", { name: "Mark Attendance" });
    await expect(dialog).toBeVisible();
    const sheetMargins = await dialog.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return { left: bounds.left, right: window.innerWidth - bounds.right };
    });
    expect(sheetMargins.left).toBeGreaterThanOrEqual(0);
    expect(Math.abs(sheetMargins.left - sheetMargins.right)).toBeLessThanOrEqual(1);
    const times = dialog.locator('input[type="time"]');
    await expect(times).toHaveCount(2);
    const start = times.nth(0);
    const end = times.nth(1);
    const timeLayout = await dialog.locator(".attendance-time-fields").evaluate(container => {
      const fields = [...container.querySelectorAll(".attendance-time-field")];
      const inputs = fields.map(field => field.querySelector("input")!.getBoundingClientRect());
      const labels = fields.map(field => field.querySelector("span")!.getBoundingClientRect());
      return {
        sameRow: Math.abs(inputs[0].top - inputs[1].top) < 2,
        labelsAboveInputs: labels.every((label, index) => label.bottom < inputs[index].top),
        labelsAligned: labels.every((label, index) => Math.abs(label.left - inputs[index].left) < 2),
        fits: container.scrollWidth <= container.clientWidth + 1,
      };
    });
    expect(timeLayout).toEqual({ sameRow: true, labelsAboveInputs: true, labelsAligned: true, fits: true });
    const current = (await dialog.getByText(/^Current:/).textContent())?.match(/\d{2}:\d{2}/)?.[0];
    expect(current).toBeTruthy();
    await expect(end).toHaveValue(current!);
    const minutesBetween = (from: string, to: string) => {
      const [fromHour, fromMinute] = from.split(":").map(Number);
      const [toHour, toMinute] = to.split(":").map(Number);
      return (toHour * 60 + toMinute - fromHour * 60 - fromMinute + 1440) % 1440;
    };
    expect(minutesBetween(await start.inputValue(), await end.inputValue())).toBe(45);

    await dialog.getByRole("button", { name: "60m", exact: true }).click();
    expect(minutesBetween(await start.inputValue(), await end.inputValue())).toBe(60);
    await end.fill("14:00");
    await expect(start).toHaveValue("13:00");
    await start.fill("13:15");
    await expect(end).toHaveValue("14:00");
    await expect(dialog.locator('input[type="number"]').first()).toHaveValue("45");
  });

  test("expanded chapters stay readable and selectable by touch", async ({ page }) => {
    const data = demoData();
    const teacher = list(data, "staff")[0];
    const physics = list(data, "subjects").find(subject => subject.name === "Physics")!;
    const classEleven = list(data, "classes").find(row => row.name === "Class 11")!;
    const batch = list(data, "batches").find(row => row.class_id === classEleven.id)!;
    const assignment = list(data, "staff_assignments").find(row => row.staff_id === teacher.id)!;
    await page.addInitScript(demo => {
      localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(demo));
    }, {
      ...data,
      class_sessions: [],
      staff_assignments: [{ ...assignment, batch_id: batch.id, subject_id: physics.id }],
    });

    await page.goto("/scm/demo/staff/attendance?create=1");
    const dialog = page.getByRole("dialog", { name: "Mark Attendance" });
    const units = dialog.getByRole("checkbox", { name: "Units and Measurements" });
    await expect(units).toBeVisible();
    await dialog.getByRole("button", { name: "Expand All" }).tap();

    const topic = dialog.getByRole("checkbox", { name: "Errors and Significant Figures" });
    const subtopic = dialog.getByRole("checkbox", { name: "Absolute, relative, and percentage errors" });
    await subtopic.tap();
    await expect(subtopic).toBeChecked();
    await topic.tap();
    await expect(topic).toBeChecked();

    const laterChapter = dialog.getByRole("checkbox", { name: "Laws of Motion" });
    await laterChapter.tap();
    await expect(laterChapter).toBeChecked();

    await dialog.getByRole("button", { name: "Collapse All" }).tap();
    await expect(units).toBeVisible();
    await expect(topic).toHaveCount(0);

    await dialog.getByRole("textbox", { name: "Filter chapters or topics" }).fill("projectile");
    await expect(dialog.getByRole("checkbox", { name: "Vectors and Projectile Motion" })).toBeVisible();
    await dialog.getByRole("button", { name: "Collapse All" }).tap();
    await expect(dialog.getByRole("checkbox", { name: "Vectors and Projectile Motion" })).toHaveCount(0);

    await dialog.getByRole("textbox", { name: "Filter chapters or topics" }).fill("");
    const firstChapter = dialog.getByRole("button", { name: "Topics in Units and Measurements" });
    await expect(firstChapter).toHaveAttribute("aria-expanded", "true");
    await firstChapter.tap();
    await units.tap();
    await expect(firstChapter).toHaveAttribute("aria-expanded", "false");
    await page.evaluate(() => {
      const key = "study-case-manager-demo-v1";
      const demo = JSON.parse(localStorage.getItem(key)!);
      const chapter = demo.chapters.find((entry: { name: string }) => entry.name === "Units and Measurements");
      chapter.name = "Updated Units and Measurements";
      localStorage.setItem(key, JSON.stringify(demo));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    const updatedChapter = dialog.getByRole("button", { name: "Topics in Updated Units and Measurements" });
    await expect(updatedChapter).toHaveAttribute("aria-expanded", "false");
    await expect(dialog.getByRole("checkbox", { name: "Updated Units and Measurements" })).toBeChecked();
    await expect(topic).toHaveCount(0);
  });

  test("saved completed topics disappear and in-progress subtopics carry over", async ({ page }) => {
    const today = dateKey();
    const yesterday = relativeDate(today, -1);
    const data = demoData(today);
    const teacher = list(data, "staff")[0];
    const physics = list(data, "subjects").find(subject => subject.name === "Physics")!;
    const classEleven = list(data, "classes").find(row => row.name === "Class 11")!;
    const batch = list(data, "batches").find(row => row.class_id === classEleven.id)!;
    const assignment = list(data, "staff_assignments").find(row => row.staff_id === teacher.id)!;
    const topic = list(data, "topics").find(row => row.name === "Errors and Significant Figures")!;
    const [completed, unfinished] = list(data, "subtopics").filter(row => row.topic_id === topic.id);
    await page.addInitScript(demo => {
      const key = "study-case-manager-demo-v1";
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(demo));
    }, {
      ...data,
      class_sessions: [],
      session_topics: [],
      session_subtopics: [],
      topic_progress: [],
      staff_assignments: [{ ...assignment, batch_id: batch.id, subject_id: physics.id }],
    });

    const url = "/scm/demo/staff/attendance?create=1";
    await page.goto(url);
    const dialog = page.getByRole("dialog", { name: "Mark Attendance" });
    await dialog.locator('input[type="date"]').fill(yesterday);
    await dialog.getByRole("button", { name: "Expand All" }).click();
    await dialog.getByRole("checkbox", { name: String(completed.name), exact: true }).click();
    await dialog.getByRole("button", { name: `In Progress: ${unfinished.name}`, exact: true }).click();
    await dialog.getByLabel("Class Type").selectOption("lecture");
    await dialog.getByText("Mark all present", { exact: true }).click();
    await dialog.getByRole("button", { name: "Save Attendance", exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto(url);
    await expect(dialog.locator('input[type="date"]')).toHaveValue(today);
    await dialog.getByRole("button", { name: "Expand All" }).click();
    await expect(dialog.getByRole("checkbox", { name: String(completed.name), exact: true })).toHaveCount(0);
    const carriedOver = dialog.getByRole("checkbox", { name: String(unfinished.name) });
    await expect(carriedOver).toContainText("In progress earlier");
    await expect(carriedOver).not.toBeChecked();
  });

  test("assignment dropdown fits the form with empty and long selections", async ({ page }) => {
    const data = demoData();
    const title = "Review " + "UninterruptedAssignmentReference".repeat(5);
    const dueOn = relativeDate(dateKey(), 7);
    await page.addInitScript(demo => {
      localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(demo));
    }, {
      ...data,
      assignments: list(data, "assignments").map(assignment => ({ ...assignment, title, due_on: dueOn })),
      assignment_submissions: [],
    });

    await page.goto("/scm/demo/staff/attendance?create=1");
    const dialog = page.getByRole("dialog", { name: "Mark Attendance" });
    const assignment = dialog.getByRole("combobox", { name: "Assignment given" });
    const panel = dialog.locator(".attendance-assignment-card");
    const firstStudent = dialog.locator(".attendance-roster-row").first();
    const expectNoOverflow = async () => {
      const bounds = await assignment.evaluate(element => {
        const select = element.getBoundingClientRect();
        const panel = element.closest(".attendance-assignment-card")!.getBoundingClientRect();
        const modalBody = element.closest(".modal-body")!;
        return {
          selectFits: select.left >= panel.left && select.right <= panel.right,
          modalOverflow: modalBody.scrollWidth - modalBody.clientWidth,
        };
      });
      expect(bounds).toEqual({ selectFits: true, modalOverflow: 0 });
    };

    await expect(assignment.locator("option:checked")).toHaveText("No assignment selected");
    await expect(firstStudent.getByRole("button", { name: "Locked" })).toBeDisabled();
    await expectNoOverflow();

    await assignment.selectOption({ index: 1 });
    await expect(panel.getByText(title, { exact: true })).toBeVisible();
    await expect(firstStudent.getByTitle("Click to mark Submitted")).toBeEnabled();
    await expectNoOverflow();
  });

  test("submission marks survive repeated taps, refresh, and attendance save", async ({ page }) => {
    const today = dateKey();
    const demo = demoData(today);
    const allocation = list(demo, "staff_assignments")[0];
    const assignment = list(demo, "assignments").find(row => row.staff_assignment_id === allocation.id)!;
    const otherAssignment = { ...assignment, id: "00000000-0000-4000-8000-000000006999", title: "Second assignment" };
    const session = list(demo, "class_sessions").find(row => row.date === today && row.staff_assignment_id === allocation.id)!;
    const [student, gradedStudent] = list(demo, "students").filter(row => row.batch_id === allocation.batch_id);
    await page.addInitScript(data => {
      localStorage.setItem("study-case-manager-demo-v1", JSON.stringify(data));
    }, {
      ...demo,
      staff_assignments: [allocation],
      class_sessions: [{ ...session, request_id: session.id }],
      assignments: [assignment, otherAssignment],
      assignment_submissions: [
        { id: "pending", assignment_id: assignment.id, student_id: student.id, status: "not_submitted" },
        { id: "graded", assignment_id: assignment.id, student_id: gradedStudent.id, status: "evaluated", marks: 18, feedback: "Good work" },
      ],
    });

    await page.goto("/scm/demo/staff/attendance?create=1");
    const dialog = page.getByRole("dialog", { name: "Mark Attendance" });
    const picker = dialog.getByRole("combobox", { name: "Assignment given" });
    const studentRow = dialog.locator(".attendance-roster-row").filter({ hasText: String(student.admission_number) });
    const gradedRow = dialog.locator(".attendance-roster-row").filter({ hasText: String(gradedStudent.admission_number) });
    await expect(picker).toHaveValue("");
    await expect(studentRow.getByLabel("Submitted 0 of 2 assignments", { exact: true })).toBeVisible();
    await expect(gradedRow.getByLabel("Submitted 1 of 2 assignments", { exact: true })).toBeVisible();
    await expect(studentRow.getByRole("button", { name: "Locked" })).toBeDisabled();
    await picker.selectOption(assignment.id);
    const notSubmitted = studentRow.getByRole("button", { name: "Not Submitted", exact: true });
    const submitted = studentRow.getByRole("button", { name: "Submitted", exact: true });
    await notSubmitted.tap();
    await submitted.tap();
    await expect(submitted).toBeVisible();
    await picker.selectOption("");
    await expect(studentRow.getByLabel("Submitted 1 of 2 assignments", { exact: true })).toBeVisible();
    await expect(studentRow.getByRole("button", { name: "Locked" })).toBeDisabled();
    await picker.selectOption(assignment.id);

    await picker.selectOption(otherAssignment.id);
    await expect(notSubmitted).toBeVisible();
    await picker.selectOption(assignment.id);
    await expect(submitted).toBeVisible();

    await page.evaluate(studentId => {
      const key = "study-case-manager-demo-v1";
      const data = JSON.parse(localStorage.getItem(key)!);
      const row = data.students.find((entry: { id: string }) => entry.id === studentId);
      row.name = "Refreshed student";
      localStorage.setItem(key, JSON.stringify(data));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    }, student.id);
    await expect(studentRow.getByText("Refreshed student", { exact: true })).toBeVisible();
    await expect(submitted).toBeVisible();
    await studentRow.getByRole("button", { name: "Undo submission for Refreshed student" }).tap();
    await expect(notSubmitted).toBeVisible();
    await notSubmitted.tap();

    await dialog.getByLabel("Class Type").selectOption("lecture");
    await dialog.getByRole("button", { name: "Mark all present" }).tap();
    await dialog.getByRole("button", { name: "Save Attendance" }).tap();
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(({ studentId, gradedId, sessionId, assignmentId }) => {
      const data = JSON.parse(localStorage.getItem("study-case-manager-demo-v1")!);
      return {
        sessions: data.class_sessions.length,
        attendance: data.attendance_records.find((row: { session_id: string; student_id: string }) =>
          row.session_id !== sessionId && row.student_id === studentId && data.class_sessions.some((s: {id:string}) => s.id === row.session_id)),
        submission: data.assignment_submissions.find((row: { assignment_id: string; student_id: string }) =>
          row.assignment_id === assignmentId && row.student_id === studentId),
        graded: data.assignment_submissions.find((row: { assignment_id: string; student_id: string }) =>
          row.assignment_id === assignmentId && row.student_id === gradedId),
      };
    }, { studentId: student.id, gradedId: gradedStudent.id, sessionId: session.id, assignmentId: assignment.id });
    expect(saved.sessions).toBe(2);
    expect(saved.attendance).toMatchObject({ status: "present", assignment_submitted: true });
    expect(saved.submission).toMatchObject({ status: "submitted" });
    expect(saved.graded).toMatchObject({ status: "evaluated", marks: 18, feedback: "Good work" });
  });
});

test.describe("Responsive overflow & component adaptations", () => {
  for (const width of MOBILE_VIEWPORTS) {
    test(`zero unintended horizontal page overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      for (const route of CORE_ROUTES) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(metrics.scrollWidth, `${route} at ${width}px`).toBeLessThanOrEqual(metrics.clientWidth);
      }
    });
  }

  test("RecordTable switches to mobile card view below 720px and keeps desktop table above 720px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/admin/students");
    await expect(page.locator(".record-cards .record-card").first()).toBeVisible();
    await expect(page.locator(".table-scroll").first()).not.toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator(".table-scroll table").first()).toBeVisible();
    await expect(page.locator(".record-cards").first()).not.toBeVisible();
  });

  test("Attendance modal uses stacked student cards on mobile and locks scroll", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/staff/attendance?create=1");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Mark Attendance" })).toBeVisible();
    await expect(dialog.locator(".attendance-roster-row").first()).toBeVisible();
    expect(await page.evaluate(() => document.body.style.position)).toBe("fixed");

    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog).not.toBeVisible();
    expect(await page.evaluate(() => document.body.style.position)).toBe("");
  });

  test("Academic calendar shows compact mobile agenda list on 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/admin/calendar");
    await expect(page.locator(".mobile-agenda-panel")).toBeVisible();
    await expect(page.locator(".mobile-agenda-item").first()).toBeVisible();
  });

  test("AI Assistant collapses conversation history into toggleable drawer on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/admin/ai/assistant");
    const toggle = page.getByRole("button", { name: /^Conversations/ });
    await expect(toggle).toBeVisible();
    await expect(page.locator(".chat-history")).not.toBeVisible();
    await toggle.click();
    await expect(page.locator(".chat-history.chat-history-open")).toBeVisible();
  });

  test("Psychologist assessment sections render stacked with no overflow at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/scm/demo/staff/psychology/assessment");
    await expect(page.getByRole("heading", { name: "Psychological Assessment" })).toBeVisible();
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  });
});
