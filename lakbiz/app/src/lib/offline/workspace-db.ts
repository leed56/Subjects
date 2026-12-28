/**
 * Shared IndexedDB offline-first workspace & license engine for all 10 LakBiz sectors.
 *
 * Design guarantees:
 * - Tenant-isolated: workspaces are keyed by `orgId`, offline licenses by `userId`.
 * - Quota-safe: stores 10,000+ products and realistic sales history without hitting
 *   localStorage's ~5 MB synchronous limit.
 * - Safe revocation: offline licenses carry an explicit `expiresAt` bounded by the
 *   server subscription period and are cleared on sign-out, account switch, or
 *   server revocation upon reconnect.
 * - Never stores passwords or raw secrets.
 */

import { canAccess } from "@/lib/subscription/can";
import type { AppData } from "@/lib/store/types";
import type { OrganizationState, SubscriptionState } from "@/lib/subscription/types";

const DB_NAME = "lakbiz-workspace-v1";
const DB_VERSION = 1;
const STORE_WORKSPACES = "workspaces";
const STORE_LICENSES = "licenses";

export const DEFAULT_OFFLINE_LICENSE_HOURS = 24;
export const MIN_OFFLINE_LICENSE_HOURS = 4;
export const MAX_OFFLINE_LICENSE_HOURS = 168; // 7 days max, always bounded by subscription expiry

export type OfflineWorkspaceLicense = {
  userId: string;
  org: OrganizationState;
  subscription: SubscriptionState;
  issuedAt: number;
  expiresAt: number;
  durationHours: number;
  isPlatformAdmin: boolean;
};

export type StoredWorkspaceRecord = {
  orgId: string;
  userId: string | null;
  updatedAt: number;
  data: AppData;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
          db.createObjectStore(STORE_WORKSPACES, { keyPath: "orgId" });
        }
        if (!db.objectStoreNames.contains(STORE_LICENSES)) {
          db.createObjectStore(STORE_LICENSES, { keyPath: "userId" });
        }
      };
      req.onerror = () => reject(req.error ?? new Error("Failed to open workspace DB"));
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

export function clampOfflineLicenseHours(hours: number): number {
  if (!Number.isFinite(hours)) return DEFAULT_OFFLINE_LICENSE_HOURS;
  return Math.max(MIN_OFFLINE_LICENSE_HOURS, Math.min(MAX_OFFLINE_LICENSE_HOURS, Math.round(hours)));
}

export function getConfiguredOfflineLicenseHours(orgId?: string | null): number {
  if (typeof localStorage === "undefined" || !orgId) return DEFAULT_OFFLINE_LICENSE_HOURS;
  try {
    const raw = localStorage.getItem(`lakbiz-offline-hours-${orgId}`);
    if (!raw) return DEFAULT_OFFLINE_LICENSE_HOURS;
    return clampOfflineLicenseHours(Number(raw));
  } catch {
    return DEFAULT_OFFLINE_LICENSE_HOURS;
  }
}

export function setConfiguredOfflineLicenseHours(orgId: string, hours: number): number {
  const clamped = clampOfflineLicenseHours(hours);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(`lakbiz-offline-hours-${orgId}`, String(clamped));
    } catch {
      /* ignore */
    }
  }
  return clamped;
}

export function computeOfflineLicenseExpiry(
  subscription: Pick<SubscriptionState, "status" | "trialEndsAt" | "currentPeriodEnd">,
  durationHours: number,
  now = Date.now(),
): number | null {
  if (subscription.status !== "active" && subscription.status !== "trialing") return null;
  const endIso = subscription.status === "trialing" ? subscription.trialEndsAt : subscription.currentPeriodEnd;
  const subEnd = endIso ? Date.parse(endIso) : Infinity;
  if (endIso && (!Number.isFinite(subEnd) || subEnd <= now)) return null;
  const clampedHours = clampOfflineLicenseHours(durationHours);
  return Math.min(now + clampedHours * 60 * 60 * 1000, subEnd);
}

export async function saveWorkspaceToIdb(
  orgId: string,
  data: AppData,
  userId: string | null = null,
): Promise<boolean> {
  if (!isIndexedDbAvailable() || !orgId) return false;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_WORKSPACES, "readwrite");
    const record: StoredWorkspaceRecord = {
      orgId,
      userId,
      updatedAt: Date.now(),
      data,
    };
    await reqPromise(tx.objectStore(STORE_WORKSPACES).put(record));
    return true;
  } catch {
    return false;
  }
}

export async function loadWorkspaceFromIdb(orgId: string): Promise<StoredWorkspaceRecord | null> {
  if (!isIndexedDbAvailable() || !orgId) return null;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_WORKSPACES, "readonly");
    const record = await reqPromise<StoredWorkspaceRecord | undefined>(
      tx.objectStore(STORE_WORKSPACES).get(orgId),
    );
    return record ?? null;
  } catch {
    return null;
  }
}

export async function clearWorkspaceFromIdb(orgId?: string | null): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_WORKSPACES, "readwrite");
    if (orgId) {
      await reqPromise(tx.objectStore(STORE_WORKSPACES).delete(orgId));
    } else {
      await reqPromise(tx.objectStore(STORE_WORKSPACES).clear());
    }
  } catch {
    /* ignore */
  }
}

export async function saveOfflineWorkspaceLicense(
  license: OfflineWorkspaceLicense,
): Promise<boolean> {
  if (!isIndexedDbAvailable() || !license.userId) return false;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_LICENSES, "readwrite");
    // Enforce single-user tenant isolation on shared PCs: remove other users' cached licenses.
    await reqPromise(tx.objectStore(STORE_LICENSES).clear());
    await reqPromise(tx.objectStore(STORE_LICENSES).put(license));
    return true;
  } catch {
    return false;
  }
}

export async function loadValidOfflineWorkspaceLicense(
  userId: string,
  now = Date.now(),
): Promise<OfflineWorkspaceLicense | null> {
  if (!isIndexedDbAvailable() || !userId) return null;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_LICENSES, "readonly");
    const record = await reqPromise<OfflineWorkspaceLicense | undefined>(
      tx.objectStore(STORE_LICENSES).get(userId),
    );
    if (!record || record.userId !== userId || !record.org?.id || !record.org.isAuthenticated ||
        record.isPlatformAdmin || !record.subscription || !canAccess(record.subscription, "offline", record.org.sector)) return null;
    if (!Number.isFinite(record.issuedAt) || record.issuedAt > now + 60_000 ||
        !Number.isFinite(record.expiresAt) || record.expiresAt <= now ||
        record.expiresAt > record.issuedAt + MAX_OFFLINE_LICENSE_HOURS * 3600_000 ||
        record.expiresAt > (computeOfflineLicenseExpiry(record.subscription, record.durationHours, record.issuedAt) ?? 0)) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

function signalLicenseChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("lakbiz-offline-license-changed"));
  try { localStorage.setItem("lakbiz-offline-license-changed", String(Date.now()) + Math.random()); } catch { /* noop */ }
}

export async function clearOfflineWorkspaceLicense(userId?: string | null): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openWorkspaceDb();
    const tx = db.transaction(STORE_LICENSES, "readwrite");
    if (userId) {
      await reqPromise(tx.objectStore(STORE_LICENSES).delete(userId));
    } else {
      await reqPromise(tx.objectStore(STORE_LICENSES).clear());
    }
    signalLicenseChanged();
  } catch {
    /* ignore */
  }
}
