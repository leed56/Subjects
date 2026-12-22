"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  const { user, loading: authLoading } = useAuth();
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

  const loadFromCloud = useCallback(async () => {
    if (!isSupabaseConfigured() || !user) return false;

    const supabase = createBrowserClient();
    if (supabase && (await isPlatformAdminClient(supabase))) {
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

    setIsPlatformAdmin(false);

    const data = await fetchUserOrg();
    if (!data?.org) {
      return false;
    }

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
    if (expiresAt) {
      void saveOfflineWorkspaceLicense({
        userId: user.id,
        org: nextOrg,
        subscription: nextSubscription,
        issuedAt: Date.now(),
        expiresAt,
        durationHours,
        isPlatformAdmin: false,
      });
      // Warm generic static app-shell routes for this sector in the Service Worker
      // so the exact same dashboard & screens open offline even after PC restart.
      if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
        const sectorRoutes: Record<string, string[]> = {
          ac_hvac: ["/dashboard", "/jobs", "/schedule", "/workforce", "/assets", "/teams", "/job-costing", "/customers", "/stock", "/sales", "/bills", "/reports", "/settings/sync"],
          car_sales: ["/dashboard", "/vehicles", "/customers", "/sales", "/bills", "/expenses", "/reports", "/settings/sync"],
          textile: ["/dashboard", "/sales", "/stock", "/stock/rolls", "/stock/cutting", "/stock/dispatch", "/textile/trade-control", "/customers", "/bills", "/reports", "/settings/sync"],
        };
        const routes = sectorRoutes[nextOrg.sector] ?? [
          "/dashboard", "/sales", "/stock", "/bills", "/customers", "/suppliers", "/reports", "/returns", "/expenses", "/settings/sync",
        ];
        navigator.serviceWorker.controller.postMessage({ type: "WARM_SHELLS", routes });
      }
    } else {
      void clearOfflineWorkspaceLicense(user.id);
    }
    return true;
  }, [user]);

  useEffect(() => {
    let cancelled = false;

    if (authLoading) {
      setReady(false);
      return () => {
        cancelled = true;
      };
    }

    setReady(false);
    if (!user) {
      setIsPlatformAdmin(false);
      if (hasExplicitDemoCookie()) {
        setSubscription(loadDemoSubscription());
        setOrg(loadDemoOrg());
      } else {
        // Never silently switch an unauthenticated or session-expired browser into
        // Demo Shop unless the user explicitly opted into demo mode.
        setSubscription(unavailableSubscription);
        setOrg({ id: null, name: "", sector: "grocery", isAuthenticated: false, role: "cashier" });
      }
      setReady(true);
      return () => {
        cancelled = true;
      };
    }

    const restoreFromOfflineLicense = async (): Promise<boolean> => {
      if (!user?.id) return false;
      const license = await loadValidOfflineWorkspaceLicense(user.id);
      if (!license || cancelled) return false;
      setIsPlatformAdmin(license.isPlatformAdmin);
      setOrg(license.org);
      setSubscription(license.subscription);
      return true;
    };

    // Offline-first startup: immediately hydrate from the verified IndexedDB
    // workspace licence (takes ~2ms) so opening the app offline or restarting
    // the PC NEVER hangs on "Loading your workspace...". When online, cloud
    // verification still runs immediately in the background to refresh or revoke.
    void (async () => {
      const restored = await restoreFromOfflineLicense();
      if (cancelled) return;
      if (restored) {
        setReady(true);
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!restored) {
          setOrg((prev) =>
            prev.isAuthenticated && prev.id
              ? prev
              : { id: null, name: "Workspace unavailable", sector: "grocery", isAuthenticated: true, role: "cashier" },
          );
          setSubscription((prev) =>
            !prev.isDemo && prev.status !== "read_only" ? prev : unavailableSubscription,
          );
          setReady(true);
        }
        return;
      }

      try {
        const loaded = await loadFromCloud();
        if (cancelled) return;
        if (!loaded && !restored) {
          setOrg((prev) =>
            prev.isAuthenticated && prev.id
              ? prev
              : { id: null, name: "Workspace unavailable", sector: "grocery", isAuthenticated: true, role: "cashier" },
          );
          setSubscription((prev) =>
            !prev.isDemo && prev.status !== "read_only" ? prev : unavailableSubscription,
          );
        }
        setReady(true);
      } catch {
        if (cancelled) return;
        if (!restored) {
          setOrg((prev) =>
            prev.isAuthenticated && prev.id
              ? prev
              : { id: null, name: "Workspace unavailable", sector: "grocery", isAuthenticated: true, role: "cashier" },
          );
          setSubscription((prev) =>
            !prev.isDemo && prev.status !== "read_only" ? prev : unavailableSubscription,
          );
        }
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, loadFromCloud]);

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

  const effectiveSubscription = useMemo(() => {
    const status = resolveSubscriptionStatus(subscription, clock);
    return status === subscription.status ? subscription : { ...subscription, status };
  }, [subscription, clock]);

  const can = useCallback(
    (feature: FeatureKey) => canAccess(effectiveSubscription, feature, org.sector),
    [effectiveSubscription, org.sector],
  );

  const daysLeftInTrial = useMemo(() => {
    if (effectiveSubscription.status !== "trialing") return null;
    return daysUntil(effectiveSubscription.trialEndsAt, clock);
  }, [effectiveSubscription, clock]);

  const isReadOnly = isReadOnlyStatus(effectiveSubscription.status);
  const orgRole = org.role;

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      ready,
      org,
      subscription: effectiveSubscription,
      isPlatformAdmin,
      orgRole,
      canSeeFinancials: canSeeFinancials(orgRole),
      canManageTeam: canManageTeam(orgRole),
      canAccessShopRoute: (href: string) => sectorAllowsRoute(org.sector, href) && checkShopRoute(orgRole, href),
      canAccessSettingsPath: (pathname: string) => checkSettingsPath(orgRole, pathname),
      can,
      daysLeftInTrial,
      isReadOnly,
      setDemoPlan,
      setDemoBillingCycle,
      refreshOrg: loadFromCloud,
    }),
    [
      ready,
      org,
      effectiveSubscription,
      isPlatformAdmin,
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
