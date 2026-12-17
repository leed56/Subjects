"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import type { SectorId } from "@/lib/types";
import { clearSnapshot, clearSnapshotForOtherUser } from "../../public/pos-offline-db.js";
import { createBrowserClient } from "@/lib/supabase/client";
import {
  signInWithEmail,
  signOut,
  signUpWithShop,
} from "@/lib/supabase/auth-actions";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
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

  const refresh = async () => {
    const supabase = createBrowserClient();
    if (!supabase) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const {
        data: { user: u },
      } = await supabase.auth.getUser();
      setUser(u);
    } catch {
      // Network/CORS blocks to Supabase should not break local demo mode.
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    const supabase = createBrowserClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      // Do not call another Supabase Auth API from inside this callback.
      // supabase-js can hold the auth lock while notifying subscribers, so a
      // re-entrant getUser()/getSession() may deadlock login or token refresh.
      // The event already carries the session user; RLS remains the authority
      // for all organization/data authorization after this UI state update.
      //
      // supabase-js re-validates the session (and fires this callback with a
      // freshly-deserialized session/user object) whenever the tab regains
      // visibility/focus, not just on real sign-in/sign-out — e.g. switching
      // to another app and back triggers a TOKEN_REFRESHED event for the
      // *same* signed-in user. Reported bug: every consumer keyed off `user`
      // by object identity (subscription-provider.tsx, app-store-provider.tsx)
      // treated that new-but-equivalent object as a real change and re-ran
      // their "reload everything" effect, which briefly drops the whole app
      // back to the full-page Loading screen. Keep the previous object when
      // the signed-in user hasn't actually changed so identity-sensitive
      // effects downstream don't re-fire on a routine token refresh.
      const nextUser = session?.user ?? null;
      if (_event === "SIGNED_OUT") void clearSnapshot().catch(() => {});
      else if (nextUser) void clearSnapshotForOtherUser(nextUser.id).catch(() => {});
      setUser((prev) => (prev?.id === nextUser?.id ? prev : nextUser));
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    const data = await signInWithEmail(email, password);
    setUser(data.user ?? null);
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
    await clearSnapshot().catch(() => {});
    await signOut();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, signIn, signUp, logout, refresh }}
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
      signIn: async () => {},
      signUp: async () => {},
      logout: async () => {},
      refresh: async () => {},
    };
  }
  return ctx;
}
