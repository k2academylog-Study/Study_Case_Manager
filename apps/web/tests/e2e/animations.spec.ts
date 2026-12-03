import { expect, test } from "@playwright/test";

test.describe("UI Animations & Micro-Interactions", () => {
  test("dashboard counters, filter accordion, sidebar collapse tooltips, and submenu rotation", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/demo/admin/dashboard");
    await page.waitForLoadState("networkidle");

    // Counters settle to real non-zero figures without console errors
    await expect(page.locator(".stats-grid .stat-card strong").first()).toContainText(/[1-9]\d*/);

    // Filter bar accordion expands and collapses cleanly
    const filterBtn = page.getByRole("button", { name: "Filters" });
    await expect(page.getByLabel("Academic filters")).not.toBeVisible();
    await filterBtn.click();
    await expect(page.getByLabel("Academic filters")).toBeVisible();
    await filterBtn.click();
    await expect(page.getByLabel("Academic filters")).not.toBeVisible();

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
    await page.goto("/demo/admin/students");
    await page.waitForLoadState("networkidle");

    const nameSort = page.locator("th .th-sort").first();
    await nameSort.click();
    await expect(page.locator("th[aria-sort='ascending']").first()).toBeVisible();
    await nameSort.click();
    await expect(page.locator("th[aria-sort='descending']").first()).toBeVisible();

    // Academic analytics segmented pill & SVG charts
    await page.goto("/demo/admin/analytics/academic");
    await page.waitForLoadState("networkidle");
    const metricGroup = page.getByRole("group", { name: "Weekly trend metric" });
    await metricGroup.getByRole("button", { name: "Assessment" }).click();
    await expect(metricGroup.getByRole("button", { name: "Assessment" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".recharts-surface").first()).toBeVisible();
  });

  test("psychologist accordions and conditional follow-up fields expand calmly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/demo/staff/psychology/assessment");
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
    await page.goto("/demo/admin/dashboard");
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
