"use client";

import { useEffect } from "react";
import { APP_BASE_PATH, withBasePath } from "@/lib/base-path";

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator)) return Promise.resolve(null);
  if (!registrationPromise) {
    const scope = APP_BASE_PATH ? APP_BASE_PATH + "/" : "/";
    registrationPromise = navigator.serviceWorker
      .register(withBasePath("/sw.js"), { scope, updateViaCache: "none" })
      .catch(() => { registrationPromise = null; return null; });
  }
  return registrationPromise;
}
/** Activate asset updates without interrupting an open bill. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    let registration: ServiceWorkerRegistration | null = null;
    void registerServiceWorker().then(reg => { registration = reg; });
    const update = () => {
      if (registration && navigator.onLine) void registration.update().catch(() => {});
    };
    window.addEventListener("online", update);
    document.addEventListener("visibilitychange", update);
    const timer = window.setInterval(update, 10 * 60 * 1000);
    return () => {
      window.removeEventListener("online", update);
      document.removeEventListener("visibilitychange", update);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
