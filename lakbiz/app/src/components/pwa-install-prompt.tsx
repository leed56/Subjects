"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  dismissPwaInstallPrompt,
  isIosSafari,
  isPwaInstallDismissed,
  isPwaStandalone,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa/install-prompt";
import { useSubscription } from "@/lib/subscription/subscription-provider";

// Capture Chrome/Edge/Android `beforeinstallprompt` at module level immediately
// so we never miss the event while auth/subscription context is still hydrating.
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(event: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    capturedDeferredPrompt = event as BeforeInstallPromptEvent;
    promptListeners.forEach((cb) => cb(capturedDeferredPrompt));
  });
  window.addEventListener("appinstalled", () => {
    capturedDeferredPrompt = null;
    promptListeners.forEach((cb) => cb(null));
  });
}

export function usePwaInstall() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt,
  );
  const [standalone, setStandalone] = useState(true);
  const [iosSafari, setIosSafari] = useState(false);

  useEffect(() => {
    setStandalone(isPwaStandalone());
    setIosSafari(isIosSafari());
    const sync = (ev: BeforeInstallPromptEvent | null) => setDeferred(ev);
    promptListeners.add(sync);
    if (capturedDeferredPrompt) setDeferred(capturedDeferredPrompt);
    return () => {
      promptListeners.delete(sync);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    const promptEvent = deferred ?? capturedDeferredPrompt;
    if (!promptEvent) return "unavailable";
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    capturedDeferredPrompt = null;
    setDeferred(null);
    if (choice.outcome === "accepted") {
      setStandalone(true);
      dismissPwaInstallPrompt();
    }
    return choice.outcome;
  }, [deferred]);

  return {
    canInstallPrompt: Boolean(deferred),
    isStandalone: standalone,
    isIosSafari: iosSafari,
    promptInstall,
  };
}

export function PwaInstallPrompt() {
  const { t, locale } = useLocale();
  const { org, isPlatformAdmin } = useSubscription();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt,
  );
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const sync = (ev: BeforeInstallPromptEvent | null) => setDeferred(ev);
    promptListeners.add(sync);
    if (capturedDeferredPrompt) setDeferred(capturedDeferredPrompt);
    return () => {
      promptListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (isPwaStandalone() || isPwaInstallDismissed()) {
      setDismissed(true);
      return;
    }
    if (isIosSafari()) {
      setShowIosHint(true);
    }
  }, []);

  const dismiss = useCallback(() => {
    dismissPwaInstallPrompt();
    setDismissed(true);
    setDeferred(null);
    setShowIosHint(false);
  }, []);

  const install = useCallback(async () => {
    const promptEvent = deferred ?? capturedDeferredPrompt;
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    capturedDeferredPrompt = null;
    setDeferred(null);
    if (choice.outcome === "accepted") {
      dismiss();
    }
  }, [deferred, dismiss]);

  const canShow =
    !dismissed &&
    !isPlatformAdmin &&
    org.isAuthenticated &&
    !isPwaStandalone() &&
    (Boolean(deferred) || showIosHint);

  if (!canShow) return null;

  const installLabel =
    locale === "si"
      ? "ඇප් එක ස්ථාපනය කරන්න"
      : locale === "ta"
        ? "ஆப்பை நிறுவுக"
        : t("pwa.install_button");

  const bodyText = showIosHint
    ? t("pwa.ios_hint")
    : locale === "si"
      ? "වේගවත් POS සහ Offline භාවිතය සඳහා LakBiz ඇප් එක ස්ථාපනය කරන්න."
      : locale === "ta"
        ? "வேகமான POS மற்றும் Offline பயன்பாட்டிற்கு LakBiz ஆப்பை நிறுவவும்."
        : t("pwa.install_body");

  return (
    <div className="no-print sticky top-0 z-50 border-b border-teal-200 bg-gradient-to-r from-teal-50 via-emerald-50 to-teal-50 px-4 py-2 text-center text-xs text-teal-950 shadow-sm sm:text-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-2.5">
        <span className="font-bold">{bodyText}</span>
        {!showIosHint && deferred && (
          <button
            type="button"
            onClick={() => void install()}
            className="rounded-full bg-teal-700 px-3.5 py-1 text-xs font-black text-white shadow-sm transition hover:bg-teal-800"
          >
            {installLabel}
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200 hover:bg-white"
        >
          {t("common.dismiss")}
        </button>
      </div>
    </div>
  );
}
