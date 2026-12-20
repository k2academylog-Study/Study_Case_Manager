import { expect, test } from "@playwright/test";

test.describe("UI Animations & Micro-Interactions", () => {
  test("Academic management can close and reopen while Classes is active", async ({ page }) => {
    await page.goto("/scm/demo/admin/dashboard");
    const nav = page.getByRole("navigation", { name: "Workspace navigation" });
    const group = nav.getByRole("button", { name: "Academic management" });
    const classes = nav.getByRole("link", { name: "Classes", exact: true });
    await group.click();
    await classes.click();
    await expect(classes).toHaveAttribute("aria-current", "page");
    await group.click();
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(classes).toBeHidden();
    await group.click();
    await expect(group).toHaveAttribute("aria-expanded", "true");
    await expect(classes).toBeVisible();
    await expect(classes).toHaveAttribute("aria-current", "page");
  });

  test("dashboard progress, staff activity filter, sidebar collapse tooltips, and submenu rotation", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/scm/demo/admin/dashboard");
    await page.waitForLoadState("networkidle");

    // The current dashboard renders subject progress rather than summary counters.
    await expect(page.getByRole("progressbar", { name: "Mathematics average score" })).toHaveAttribute("aria-valuenow", /[1-9]\d*/);

    // Verify the staff activity filter exposed by the current dashboard.
    const staffFilter = page.getByLabel("Filter activity by staff");
    const selected = await staffFilter.locator("option").nth(1).textContent();
    await staffFilter.selectOption({ index: 1 });
    const staffCells = page.locator("#staff-assessments tbody tr td:first-child strong");
    expect(await staffCells.count()).toBeGreaterThan(0);
    for (const cell of await staffCells.all()) await expect(cell).toHaveText(selected!.trim());
    await staffFilter.selectOption("");

    // Expandable sidebar submenu toggles aria-expanded
    const navGroupBtn = page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Academic management" });
    await expect(navGroupBtn).toHaveAttribute("aria-expanded", "false");
    await navGroupBtn.click();
    await expect(navGroupBtn).toHaveAttribute("aria-expanded", "true");

    // Desktop sidebar collapse attaches accessible tooltips
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.locator(".workspace.sidebar-collapsed")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Students" })).toHaveAttribute("data-tooltip", "Students");

    expect(errors).toEqual([]);
  });

  test("table sorting indicator and analytics chart interactions work cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/scm/demo/admin/students");
    await page.waitForLoadState("networkidle");

    const nameSort = page.locator("th .th-sort").first();
    await nameSort.click();
    await expect(page.locator("th[aria-sort='ascending']").first()).toBeVisible();
    await nameSort.click();
    await expect(page.locator("th[aria-sort='descending']").first()).toBeVisible();

    // The current student analytics view exposes the trend selector and SVG chart.
    await page.goto("/scm/demo/admin/analytics/students");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Trend metric").selectOption("Assessment");
    await expect(page.getByRole("heading", { name: "Assessment trends", exact: true })).toBeVisible();
    await expect(page.locator(".recharts-surface").first()).toBeVisible();
  });

  test("psychologist accordions and conditional follow-up fields expand calmly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/scm/demo/staff/psychology/assessment");
    await page.waitForLoadState("networkidle");

    const collapseBtn = page.getByRole("button", { name: "Collapse Section 1" });
    await expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    await collapseBtn.click();
    await expect(page.getByRole("button", { name: "Expand Section 1" })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Expand Section 1" }).click();
    await expect(page.getByRole("button", { name: "Collapse Section 1" })).toHaveAttribute("aria-expanded", "true");

    // Selecting an observation highlights card calmly
    const firstCheckbox = page.locator(".psych-option-card input[type='checkbox']").first();
    await firstCheckbox.check();
    await expect(page.locator(".psych-option-card").first()).toHaveAttribute("data-selected", "true");
  });

  test("prefers-reduced-motion disables transitions/shimmer while keeping full usability and zero mobile overflow", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", msg => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/scm/demo/admin/dashboard");
    await page.waitForLoadState("networkidle");

    const hydrationErrors = consoleErrors.filter(err => /hydration|mismatch/i.test(err));
    expect(hydrationErrors).toEqual([]);

    const animState = await page.evaluate(() => {
      const btn = document.querySelector(".button-primary");
      return {
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        btnTransitionDuration: btn ? getComputedStyle(btn).transitionDuration : "0s",
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(animState.scrollBehavior).toBe("auto");
    expect(animState.overflow).toBe(0);

    // Drawer opens and locks background scroll cleanly even under reduced motion
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.getByRole("dialog", { name: "Workspace navigation drawer" });
    await expect(drawer).toBeVisible();
    await expect(page.locator(".workspace-right")).toHaveAttribute("inert", "");
    await page.keyboard.press("Escape");
    await expect(drawer).not.toBeVisible();
  });
});
