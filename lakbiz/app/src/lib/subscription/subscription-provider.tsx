"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/components/auth-provider";
import {
  DEMO_ORG_KEY,
  DEMO_SUBSCRIPTION_KEY,
  hasExplicitDemoCookie,
} from "@/lib/auth/demo-cookie";
import {
  fetchUserOrg,
  isPlatformAdminClient,
} from "@/lib/supabase/auth-actions";
import { createBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { canAccess, daysUntil, isReadOnlyStatus, resolveSubscriptionStatus } from "./can";
import {
  clearOfflineWorkspaceLicense,
  computeOfflineLicenseExpiry,
  getConfiguredOfflineLicenseHours,
  loadValidOfflineWorkspaceLicense,
  saveOfflineWorkspaceLicense,
} from "@/lib/offline/workspace-db";
import { clearSnapshot } from "../../../public/pos-offline-db.js";
import { readRememberedSessionUser } from "@/lib/auth/remembered-session";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { sectorAllowsRoute } from "@/lib/sector-features";
import { defaultTrialSubscription } from "./plans";
import {
  canAccessSettingsPath as checkSettingsPath,
  canAccessShopRoute as checkShopRoute,
  canManageTeam,
  canSeeFinancials,
  parseOrgRole,
} from "@/lib/org-role/permissions";
import type {
  BillingCycle,
  FeatureKey,
  OrganizationState,
  OrgRole,
  PlanId,
  SubscriptionContextValue,
  SubscriptionState,
} from "./types";

const SubscriptionContext = createContext<SubscriptionContextValue | null>(
  null,
);

const unavailableSubscription: SubscriptionState = {
  planId: "starter", status: "read_only", billingCycle: "monthly",
  trialEndsAt: null, currentPeriodEnd: null, addons: [], isDemo: false,
};

function loadDemoSubscription(): SubscriptionState {
  if (typeof window === "undefined") {
    const trial = defaultTrialSubscription();
    return { ...trial, isDemo: true };
  }
  try {
    const raw = localStorage.getItem(DEMO_SUBSCRIPTION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SubscriptionState;
      return { ...parsed, isDemo: true };
    }
  } catch {
    /* use default */
  }
  const trial = defaultTrialSubscription();
  return { ...trial, isDemo: true };
}

function loadDemoOrg(): OrganizationState {
  if (typeof window === "undefined") {
    return { id: null, name: "Demo Shop", sector: "grocery", isAuthenticated: false, role: "owner" };
  }
  try {
    const raw = localStorage.getItem(DEMO_ORG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OrganizationState>;
      return {
        id: parsed.id ?? null,
        name: parsed.name ?? "Demo Shop",
        sector: parsed.sector ?? "grocery",
        isAuthenticated: parsed.isAuthenticated ?? false,
        role: parseOrgRole(parsed.role),
      };
    }
  } catch {
    /* use default */
  }
  return { id: null, name: "Demo Shop", sector: "grocery", isAuthenticated: false, role: "owner" };
}

function toPlanId(id: string): PlanId {
  if (id === "starter" || id === "business" || id === "pro") return id;
  return "business";
}

export function SubscriptionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading: authLoading, verifiedOnline } = useAuth();
  const isOnline = useOnlineStatus();
  const [ready, setReady] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [subscription, setSubscription] = useState<SubscriptionState>(unavailableSubscription);
  const [org, setOrg] = useState<OrganizationState>({
    id: null,
    name: "",
    sector: "grocery",
    isAuthenticated: false,
    role: "cashier",
  });
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [resolvedUserId, setResolvedUserId] = useState<string | null | undefined>(undefined);
  const [offlineExpiry, setOfflineExpiry] = useState<number | null>(null);
  const [source, setSource] = useState<"cloud" | "offline" | "none">("none");
  const accountScope = useRef(user?.id ?? null);
  useEffect(() => {
    accountScope.current = user?.id ?? null;
    return () => { accountScope.current = null; };
  }, [user?.id]);

  const loadFromCloud = useCallback(async () => {
    if (!isSupabaseConfigured() || !user || !verifiedOnline || !isOnline) return false;
    const isCurrent = () => accountScope.current === user.id && navigator.onLine &&
      readRememberedSessionUser()?.id === user.id;

    const supabase = createBrowserClient();
    if (supabase && (await isPlatformAdminClient(supabase))) {
      if (!isCurrent()) return false;
      setSource("cloud");
      setOfflineExpiry(null);
      setResolvedUserId(user.id);
      setIsPlatformAdmin(true);
      setOrg({
        id: null,
        name: "LakBiz Platform",
        sector: "grocery",
        isAuthenticated: true,
        role: "owner",
      });
      setSubscription({
        planId: "pro",
        status: "active",
        billingCycle: "monthly",
        trialEndsAt: null,
        currentPeriodEnd: null,
        addons: [],
        isDemo: false,
      });
      return true;
    }

    const data = await fetchUserOrg();
    if (!isCurrent() || !data || data.user.id !== user.id) return false;
    setIsPlatformAdmin(false);
    setResolvedUserId(user.id);
    if (!data.org) {
      // Successful membership lookup with no membership is revocation, not
      // a connection error. Do not resurrect the cached shop.
      await Promise.all([clearOfflineWorkspaceLicense(user.id), clearSnapshot().catch(() => {})]);
      if (!isCurrent()) return false;
      setSource("none");
      setOfflineExpiry(null);
      setOrg({ id: null, name: "", sector: "grocery", isAuthenticated: false, role: "cashier" });
      setSubscription(unavailableSubscription);
      return true;
    }

    setSource("cloud");
    const nextOrg: OrganizationState = {
      id: data.org.id,
      name: data.org.name,
      sector: data.org.sector,
      isAuthenticated: true,
      role: parseOrgRole(data.role),
    };
    setOrg(nextOrg);

    const nextSubscription: SubscriptionState = data.subscription
      ? {
          planId: toPlanId(data.subscription.planId),
          status: data.subscription.status,
          billingCycle: data.subscription.billingCycle as BillingCycle,
          trialEndsAt: data.subscription.trialEndsAt,
          currentPeriodEnd: data.subscription.currentPeriodEnd,
          addons: [],
          isDemo: false,
        }
      : unavailableSubscription;
    setSubscription(nextSubscription);

    // Issue or revoke the verified offline workspace license for ALL sectors.
    // Bounded by server subscription expiry; immediately revoked if subscription
    // became read_only / past_due / canceled on the server.
    const durationHours = getConfiguredOfflineLicenseHours(nextOrg.id);
    const expiresAt =
      canAccess(nextSubscription, "offline", nextOrg.sector)
        ? computeOfflineLicenseExpiry(nextSubscription, durationHours)
        : null;
    setOfflineExpiry(expiresAt);
    if (expiresAt) {
      await saveOfflineWorkspaceLicense({
        userId: user.id,
        org: nextOrg,
        subscription: nextSubscription,
        issuedAt: Date.now(),
        expiresAt,
        durationHours,
        isPlatformAdmin: false,
      });
      if (!isCurrent()) return false;
      // Warm generic static app-shell routes for this sector in the Service Worker
      // so the exact same dashboard & screens open offline even after PC restart.
      if (typeof navigator !== "undefined" && navigator.serviceWorker) {
        const sectorRoutes: Record<string, string[]> = {
          ac_hvac: ["/dashboard", "/jobs", "/schedule", "/workforce", "/assets", "/teams", "/job-costing", "/customers", "/stock", "/sales", "/bills", "/reports", "/settings/sync"],
          car_sales: ["/dashboard", "/vehicles", "/customers", "/sales", "/bills", "/expenses", "/reports", "/settings/sync"],
          textile: ["/dashboard", "/sales", "/stock", "/stock/rolls", "/stock/cutting", "/stock/dispatch", "/textile/trade-control", "/customers", "/bills", "/reports", "/settings/sync"],
        };
        const routes = sectorRoutes[nextOrg.sector] ?? [
          "/dashboard", "/sales", "/stock", "/bills", "/customers", "/suppliers", "/reports", "/returns", "/expenses", "/settings/sync",
        ];
        const controller = navigator.serviceWorker.controller;
        if (controller) controller.postMessage({ type: "WARM_SHELLS", routes });
        else void navigator.serviceWorker.ready.then(registration => {
          if (isCurrent()) registration.active?.postMessage({ type: "WARM_SHELLS", routes });
        }).catch(() => {});
      }
    } else {
      await clearOfflineWorkspaceLicense(user.id);
      if (isCurrent()) await clearSnapshot().catch(() => {});
    }
    return true;
  }, [user, verifiedOnline, isOnline]);

  useEffect(() => {
    let cancelled = false;
    const userId = user?.id ?? null;
    const unavailable = () => {
      setIsPlatformAdmin(false);
      setSource("none");
      setOfflineExpiry(null);
      setSubscription(unavailableSubscription);
      setOrg({ id: null, name: "", sector: "grocery", isAuthenticated: false, role: "cashier" });
      setResolvedUserId(userId);
      setReady(true);
    };
    if (authLoading) { setReady(false); return; }
    if (!user) {
      unavailable();
      if (hasExplicitDemoCookie()) {
        setSubscription(loadDemoSubscription());
        setOrg(loadDemoOrg());
      }
      return;
    }
    // Hydrate the already verified licence before any network call. No old
    // account's workspace is retained when this account lacks a valid grant.
    const restore = async () => {
      const license = await loadValidOfflineWorkspaceLicense(user.id);
      if (cancelled) return false;
      if (!license) { unavailable(); return false; }
      setIsPlatformAdmin(false); // Platform administration is never offline.
      setOrg(license.org);
      setSubscription(license.subscription);
      setSource("offline");
      setOfflineExpiry(license.expiresAt);
      setResolvedUserId(user.id);
      setReady(true);
      return true;
    };
    let checking = false;
    const verify = async () => {
      if (cancelled || checking) return;
      checking = true;
      try {
        if (!verifiedOnline || !isOnline) { await restore(); return; }
        const loaded = await loadFromCloud();
        if (!cancelled && !loaded) await restore();
      } catch { if (!cancelled) await restore(); }
      finally { checking = false; if (!cancelled) setReady(true); }
    };
    void (async () => {
      // If online verification has succeeded, restore cached licence first
      // only when present; a Starter account can still load online normally.
      const restored = await loadValidOfflineWorkspaceLicense(user.id);
      if (cancelled) return;
      if (restored) {
        setOrg(restored.org);
        setSubscription(restored.subscription);
        setSource("offline");
        setOfflineExpiry(restored.expiresAt);
        setResolvedUserId(user.id);
        setReady(true);
      }
      await verify();
    })();
    // Renew the grant while the owner is working. Reconnect and auth changes
    // rerun this effect; visibility/timer checks also catch changed membership.
    const timer = window.setInterval(() => void verify(), 5 * 60 * 1000);
    const visible = () => { if (document.visibilityState === "visible") void verify(); };
    // Notice explicit device lock even with the same signed-in user.
    const onLicenseChanged = () => {
      if (!verifiedOnline || !isOnline) void restore();
    };
    window.addEventListener("lakbiz-offline-license-changed", onLicenseChanged);
    const storageChanged = (event: StorageEvent) => {
      if (event.key === "lakbiz-offline-license-changed") onLicenseChanged();
    };
    window.addEventListener("storage", storageChanged);
    document.addEventListener("visibilitychange", visible);
    navigator.serviceWorker?.addEventListener("controllerchange", visible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("lakbiz-offline-license-changed", onLicenseChanged);
      window.removeEventListener("storage", storageChanged);
      document.removeEventListener("visibilitychange", visible);
      navigator.serviceWorker?.removeEventListener("controllerchange", visible);
    };
  }, [user, authLoading, verifiedOnline, isOnline, loadFromCloud]);

  useEffect(() => {
    const refreshClock = () => setClock(Date.now());
    const timer = window.setInterval(refreshClock, 15000);
    document.addEventListener("visibilitychange", refreshClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshClock);
    };
  }, []);

  useEffect(() => {
    if (!ready || !subscription.isDemo) return;
    localStorage.setItem(DEMO_SUBSCRIPTION_KEY, JSON.stringify(subscription));
  }, [subscription, ready]);

  useEffect(() => {
    if (!ready || org.isAuthenticated || !subscription.isDemo) return;
    localStorage.setItem(DEMO_ORG_KEY, JSON.stringify(org));
  }, [org, ready, subscription.isDemo]);

  const setDemoPlan = useCallback((planId: PlanId) => {
    setSubscription((prev) => ({ ...prev, planId }));
  }, []);

  const setDemoBillingCycle = useCallback((billingCycle: BillingCycle) => {
    setSubscription((prev) => ({ ...prev, billingCycle }));
  }, []);

  const scopeReady = ready && resolvedUserId === (user?.id ?? null) && !authLoading;
  const leaseExpired = !!user && (source === "offline" || !verifiedOnline || !isOnline) &&
    (offlineExpiry == null || offlineExpiry <= clock);
  const effectiveOrg = useMemo<OrganizationState>(() => scopeReady && !leaseExpired
    ? org : { id: null, name: "", sector: "grocery", isAuthenticated: false, role: "cashier" },
    [scopeReady, leaseExpired, org]);
  const effectiveSubscription = useMemo(() => {
    if (!scopeReady || leaseExpired) return unavailableSubscription;
    const status = resolveSubscriptionStatus(subscription, clock);
    return status === subscription.status ? subscription : { ...subscription, status };
  }, [subscription, clock, scopeReady, leaseExpired]);

  const can = useCallback(
    (feature: FeatureKey) => canAccess(effectiveSubscription, feature, effectiveOrg.sector),
    [effectiveSubscription, effectiveOrg.sector],
  );

  const daysLeftInTrial = useMemo(() => {
    if (effectiveSubscription.status !== "trialing") return null;
    return daysUntil(effectiveSubscription.trialEndsAt, clock);
  }, [effectiveSubscription, clock]);

  const isReadOnly = isReadOnlyStatus(effectiveSubscription.status);
  const orgRole = effectiveOrg.role;

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      ready: scopeReady,
      org: effectiveOrg,
      subscription: effectiveSubscription,
      isPlatformAdmin: scopeReady && !leaseExpired && isPlatformAdmin,
      orgRole,
      canSeeFinancials: canSeeFinancials(orgRole),
      canManageTeam: canManageTeam(orgRole),
      canAccessShopRoute: (href: string) => sectorAllowsRoute(effectiveOrg.sector, href) && checkShopRoute(orgRole, href),
      canAccessSettingsPath: (pathname: string) => checkSettingsPath(orgRole, pathname),
      can,
      daysLeftInTrial,
      isReadOnly,
      setDemoPlan,
      setDemoBillingCycle,
      refreshOrg: loadFromCloud,
    }),
    [
      scopeReady,
      effectiveOrg,
      effectiveSubscription,
      isPlatformAdmin,
      leaseExpired,
      orgRole,
      can,
      daysLeftInTrial,
      isReadOnly,
      setDemoPlan,
      setDemoBillingCycle,
      loadFromCloud,
    ],
  );

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription(): SubscriptionContextValue {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    const trial = defaultTrialSubscription();
    const sub: SubscriptionState = { ...trial, isDemo: true };
    return {
      ready: true,
      org: { id: null, name: "Demo Shop", sector: "grocery", isAuthenticated: false, role: "owner" },
      subscription: sub,
      isPlatformAdmin: false,
      orgRole: "owner" as OrgRole,
      canSeeFinancials: true,
      canManageTeam: true,
      canAccessShopRoute: () => true,
      canAccessSettingsPath: () => true,
      can: (feature) => canAccess(sub, feature, "grocery"),
      daysLeftInTrial: daysUntil(trial.trialEndsAt),
      isReadOnly: false,
      setDemoPlan: () => {},
      setDemoBillingCycle: () => {},
      refreshOrg: async () => false,
    };
  }
  return ctx;
}
