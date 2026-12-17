import { afterEach, describe, expect, it, vi } from "vitest";
import { createScmUpdater, type ScmUpdateState } from "../../lib/scm-update";

class Worker extends EventTarget {
  state: ServiceWorkerState = "installed";
  postMessage = vi.fn();
  transition(state: ServiceWorkerState) { this.state = state; this.dispatchEvent(new Event("statechange")); }
}
function setup(firstInstall = false) {
  const worker = new Worker();
  const workers = Object.assign(new EventTarget(), { controller: firstInstall ? null : new Worker() });
  const registration = Object.assign(new EventTarget(), { waiting: worker as Worker | null, installing: null as Worker | null, update: vi.fn(async () => {}) });
  const reload = vi.fn();
  let pending = 0;
  let state: ScmUpdateState;
  const updater = createScmUpdater(workers as unknown as ServiceWorkerContainer, () => pending, value => { state = value; }, reload);
  updater.attach(registration as unknown as ServiceWorkerRegistration);
  return { worker, workers, registration, reload, updater, state: () => state!, saving(value: number) { pending = value; updater.checkBusy(); }, claim() { workers.controller = worker; registration.waiting = null; workers.dispatchEvent(new Event("controllerchange")); } };
}
afterEach(() => vi.useRealTimers());

describe("SCM update handoff", () => {
  it("shows immediate progress and reloads exactly once when the worker takes control", () => {
    const f = setup();
    expect(f.state().available).toBe(true);
    f.updater.request(); f.updater.request();
    expect(f.worker.postMessage).toHaveBeenCalledTimes(1);
    expect(f.state().applying).toBe(true);
    f.claim(); f.worker.transition("activated"); f.claim();
    expect(f.reload).toHaveBeenCalledTimes(1);
    expect(f.state()).toEqual({ available: false, applying: false, busy: false, error: "" });
    f.updater.dispose();
  });
  it("waits for a real save, then resumes the accepted update automatically", () => {
    const f = setup();
    f.saving(1); f.updater.request();
    expect(f.worker.postMessage).not.toHaveBeenCalled();
    f.saving(0); f.updater.request(); f.saving(1); f.claim();
    expect(f.reload).not.toHaveBeenCalled();
    expect(f.state().applying).toBe(true);
    f.saving(0);
    expect(f.reload).toHaveBeenCalledOnce();
    f.updater.dispose();
  });
  it("handles activation even if the controllerchange event is missed", () => {
    const f = setup();
    f.updater.request(); f.worker.transition("activated");
    expect(f.reload).toHaveBeenCalledOnce();
    expect(f.state().available).toBe(false);
    f.updater.dispose();
  });
  it("does not reload a first installation or an update accepted in another tab", () => {
    const first = setup(true); first.claim(); first.worker.transition("activated");
    expect(first.reload).not.toHaveBeenCalled(); expect(first.state().available).toBe(false);
    first.updater.dispose();
    const other = setup(); other.claim();
    expect(other.reload).not.toHaveBeenCalled(); expect(other.state().available).toBe(true);
    other.updater.request(); expect(other.reload).toHaveBeenCalledOnce();
    other.updater.dispose();
  });
  it("offers retry after a stalled update and clears the timer after success", () => {
    vi.useFakeTimers();
    const f = setup(); f.updater.request(); vi.advanceTimersByTime(8000);
    expect(f.state().applying).toBe(false); expect(f.state().error).toContain("retry");
    expect(f.reload).not.toHaveBeenCalled();
    f.updater.request(); f.claim(); vi.advanceTimersByTime(20000);
    expect(f.reload).toHaveBeenCalledOnce(); expect(f.state().error).toBe("");
    f.updater.dispose();
  });
  it("removes stale waiting workers and discovers replacements", () => {
    const f = setup(); f.worker.transition("redundant");
    expect(f.state().available).toBe(false);
    const replacement = new Worker(); replacement.state = "installing";
    f.registration.waiting = null; f.registration.installing = replacement;
    f.registration.dispatchEvent(new Event("updatefound"));
    replacement.transition("installed");
    f.updater.request();
    expect(replacement.postMessage).toHaveBeenCalledWith({ type: "SCM_SKIP_WAITING" });
    f.updater.dispose();
  });
  it("detects missed activation events within 120ms without waiting for the 8s fallback", () => {
    vi.useFakeTimers(); const f = setup(); f.updater.request();
    f.worker.state = "activated";
    vi.advanceTimersByTime(120);
    expect(f.reload).toHaveBeenCalledOnce();
    expect(f.state()).toEqual({ available: false, applying: false, busy: false, error: "" });
    f.updater.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
  it("cleans up listeners and timers when the component unmounts", () => {
    vi.useFakeTimers(); const f = setup(); f.updater.request(); f.updater.dispose();
    f.claim(); f.worker.transition("activated"); vi.advanceTimersByTime(20000);
    expect(f.reload).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
});
