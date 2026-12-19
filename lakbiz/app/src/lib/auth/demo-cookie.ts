import { isStaleSupabaseRefreshError } from "@/lib/supabase/session-error";

export const DEMO_MODE_COOKIE = "lakbiz-demo-mode";
export const DEMO_ORG_KEY = "lakbiz-org-demo";
export const DEMO_SUBSCRIPTION_KEY = "lakbiz-subscription-demo";

/**
 * Demo mode is ONLY allowed when the user explicitly opted in via "Try demo"
 * (which sets `lakbiz-demo-mode=1`). A signed-in shop whose session fails to
 * refresh or hits a transient network error must NEVER silently flip into
 * Demo Shop.
 */
export function hasExplicitDemoCookie(cookieString?: string): boolean {
  const source =
    cookieString !== undefined
      ? cookieString
      : typeof document !== "undefined"
        ? document.cookie
        : "";
  if (!source) return false;
  return source
    .split(";")
    .some((part) => part.trim() === `${DEMO_MODE_COOKIE}=1`);
}

/**
 * Clears any leftover demo cookie and localStorage demo state as soon as a real
 * authenticated user signs in or restores a valid session.
 */
export function clearDemoSessionArtifacts(): void {
  if (typeof document !== "undefined") {
    const secure =
      typeof window !== "undefined" && window.location.protocol === "https:"
        ? "; Secure"
        : "";
    document.cookie = `${DEMO_MODE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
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
  if (!error) return false;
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
