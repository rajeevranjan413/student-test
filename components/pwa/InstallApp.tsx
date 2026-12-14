"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Download, MoreVertical, Share, Smartphone, X } from "lucide-react";

/**
 * PWA install support. `PwaRegister` (mount once, app-wide) registers the
 * service worker and captures the browser's install prompt. `useInstallApp` /
 * `InstallTrigger` drive the install controls on the marketing page (header,
 * phone menu, "Get the app" section). See docs/FEATURES.md → F11.
 */

// The browser fires `beforeinstallprompt` early (often before the button
// mounts), so we stash the deferred event on the window and re-broadcast it via
// a custom event that the button can also catch if it mounts later.
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __nccDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

const INSTALLABLE_EVENT = "ncc:installable";
const INSTALLED_EVENT = "ncc:installed";

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS Safari
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function PwaRegister() {
  React.useEffect(() => {
    const hasSW = "serviceWorker" in navigator;
    let updateTimer: ReturnType<typeof setInterval> | undefined;
    let refreshing = false;

    // Silent auto-update: a newly deployed worker (see public/sw.js) skips waiting
    // and claims control, which fires `controllerchange` here — we reload once so
    // the page loads the new build's assets. We only arm this when a worker was
    // ALREADY controlling the page; otherwise the very first install would trigger
    // a pointless reload on a brand-new visitor.
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    const armedForUpdates = hasSW && !!navigator.serviceWorker.controller;
    if (armedForUpdates) {
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    }

    // Ask the browser to re-check for a new worker when the app regains focus, so
    // updates land promptly on the next launch instead of waiting for a reload.
    const onVisible = () => {
      if (hasSW && document.visibilityState === "visible") {
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => reg?.update())
          .catch(() => {});
      }
    };

    if (hasSW) {
      // Stamp the current build id onto the SW url so every deploy is a distinct
      // worker the browser installs. Register after load so it never competes with
      // first paint.
      const swUrl = `/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"}`;
      const register = () =>
        navigator.serviceWorker
          .register(swUrl)
          .then((reg) => {
            // Long-lived tabs still get updates: re-check hourly.
            updateTimer = setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
          })
          .catch(() => {});
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register, { once: true });
      document.addEventListener("visibilitychange", onVisible);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__nccDeferredPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event(INSTALLABLE_EVENT));
    };
    const onInstalled = () => {
      window.__nccDeferredPrompt = null;
      window.dispatchEvent(new Event(INSTALLED_EVENT));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      if (hasSW) document.removeEventListener("visibilitychange", onVisible);
      if (armedForUpdates)
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      if (updateTimer) clearInterval(updateTimer);
    };
  }, []);

  return null;
}

export type InstallPlatform = "ios" | "android" | "desktop";

/**
 * Install state shared by every install control (F11). `installed` is true when
 * running as the app; `canInstall` when the browser handed us a native prompt.
 * `install()` fires that prompt, or returns "manual" so the caller shows the
 * per-platform steps (`InstallHelpDialog`). SSR + first render are neutral
 * (`ready` false) so nothing flashes before the browser is read.
 */
export function useInstallApp() {
  const [ready, setReady] = React.useState(false);
  const [canInstall, setCanInstall] = React.useState(false);
  const [installed, setInstalled] = React.useState(false);
  const [platform, setPlatform] = React.useState<InstallPlatform>("android");

  React.useEffect(() => {
    // One-time sync from browser-only APIs after mount (no hydration mismatch).
    /* eslint-disable react-hooks/set-state-in-effect -- intentional mount-time read of window/navigator */
    const ua = navigator.userAgent;
    const ios =
      /iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS
    setPlatform(ios ? "ios" : /android|mobile/i.test(ua) ? "android" : "desktop");
    setInstalled(isStandalone());
    if (window.__nccDeferredPrompt) setCanInstall(true);
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    const onInstallable = () => setCanInstall(true);
    const onInstalled = () => {
      setInstalled(true);
      setCanInstall(false);
    };
    window.addEventListener(INSTALLABLE_EVENT, onInstallable);
    window.addEventListener(INSTALLED_EVENT, onInstalled);
    return () => {
      window.removeEventListener(INSTALLABLE_EVENT, onInstallable);
      window.removeEventListener(INSTALLED_EVENT, onInstalled);
    };
  }, []);

  const install = React.useCallback(async (): Promise<"accepted" | "dismissed" | "manual"> => {
    const deferred = window.__nccDeferredPrompt;
    if (!deferred) return "manual";
    await deferred.prompt();
    const choice = await deferred.userChoice;
    window.__nccDeferredPrompt = null;
    setCanInstall(false);
    if (choice.outcome === "accepted") setInstalled(true);
    return choice.outcome;
  }, []);

  return { ready, canInstall, installed, platform, install };
}

