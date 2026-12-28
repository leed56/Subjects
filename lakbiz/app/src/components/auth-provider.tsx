"use client";

import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import type { SectorId } from "@/lib/types";
import { clearSnapshot, clearSnapshotForOtherUser } from "../../public/pos-offline-db.js";
import { clearOfflineWorkspaceLicense, clearWorkspaceFromIdb } from "@/lib/offline/workspace-db";
import {
  clearDemoSessionArtifacts,
  isDefinitiveAuthRejection,
} from "@/lib/auth/demo-cookie";
import { readRememberedSessionUser, clearRememberedSessionCookies } from "@/lib/auth/remembered-session";
import { createBrowserClient } from "@/lib/supabase/client";
import {
  signInWithEmail,
  signOut,
  signUpWithShop,
} from "@/lib/supabase/auth-actions";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  verifiedOnline: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    email: string;
    password: string;
    shopName: string;
    phone?: string;
    sector: SectorId;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifiedOnline, setVerifiedOnline] = useState(false);
  const generation = useRef(0);
  const signedOut = useRef(false);

  const keepUser = useCallback((next: User | null) => {
    setUser(prev => prev?.id === next?.id && prev?.email === next?.email ? prev : next);
    if (next) clearDemoSessionArtifacts();
  }, []);

  const revokeLocalAccess = useCallback(async () => {
    await Promise.all([
      clearSnapshot().catch(() => {}),
      clearOfflineWorkspaceLicense().catch(() => {}),
    ]);
  }, []);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    const current = () => request === generation.current && !signedOut.current;
    if (signedOut.current) return;
    const remembered = readRememberedSessionUser();
    // An expired access token is normal after a PC restart. Do not call
    // getSession() offline (it would attempt a refresh and can return null).
    // Restore identity from the same persistent cookie; SubscriptionProvider
    // separately validates the pre-existing, time-limited workspace licence.
    if (remembered) {
      keepUser(remembered);
      setLoading(false);
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (current()) {
        keepUser(remembered);
        setVerifiedOnline(false);
        setLoading(false);
      }
      return;
    }
    const supabase = createBrowserClient();
    if (!supabase) {
      if (current()) {
        keepUser(null);
        setVerifiedOnline(false);
        setLoading(false);
      }
      return;
    }
    try {
      const { data: { user: verified }, error } = await supabase.auth.getUser();
      if (!current()) return;
      if (verified && !error) {
        keepUser(verified);
        setVerifiedOnline(true);
      } else if (isDefinitiveAuthRejection(error)) {
        clearRememberedSessionCookies();
        keepUser(null);
        setVerifiedOnline(false);
        await revokeLocalAccess();
      } else {
        // Network/proxy/refresh race: preserve the existing cookie identity,
        // but do not grant cloud privileges from an unverified token.
        keepUser(readRememberedSessionUser() ?? remembered);
        setVerifiedOnline(false);
      }
    } catch (error) {
      if (!current()) return;
      setVerifiedOnline(false);
      if (isDefinitiveAuthRejection(error)) {
        clearRememberedSessionCookies();
        keepUser(null);
        await revokeLocalAccess();
      } else keepUser(readRememberedSessionUser() ?? remembered);
    } finally {
      if (current()) setLoading(false);
    }
  }, [keepUser, revokeLocalAccess]);

  useEffect(() => {
    void refresh();
    const supabase = createBrowserClient();
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      // Initial empty session may be an expired token on an offline restart.
      // Never erase its valid device licence merely because refresh cannot run.
      if (event === "INITIAL_SESSION") {
        if (session?.user && !signedOut.current) keepUser(session.user);
        return;
      }
      if (event === "SIGNED_OUT") {
        signedOut.current = true;
        ++generation.current;
        keepUser(null);
        setVerifiedOnline(false);
        setLoading(false);
        void revokeLocalAccess();
        return;
      }
      if (session?.user && !signedOut.current) {
        keepUser(session.user);
        void clearSnapshotForOtherUser(session.user.id).catch(() => {});
        if (event === "TOKEN_REFRESHED" && navigator.onLine) setVerifiedOnline(true);
        setLoading(false);
      }
    }).data.subscription;
    const offline = () => { ++generation.current; setVerifiedOnline(false); setLoading(false); };
    const reconnect = () => { if (navigator.onLine) void refresh(); };
    const visible = () => { if (document.visibilityState === "visible") reconnect(); };
    // Online revalidation is automatic, including after waking a till or
    // reconnecting the router. No password prompt for routine token renewal.
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(reconnect, 5 * 60 * 1000);
    return () => {
      ++generation.current;
      subscription?.unsubscribe();
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
    };
  }, [refresh, keepUser, revokeLocalAccess]);

  const signIn = async (email: string, password: string) => {
    ++generation.current;
    signedOut.current = false;
    const data = await signInWithEmail(email, password);
    keepUser(data.user ?? null);
    setVerifiedOnline(!!data.user);
    setLoading(false);
  };

  const signUp = async (input: {
    email: string;
    password: string;
    shopName: string;
    phone?: string;
    sector: SectorId;
  }) => {
    await signUpWithShop(input);
    await refresh();
  };

  const logout = async () => {
    signedOut.current = true;
    ++generation.current;
    keepUser(null);
    setVerifiedOnline(false);
    setLoading(false);
    // Prevent token refresh from restoring the cookie after explicit logout.
    await createBrowserClient()?.auth.stopAutoRefresh();
    if (!navigator.onLine) clearRememberedSessionCookies();
    await revokeLocalAccess();
    await clearWorkspaceFromIdb().catch(() => {});
    try { if (navigator.onLine) await signOut(); }
    finally { clearRememberedSessionCookies(); }
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, verifiedOnline, signIn, signUp, logout, refresh }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      loading: false,
      verifiedOnline: false,
      signIn: async () => {},
      signUp: async () => {},
      logout: async () => {},
      refresh: async () => {},
    };
  }
  return ctx;
}
