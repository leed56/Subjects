"use client";

import { useEffect } from "react";
import { APP_BASE_PATH, withBasePath } from "@/lib/base-path";

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (process.env.NODE_ENV !== "production") return Promise.resolve(null);
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);

  if (!registrationPromise) {
    const scope = APP_BASE_PATH ? `${APP_BASE_PATH}/` : "/";
    registrationPromise = navigator.serviceWorker
      .register(withBasePath("/sw.js"), { scope, updateViaCache: "none" })
      .catch(() => null);
  }

  return registrationPromise;
}

/**
 * Registers the LakBiz Service Worker in production, checks for new deployments
 * on tab focus / reconnect / every 3 minutes, and activates updates instantly.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    let refreshing = false;
    let activeReg: ServiceWorkerRegistration | null = null;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const activateWaiting = (reg: ServiceWorkerRegistration) => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
      }
    };

    void registerServiceWorker().then((registration) => {
      if (!registration) return;
      activeReg = registration;
      activateWaiting(registration);

      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;

        worker.addEventListener("statechange", () => {
          if (worker.state !== "installed") return;
          if (!navigator.serviceWorker.controller) return;
          worker.postMessage({ type: "SKIP_WAITING" });
        });
      });
    });

    const checkForUpdate = () => {
      if (!activeReg || !navigator.onLine) return;
      void activeReg.update().then(() => {
        if (activeReg) activateWaiting(activeReg);
      }).catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") checkForUpdate();
    };

    window.addEventListener("online", checkForUpdate);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(checkForUpdate, 3 * 60 * 1000);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.removeEventListener("online", checkForUpdate);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
