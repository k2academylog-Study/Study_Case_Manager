import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // An isolated lifecycle fixture: no real worker, records, or authentication.
  await page.addInitScript(() => {
    const container = new EventTarget();
    const updated = sessionStorage.getItem("update-fixture-applied") === "yes";
    sessionStorage.setItem("update-fixture-loads", String(Number(sessionStorage.getItem("update-fixture-loads") || 0) + 1));
    const controller = Object.assign(new EventTarget(), { state: "activated" });
    const worker = Object.assign(new EventTarget(), {
      state: "installed",
      postMessage: (message: { type: string }) => {
        if (message.type !== "SCM_SKIP_WAITING") return;
        sessionStorage.setItem("update-fixture-requests", String(Number(sessionStorage.getItem("update-fixture-requests") || 0) + 1));
        setTimeout(() => {
          sessionStorage.setItem("update-fixture-applied", "yes");
          registration.waiting = null;
          Object.assign(container, { controller: worker });
          container.dispatchEvent(new Event("controllerchange"));
          worker.state = "activated"; worker.dispatchEvent(new Event("statechange"));
        }, 700);
      },
    });
    const registration = Object.assign(new EventTarget(), { waiting: updated ? null : worker, installing: null, update: async () => {} });
    Object.assign(container, { controller, register: async () => registration });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  });
});

test("accepted update gives instant feedback, reloads once and clears the banner", async ({ page }) => {
  await page.goto("/scm/admin/login");
  // Disabled validation buttons do not represent an in-flight write.
  await page.evaluate(() => { const form = document.createElement("form"); form.innerHTML = '<button disabled>Incomplete form</button>'; document.body.append(form); });
  const update = page.getByRole("button", { name: "Update now", exact: true });
  await expect(update).toBeEnabled();
  const url = page.url();
  const loads = await page.evaluate(() => Number(sessionStorage.getItem("update-fixture-loads")));
  await update.click();
  await expect(page.getByRole("button", { name: "Updating...", exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem("update-fixture-loads")))).toBe(loads + 1);
  await expect(page.locator(".scm-update")).toHaveCount(0);
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => sessionStorage.getItem("update-fixture-requests"))).toBe("1");
});

test("cancelling an update preserves unsaved form input", async ({ page }) => {
  await page.goto("/scm/admin/login");
  await page.evaluate(() => { const form = document.createElement("form"); form.innerHTML = '<label>Update test note<input name="note"></label>'; document.body.append(form); });
  await page.getByLabel("Update test note").fill("Keep this unsaved note");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Update now", exact: true }).click();
  await expect(page.getByLabel("Update test note")).toHaveValue("Keep this unsaved note");
  await expect(page.getByRole("button", { name: "Update now", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => sessionStorage.getItem("update-fixture-requests"))).toBeNull();
});
