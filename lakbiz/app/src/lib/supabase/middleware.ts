import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  canAccessSettingsPath,
  canAccessShopRoute,
  parseOrgRole,
} from "@/lib/org-role/permissions";
import type { OrgRole } from "@/lib/subscription/types";
import { withBasePath } from "@/lib/base-path";
import { isStaticShopShell } from "@/lib/auth/shop-shell-routes";
import { isConcurrentSupabaseRefreshError, isStaleSupabaseRefreshError } from "@/lib/supabase/session-error";

const DEMO_MODE_COOKIE = "lakbiz-demo-mode";
const SUPABASE_AUTH_COOKIE_PATTERN = /^sb-.+-auth-token(?:\.\d+)?$/i;

function isSupabaseAuthCookie(name: string): boolean {
  return SUPABASE_AUTH_COOKIE_PATTERN.test(name);
}

function clearStaleSupabaseSessionCookies(
  response: NextResponse,
  request: NextRequest,
): void {
  const names = new Set([
    ...request.cookies.getAll().map((cookie) => cookie.name),
    ...response.cookies.getAll().map((cookie) => cookie.name),
  ].filter(isSupabaseAuthCookie));

  names.forEach((name) => {
    request.cookies.delete(name);
    response.cookies.set(name, "", {
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      maxAge: 0,
      expires: new Date(0),
    });
  });
}

function copyResponseCookies(source: NextResponse, target: NextResponse): void {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
}
const GUARDED_SHOP_PREFIXES = [
  "/dashboard",
  "/sales",
  "/vat",
  "/stock",
  "/suppliers",
  "/jobs",
  "/schedule",
  "/workforce",
  "/vehicles",
  "/bills",
  "/customers",
  "/banking",
  "/assets",
  "/teams",
  "/job-costing",
  "/expenses",
  "/reports",
  "/returns",
  "/textile",
  "/pulse",
];

function isGuardedShopPath(pathname: string): boolean {
  return GUARDED_SHOP_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isGuardedSettingsPath(pathname: string): boolean {
  return pathname === "/settings" || pathname.startsWith("/settings/");
}

function isRoleGuardedPath(pathname: string): boolean {
  return isGuardedShopPath(pathname) || isGuardedSettingsPath(pathname);
}

function clearDemoModeCookie(response: NextResponse, request: NextRequest): void {
  const secure = request.nextUrl.protocol === "https:";
  for (const path of ["/", "/lakbiz"]) {
    response.cookies.set(DEMO_MODE_COOKIE, "", {
      path,
      sameSite: "lax",
      secure,
      maxAge: 0,
      expires: new Date(0),
    });
  }
}

function isClientRscNavigation(request: NextRequest): boolean {
  const fetchMode = request.headers.get("sec-fetch-mode");
  const fetchDest = request.headers.get("sec-fetch-dest");
  return (
    (fetchMode === "cors" && fetchDest === "empty") ||
    request.nextUrl.searchParams.has("_rsc") ||
    Boolean(request.headers.get("next-router-state-tree")) ||
    request.headers.get("rsc") === "1" ||
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch"
  );
}

function hasSupabaseSessionCookies(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => isSupabaseAuthCookie(cookie.name) && Boolean(cookie.value));
}

async function fetchOrgRole(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
): Promise<OrgRole | null> {
  const { data } = await supabase
    .from("org_members")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.role ? parseOrgRole(data.role as string) : null;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const pathname = request.nextUrl.pathname;
  const demoModeEnabled =
    request.cookies.get(DEMO_MODE_COOKIE)?.value === "1";
  const hasAuthCookie = hasSupabaseSessionCookies(request);

  // Fast path for client-side Next.js App Router tab switches & prefetches:
  // Avoids two sequential Supabase cloud roundtrips (getUser + org_members) on
  // every sidebar click AND prevents parallel prefetch requests from racing a
  // refresh-token rotation and wiping out a valid session. Non-shell document loads
  // still run complete server-side auth + role checks below, and every data
  // query remains protected by Supabase RLS + client ShopRouteGuard.
  if (hasAuthCookie && (isStaticShopShell(pathname) ||
      (isClientRscNavigation(request) && !pathname.startsWith("/admin")))) {
    if (demoModeEnabled) clearDemoModeCookie(supabaseResponse, request);
    return supabaseResponse;
  }

  if (pathname === "/login" || pathname === "/lakbiz/login") return supabaseResponse;

  let userId: string | null = null;

  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );
            supabaseResponse = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
          },
        },
      },
    );

    try {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      if (error) {
        if (isStaleSupabaseRefreshError(error) && !isConcurrentSupabaseRefreshError(error)) {
          clearStaleSupabaseSessionCookies(supabaseResponse, request);
        } else if (isConcurrentSupabaseRefreshError(error) || error.name === "AuthRetryableFetchError") {
          // A competing refresh or network interruption must never send
          // Set-Cookie deletion headers back over a still-valid browser session.
          supabaseResponse = NextResponse.next();
        }
      } else {
        userId = user?.id ?? null;
      }

      if (userId && isRoleGuardedPath(pathname)) {
        const role = await fetchOrgRole(supabase, userId);
        if (role) {
          const allowed = isGuardedSettingsPath(pathname)
            ? canAccessSettingsPath(role, pathname)
            : canAccessShopRoute(role, pathname);
          if (!allowed) {
            const redirect = NextResponse.redirect(
              new URL(withBasePath("/dashboard"), request.url),
            );
            copyResponseCookies(supabaseResponse, redirect);
            if (demoModeEnabled) clearDemoModeCookie(redirect, request);
            return redirect;
          }
        }
      }
    } catch (error) {
      if (isStaleSupabaseRefreshError(error) && !isConcurrentSupabaseRefreshError(error)) {
        clearStaleSupabaseSessionCookies(supabaseResponse, request);
      }
      // Protected routes fail closed; demo access remains an explicit choice.
    }
  }

  if (userId) {
    if (demoModeEnabled) clearDemoModeCookie(supabaseResponse, request);
    return supabaseResponse;
  }

  if (isRoleGuardedPath(pathname) && !demoModeEnabled) {
    const loginUrl = new URL(withBasePath("/login"), request.url);
    loginUrl.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    );
    const redirect = NextResponse.redirect(loginUrl);
    copyResponseCookies(supabaseResponse, redirect);
    return redirect;
  }

  return supabaseResponse;
}
