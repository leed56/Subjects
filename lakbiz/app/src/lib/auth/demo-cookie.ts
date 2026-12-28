import { isConcurrentSupabaseRefreshError, isStaleSupabaseRefreshError } from "@/lib/supabase/session-error";

export const DEMO_MODE_COOKIE = "lakbiz-demo-mode";
export const DEMO_ORG_KEY = "lakbiz-org-demo";
export const DEMO_SUBSCRIPTION_KEY = "lakbiz-subscription-demo";
const SUPABASE_AUTH_COOKIE_PATTERN = /^sb-.+-auth-token(?:\.\d+)?=/i;

/**
 * Returns true if the browser currently holds a Supabase auth session cookie.
 * When a real Supabase session cookie is present, LakBiz must NEVER fall back
 * into Demo Shop.
 */
export function hasSupabaseAuthCookie(cookieString?: string): boolean {
  const source =
    cookieString !== undefined
      ? cookieString
      : typeof document !== "undefined"
        ? document.cookie
        : "";
  if (!source) return false;
  return source
    .split(";")
    .some((part) => SUPABASE_AUTH_COOKIE_PATTERN.test(part.trim()));
}

/**
 * Demo mode is ONLY allowed when the user explicitly opted in via "Try demo"
 * (which sets `lakbiz-demo-mode=1`) AND no real Supabase auth cookie is present.
 * A signed-in shop whose session fails to refresh or hits a transient network
 * error must NEVER silently flip into Demo Shop.
 */
export function hasExplicitDemoCookie(cookieString?: string): boolean {
  const source =
    cookieString !== undefined
      ? cookieString
      : typeof document !== "undefined"
        ? document.cookie
        : "";
  if (!source) return false;
  if (hasSupabaseAuthCookie(source)) return false;
  return source
    .split(";")
    .some((part) => part.trim() === `${DEMO_MODE_COOKIE}=1`);
}

/**
 * Clears any leftover demo cookie (across both `/` and `/lakbiz` paths) and
 * localStorage demo state as soon as a real authenticated user signs in or
 * restores a valid session.
 */
export function clearDemoSessionArtifacts(): void {
  if (typeof document !== "undefined") {
    const expired = "Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
    for (const path of ["/", "/lakbiz", "/lakbiz/"]) {
      document.cookie = `${DEMO_MODE_COOKIE}=; Path=${path}; ${expired}`;
      document.cookie = `${DEMO_MODE_COOKIE}=; Path=${path}; ${expired}; Secure`;
    }
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(DEMO_ORG_KEY);
      localStorage.removeItem(DEMO_SUBSCRIPTION_KEY);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Distinguishes a definitive Supabase auth rejection (401/403 or revoked/stale
 * refresh token) from a transient network/fetch/offline error so offline or
 * flaky connections never wipe out a valid local session user.
 */
export function isDefinitiveAuthRejection(error: unknown): boolean {
  if (!error || isConcurrentSupabaseRefreshError(error)) return false;
  if (isStaleSupabaseRefreshError(error)) return true;
  if (typeof error === "object") {
    const err = error as { name?: string; status?: number; message?: string };
    if (err.name === "AuthRetryableFetchError") return false;
    if (typeof err.status === "number" && (err.status === 401 || err.status === 403)) {
      return true;
    }
    const msg = (err.message ?? "").toLowerCase();
    if (
      msg.includes("jwt expired") ||
      msg.includes("invalid jwt") ||
      msg.includes("session not found") ||
      msg.includes("user from sub claim in jwt does not exist")
    ) {
      return true;
    }
  }
  return false;
}
