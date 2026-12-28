import { parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";

/** Read only the identity from the existing project-specific SSR session cookie.
 * This is NOT online authentication, and never creates or stores a token.
 * Offline workspace access still requires a matching, unexpired verified lease.
 */
export function rememberedSessionUser(cookieHeader: string, supabaseUrl: string): User | null {
  try {
    const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
    const cookies = new Map(parseCookieHeader(cookieHeader).map(cookie => [cookie.name, cookie.value]));
    let raw = cookies.get(key) ?? "";
    if (!raw) {
      for (let i = 0; cookies.has(`${key}.${i}`); i++) raw += cookies.get(`${key}.${i}`);
    }
    if (!raw) return null;
    const session = JSON.parse(raw.startsWith("base64-") ? stringFromBase64URL(raw.slice(7)) : raw);
    if (!session?.user || typeof session.user.id !== "string" || !session.user.id ||
        typeof session.access_token !== "string" || !session.access_token ||
        typeof session.refresh_token !== "string" || !session.refresh_token) return null;
    // Cookie data is deliberately used only as a local identity hint.
    return {
      id: session.user.id,
      email: typeof session.user.email === "string" ? session.user.email : undefined,
      aud: "authenticated",
      app_metadata: {},
      user_metadata: {},
      created_at: typeof session.user.created_at === "string" ? session.user.created_at : "",
    };
  } catch { return null; }
}

export function readRememberedSessionUser(): User | null {
  return typeof document !== "undefined" && process.env.NEXT_PUBLIC_SUPABASE_URL
    ? rememberedSessionUser(document.cookie, process.env.NEXT_PUBLIC_SUPABASE_URL) : null;
}

/** Explicit logout must remove the local cookie even if the network is absent. */
export function clearRememberedSessionCookies(): void {
  if (typeof document === "undefined" || !process.env.NEXT_PUBLIC_SUPABASE_URL) return;
  const key = `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
  for (const cookie of parseCookieHeader(document.cookie)) {
    if (cookie.name !== key && !cookie.name.startsWith(key + ".")) continue;
    for (const path of ["/", "/lakbiz", "/lakbiz/"]) {
      document.cookie = `${cookie.name}=; Path=${path}; Max-Age=0; SameSite=Lax`;
    }
  }
}
