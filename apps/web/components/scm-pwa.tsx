"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { Download, RefreshCw, X } from "lucide-react";
import { getScmPendingWrites } from "@/lib/scm-browser";
import { createScmUpdater, type ScmUpdateState } from "@/lib/scm-update";
import { SCM_SCOPE } from "@/lib/scm-path";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
export function ScmPwa() {
  const pathname = usePathname();
  const [install, setInstall] = useState<InstallEvent | null>(null), [installed, setInstalled] = useState(false);
  const [manual, setManual] = useState(false), [instructions, setInstructions] = useState(false), [ios, setIos] = useState(false);
  const [update, setUpdate] = useState<ScmUpdateState>({ available: false, applying: false, busy: false, error: "" });
  const updater = useRef<ReturnType<typeof createScmUpdater> | null>(null);
  const [offline, setOffline] = useState(false);
  const dirty = useRef(false);
  useEffect(() => { dirty.current = false; }, [pathname]);
  useEffect(() => {
    if (!window.location.pathname.startsWith(SCM_SCOPE) || !("serviceWorker" in navigator) || !window.isSecureContext) return;
    let alive = true, registration: ServiceWorkerRegistration | undefined;
    const updates = createScmUpdater(
      navigator.serviceWorker,
      getScmPendingWrites,
      setUpdate,
      () => {
        // Commit the dismissed banner synchronously before reloading so it vanishes at once.
        try { flushSync(() => setUpdate({ available: false, applying: false, busy: false, error: "" })); } catch {}
        window.location.reload();
      },
    );
    updater.current = updates;
    const standalone = window.matchMedia("(display-mode: standalone)");
    const runningStandalone = () => standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    const checkMode = () => setInstalled(runningStandalone());
    checkMode(); standalone.addEventListener("change", checkMode);
    const connection = () => setOffline(!navigator.onLine);
    connection(); window.addEventListener("online", connection); window.addEventListener("offline", connection);
    const restored = (event: PageTransitionEvent) => { if (event.persisted) { if (!navigator.onLine) setOffline(true); else window.location.reload(); } };
    window.addEventListener("pageshow", restored);
    const onInstall = (event: Event) => { event.preventDefault(); setInstall(event as InstallEvent); setInstalled(runningStandalone()); };
    const onInstalled = () => { setInstalled(true); setInstall(null); setInstructions(false); };
    const onEdit = (event: Event) => { if ((event.target as Element)?.closest?.("form,dialog,[role=dialog]")) dirty.current = true; };
    const onSubmit = () => { dirty.current = false; };
    const checkBusy = () => updates.checkBusy();
    const external = (event: MouseEvent) => {
      if (!runningStandalone()) return;
      const link = (event.target as Element)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (["https:", "http:"].includes(url.protocol) && (url.origin !== location.origin || !url.pathname.startsWith(SCM_SCOPE))) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
    };
    window.addEventListener("beforeinstallprompt", onInstall); window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("scm:pending-writes", checkBusy); document.addEventListener("input", onEdit, true); document.addEventListener("change", onEdit, true); document.addEventListener("submit", onSubmit, true); document.addEventListener("click", external, true);
    const interval = window.setInterval(checkBusy, 500);
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    setIos(apple);
    navigator.serviceWorker.register("/scm/sw.js", { scope: SCM_SCOPE, updateViaCache: "none" }).then(value => {
      registration = value;
      if (!alive) return;
      setManual(apple || /Chrome|Chromium|Edg|Android/.test(navigator.userAgent));
      updates.attach(value);
    }).catch(() => { /* A registration failure leaves the online SCM unchanged. */ });
    let checking = false;
    const checkUpdates = () => {
      if (!checking && navigator.onLine && document.visibilityState === "visible" && registration) {
        checking = true; void registration.update().catch(() => {}).finally(() => { checking = false; });
      }
    };
    const updateInterval = window.setInterval(checkUpdates, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", checkUpdates);
    window.addEventListener("focus", checkUpdates); window.addEventListener("online", checkUpdates);
    return () => {
      alive = false; updates.dispose(); updater.current = null; clearInterval(interval); clearInterval(updateInterval);
      window.removeEventListener("focus", checkUpdates); window.removeEventListener("online", checkUpdates);
      window.removeEventListener("online", connection); window.removeEventListener("offline", connection); window.removeEventListener("pageshow", restored);
      standalone.removeEventListener("change", checkMode); window.removeEventListener("beforeinstallprompt", onInstall); window.removeEventListener("appinstalled", onInstalled); window.removeEventListener("scm:pending-writes", checkBusy);
      document.removeEventListener("input", onEdit, true); document.removeEventListener("change", onEdit, true); document.removeEventListener("submit", onSubmit, true); document.removeEventListener("click", external, true); document.removeEventListener("visibilitychange", checkUpdates);
    };
  }, []);
  useEffect(() => {
    const content = document.getElementById("scm-app-content");
    if (content) { content.hidden = offline; content.inert = offline; }
    return () => { if (content) { content.hidden = false; content.inert = false; } };
  }, [offline]);
  async function installApp() {
    if (!install) { setInstructions(true); return; }
    try {
      await install.prompt(); const choice = await install.userChoice; setInstall(null);
      if (choice.outcome === "accepted") setInstalled(true);
    } catch { setInstall(null); setInstructions(true); }
  }
  function updateApp() {
    if (update.applying || !navigator.onLine || getScmPendingWrites() > 0) return;
    if (dirty.current && !window.confirm("Save your changes before updating. Reload now to apply the SCM update?")) return;
    updater.current?.request();
  }
  return <div className="scm-pwa-tools" aria-label="SCM application controls">
    {offline && <section className="scm-offline" role="alert"><div><img src="/scm/icons/k2-icon-192.png" alt="Study Case Manager" /><span>STUDY CASE MANAGER</span><h1>Let’s reconnect.</h1><p>Study Case Manager requires an internet connection to securely access academic records and AI-powered services.</p><button type="button" onClick={async () => { try { const response = await fetch("/scm/manifest.webmanifest", { cache: "no-store" }); if (response.ok) setOffline(false); } catch {} }}>Retry Connection</button></div></section>}
    {(update.available || update.applying || update.error) && <div className="scm-update" role="status" aria-live="polite"><strong>{update.applying ? "Updating SCM..." : "A new SCM version is ready."}</strong><span>{update.error || (update.busy ? "Finishing your current save before updating." : update.applying ? "Applying the update. This page will refresh automatically." : "Update when your work is saved.")}</span><button type="button" disabled={update.busy || update.applying || offline} onClick={updateApp}><RefreshCw size={15} className={update.applying ? "scm-update-spinner" : undefined} />{update.applying ? "Updating..." : update.error ? "Retry update" : "Update now"}</button></div>}
    {!installed && (install || manual) && <button type="button" className="scm-install" onClick={installApp}><Download size={16} />Install SCM App</button>}
    {instructions && !installed && <div className="scm-install-help" role="dialog" aria-modal="false" aria-labelledby="scm-install-heading"><button type="button" aria-label="Close installation instructions" onClick={() => setInstructions(false)}><X size={17} /></button><strong id="scm-install-heading">Install Study Case Manager</strong><p>{ios ? "In Safari, tap Share, then Add to Home Screen. Enable Open as Web App if offered." : "Choose Install app or Add to Home screen from your browser’s address bar or menu. On desktop, use Chrome or Edge’s install option."}</p><small>The app opens SCM directly.</small></div>}
  </div>;
}
