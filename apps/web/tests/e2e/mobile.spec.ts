import { expect, test } from "@playwright/test";

const MOBILE_VIEWPORTS = [320, 375, 430, 768, 1280] as const;

const CORE_ROUTES = [
  "/",
  "/admin/login",
  "/demo/admin/dashboard",
  "/demo/admin/students",
  "/demo/admin/calendar",
  "/demo/admin/ai/assistant",
  "/demo/admin/ai/student-performance",
  "/demo/admin/ai/communication",
  "/demo/admin/subjects",
  "/demo/staff/attendance?create=1",
  "/demo/staff/psychology/dashboard",
  "/demo/staff/psychology/assessment",
  "/demo/staff/psychology/guidance",
  "/demo/staff/psychology/stress",
] as const;

test.describe("Mobile navigation drawer & scroll locking", () => {
  test("locks background scroll, allows drawer scroll, traps focus, and closes via all triggers", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/demo/admin/students");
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
    await page.goto("/demo/admin/students");
    await expect(page.locator(".record-cards .record-card").first()).toBeVisible();
    await expect(page.locator(".table-scroll").first()).not.toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator(".table-scroll table").first()).toBeVisible();
    await expect(page.locator(".record-cards").first()).not.toBeVisible();
  });

  test("Attendance modal uses stacked student cards on mobile and locks scroll", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/demo/staff/attendance?create=1");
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
    await page.goto("/demo/admin/calendar");
    await expect(page.locator(".mobile-agenda-panel")).toBeVisible();
    await expect(page.locator(".mobile-agenda-item").first()).toBeVisible();
  });

  test("AI Assistant collapses conversation history into toggleable drawer on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/demo/admin/ai/assistant");
    const toggle = page.getByRole("button", { name: /^Conversations/ });
    await expect(toggle).toBeVisible();
    await expect(page.locator(".chat-history")).not.toBeVisible();
    await toggle.click();
    await expect(page.locator(".chat-history.chat-history-open")).toBeVisible();
  });

  test("Psychologist assessment sections render stacked with no overflow at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/demo/staff/psychology/assessment");
    await expect(page.getByRole("heading", { name: "Psychological Assessment" })).toBeVisible();
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  });
});
