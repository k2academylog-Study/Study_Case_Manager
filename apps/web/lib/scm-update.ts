export type ScmUpdateState = { available: boolean; applying: boolean; busy: boolean; error: string };

/** Coordinates activation and one reload without interrupting an in-flight save. */
export function createScmUpdater(
  workers: ServiceWorkerContainer,
  pendingWrites: () => number,
  changed: (state: ScmUpdateState) => void,
  reload: () => void,
) {
  let registration: ServiceWorkerRegistration | undefined;
  let controller = workers.controller;
  let waiting: ServiceWorker | null = null;
  let target: ServiceWorker | null = null;
  let ready = false, applying = false, reloading = false, disposed = false;
  let error = "";
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  const watched = new Map<ServiceWorker, () => void>();
  const emit = () => {
    if (!disposed) changed({ available: Boolean(waiting || ready), applying, busy: pendingWrites() > 0, error });
  };
  const clearTimers = () => {
    clearTimeout(timeout); timeout = undefined;
    clearInterval(poll); poll = undefined;
  };
  const syncReady = () => {
    if (target?.state === "activated" || (target && workers.controller === target) || workers.controller !== controller) {
      ready = true;
    }
  };
  const finish = () => {
    if (!applying || !ready || reloading || disposed || pendingWrites() > 0) return;
    reloading = true; waiting = null; ready = false; applying = false; error = "";
    clearTimers(); emit(); reload();
  };
  const watch = (worker: ServiceWorker) => {
    if (watched.has(worker)) return;
    const stateChanged = () => {
      if (disposed || reloading) return;
      if (worker.state === "installed" && workers.controller && worker !== workers.controller) {
        waiting = worker; error = "";
      } else if (worker.state === "activating" && (worker === waiting || worker === target)) {
        target = worker;
        if (workers.controller === worker) ready = true;
      } else if (worker.state === "activated") {
        if (worker === waiting) { waiting = null; ready = true; }
        if (worker === target) ready = true;
      } else if (worker.state === "redundant") {
        if (waiting === worker) waiting = null;
        if (target === worker && applying && !ready) {
          applying = false; clearTimers(); error = "The update was replaced. Check for the latest version and try again.";
        }
      }
      finish(); emit();
    };
    watched.set(worker, stateChanged);
    worker.addEventListener("statechange", stateChanged);
    stateChanged();
  };
  const onController = () => {
    if (disposed || reloading) return;
    const next = workers.controller;
    if (!next || next === controller) return;
    const hadController = Boolean(controller);
    controller = next;
    // First installation is not an update to the already-open application.
    if (!hadController && !applying) return;
    waiting = null; ready = true; error = "";
    finish(); emit();
  };
  workers.addEventListener("controllerchange", onController);
  const discover = () => {
    if (registration?.waiting) watch(registration.waiting);
    if (registration?.installing) watch(registration.installing);
    if (registration?.active && registration.active.state === "activating") watch(registration.active);
  };
  return {
    attach(value: ServiceWorkerRegistration) {
      if (disposed) return;
      registration?.removeEventListener("updatefound", discover);
      registration = value;
      value.addEventListener("updatefound", discover);
      discover(); emit();
    },
    checkBusy() { finish(); emit(); },
    request() {
      if (disposed || applying || reloading || pendingWrites() > 0) return;
      discover();
      if (!waiting && !ready) {
        error = ""; emit();
        void registration?.update().catch(() => {});
        return;
      }
      applying = true; error = ""; target = waiting;
      syncReady();
      emit();
      if (ready) { finish(); return; }
      poll = setInterval(() => {
        syncReady();
        if (ready) finish();
      }, 120);
      // Show a retry rather than leaving an unresponsive button indefinitely.
      timeout = setTimeout(() => {
        syncReady();
        if (ready) { finish(); emit(); return; }
        clearTimers();
        applying = false;
        error = "The update is taking longer than expected. Please retry.";
        emit();
      }, 8000);
      try { target?.postMessage({ type: "SCM_SKIP_WAITING" }); }
      catch { clearTimers(); applying = false; error = "Unable to apply the update. Please retry."; emit(); }
    },
    dispose() {
      disposed = true; clearTimers();
      workers.removeEventListener("controllerchange", onController);
      registration?.removeEventListener("updatefound", discover);
      for (const [worker, handler] of watched) worker.removeEventListener("statechange", handler);
    },
  };
}