const HELP_STEPS: Record<InstallPlatform, { title: string; steps: React.ReactNode[] }> = {
  ios: {
    title: "Add to your iPhone / iPad",
    steps: [
      <>Open this page in <strong>Safari</strong>.</>,
      <>Tap the <Share className="inline h-4 w-4 align-[-2px]" /> <strong>Share</strong> button.</>,
      <>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</>,
    ],
  },
  android: {
    title: "Install on your Android phone",
    steps: [
      <>Open this page in <strong>Chrome</strong>.</>,
      <>Tap the <MoreVertical className="inline h-4 w-4 align-[-2px]" /> menu at the top right.</>,
      <>Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</>,
    ],
  },
  desktop: {
    title: "Install on this computer",
    steps: [
      <>Use <strong>Chrome</strong> or <strong>Edge</strong>.</>,
      <>Click the <Download className="inline h-4 w-4 align-[-2px]" /> install icon at the right end of the address bar.</>,
      <>Or open the browser menu → <strong>Install Neeraj Competitive Classes</strong>.</>,
    ],
  },
};

/**
 * Step-by-step install help for when the browser gives no native prompt (always
 * on iOS). Rendered at <body> via a portal so a blurred sticky header can't trap
 * it. Light-only colours, matching the marketing page. Esc / backdrop closes.
 */
export function InstallHelpDialog({
  open,
  onClose,
  platform,
}: {
  open: boolean;
  onClose: () => void;
  platform: InstallPlatform;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const { title, steps } = HELP_STEPS[platform];
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" style={{ colorScheme: "light" }}>
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-help-title"
        className="relative w-full max-w-md rounded-t-3xl bg-white p-6 text-slate-700 shadow-2xl sm:rounded-3xl"
        style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600 text-white">
            <Smartphone className="h-5 w-5" />
          </span>
          <h2 id="install-help-title" className="text-lg font-extrabold text-slate-900">
            {title}
          </h2>
        </div>
        <ol className="mt-5 space-y-3">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-3 text-sm leading-6">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700">
                {i + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
          No Play Store needed — it opens full-screen from your home screen, like any other app.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-full bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Got it
        </button>
      </div>
    </div>,
    document.body
  );
}

/**
 * Install control with its help dialog: `render` draws the trigger so each spot
 * (header, menu, section) keeps its own look. Renders nothing until the browser
 * is read, and nothing once the app is installed.
 */
export function InstallTrigger({
  render,
  onDone,
}: {
  render: (p: { onClick: () => void; canInstall: boolean; platform: InstallPlatform }) => React.ReactNode;
  onDone?: () => void;
}) {
  const { ready, installed, canInstall, platform, install } = useInstallApp();
  const [help, setHelp] = React.useState(false);
  const closeHelp = React.useCallback(() => setHelp(false), []);
  if (!ready || installed) return null;
  const onClick = async () => {
    const r = await install();
    if (r === "manual") setHelp(true);
    else onDone?.();
  };
  return (
    <>
      {render({ onClick, canInstall, platform })}
      <InstallHelpDialog open={help} onClose={closeHelp} platform={platform} />
    </>
  );
}
