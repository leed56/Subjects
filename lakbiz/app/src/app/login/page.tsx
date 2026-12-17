"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { SiteHeader } from "@/components/site-header";
import { SignOutButton } from "@/components/sign-out-button";
import { withBasePath } from "@/lib/base-path";
import { readSnapshot } from "../../../public/pos-offline-db.js";
import { useLocale } from "@/lib/i18n/locale-provider";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import {
  AuthFlowError,
  isPlatformAdminClient,
  resendConfirmationEmail,
} from "@/lib/supabase/auth-actions";
import { createBrowserClient } from "@/lib/supabase/client";
import { SectorPicker } from "@/components/sector-picker";
import type { SectorId } from "@/lib/types";

type Mode = "signin" | "signup";

export default function LoginPage() {
  const { t, locale } = useLocale();
  const router = useRouter();
  const { signIn, signUp, user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [phone, setPhone] = useState("");
  const [sector, setSector] = useState<SectorId>("grocery");
  const [message, setMessage] = useState("");
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [adminLogin, setAdminLogin] = useState(false);
  const [offlineAvailable, setOfflineAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    void readSnapshot().then(snapshot => {
      if (active) setOfflineAvailable(!!snapshot && snapshot.expiresAt > Date.now());
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const configured = isSupabaseConfigured();
  // Shop/sector provisioning is exclusively a platform-admin operation.
  const adminOnly = true;

  const isAdminDestination = (next: string | null): boolean =>
    next === "/admin" || Boolean(next?.startsWith("/admin/"));

  const safeNextPath = (): string | null => {
    if (typeof window === "undefined") return null;
    const next = new URLSearchParams(window.location.search).get("next");
    if (!next?.startsWith("/") || next.startsWith("//")) return null;
    if (next === "/login" || next.startsWith("/login?") || next.startsWith("/login/")) {
      return null;
    }
    return next;
  };

  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get("next");
    setAdminLogin(isAdminDestination(next));
  }, []);

  useEffect(() => {
    if (!adminLogin || !configured || authLoading) return;
    if (!user) return;
    const supabase = createBrowserClient();
    if (!supabase) return;

    void isPlatformAdminClient(supabase).then((isAdmin) => {
      if (isAdmin) window.location.replace(withBasePath(safeNextPath() ?? "/admin"));
    });
  }, [adminLogin, configured, authLoading, user]);

  // A normal authenticated shop user should never remain on /login. This is
  // independent of the submit handler so an auth-state update cannot leave the
  // stale "already signed in" card visible while another async check settles.
  useEffect(() => {
    if (adminLogin || authLoading || !user) return;
    const next = new URLSearchParams(window.location.search).get("next");
    if (isAdminDestination(next)) return;
    const destination = safeNextPath() ?? "/dashboard";
    window.location.replace(withBasePath(destination));
  }, [adminLogin, authLoading, user]);

  const alreadySignedIn = !!user && !authLoading;
  const continueDestination = safeNextPath() ?? "/dashboard";

  const startDemo = () => {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `lakbiz-demo-mode=1; Path=/; SameSite=Lax${secure}`;
    window.location.assign(withBasePath(safeNextPath() ?? "/dashboard"));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configured) {
      setMessage(t("sub.login_soon"));
      return;
    }
    setLoading(true);
    setMessage("");
    setNeedsEmailConfirm(false);
    try {
      if (mode === "signup") {
        if (adminOnly) {
          setMessage(t("sub.signup_disabled"));
          return;
        }
        if (!shopName.trim()) {
          setMessage(t("sub.shop_required"));
          return;
        }
        await signUp({ email, password, shopName, phone, sector });
        setMessage(t("sub.signup_ok"));
        router.push("/dashboard");
      } else {
        await signIn(email, password);
        // Do not perform another Supabase query between successful auth and
        // navigation. Shop authorization has already been checked by the auth
        // action, while /admin has its own protected gate.
        window.location.assign(withBasePath(safeNextPath() ?? "/dashboard"));
        return;
      }
    } catch (err) {
      if (err instanceof AuthFlowError && err.code === "email_confirmation") {
        setNeedsEmailConfirm(true);
        setMessage(err.message);
      } else if (err instanceof Error) {
        setMessage(err.message);
      } else {
        setMessage(t("sub.login_failed"));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setMessage(t("sub.email_required"));
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      await resendConfirmationEmail(email.trim());
      setNeedsEmailConfirm(true);
      setMessage(t("sub.resend_ok"));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to resend");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`min-h-full ${adminLogin ? "bg-slate-950" : "bg-slate-50"}`}>
      {adminLogin ? (
        <header className="border-b border-slate-800 bg-slate-950 text-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-teal-400">
                LakBiz Platform
              </p>
              <p className="text-lg font-bold">{t("admin.login_title")}</p>
            </div>
            <SignOutButton
              redirectTo="/login?next=/admin"
              className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-medium text-red-300 hover:bg-slate-700"
            />
          </div>
        </header>
      ) : (
        <SiteHeader sticky={false} />
      )}
      <main className={`mx-auto flex flex-col px-4 py-10 sm:py-16 ${mode === "signup" && !adminLogin ? "max-w-2xl" : "max-w-md"}`}>
        <div className="text-center">
          {!adminLogin && !alreadySignedIn && (
            <>
              <h1 className="text-2xl font-bold text-slate-900">{t("sub.login_title")}</h1>
              <p className="mt-2 text-slate-600">
                {configured ? t("sub.login_email_hint") : t("sub.login_subtitle")}
              </p>
            </>
          )}

          {adminLogin && (
            <>
              <h1 className="text-2xl font-bold text-white">{t("admin.login_title")}</h1>
              <p className="mt-2 text-slate-400">{t("admin.login_hint")}</p>
            </>
          )}
        </div>

        {!adminLogin && !user && offlineAvailable && (
          <a href={withBasePath("/pos-offline.html")} className="mt-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-center text-sm font-bold text-teal-900">
            {locale === "si" ? "මෙම උපාංගයේ නොබැඳි බිල්පත් වෙත යන්න" : locale === "ta" ? "இந்தச் சாதனத்தில் இணைப்பில்லா விற்பனைக்குச் செல்லவும்" : "Continue offline checkout on this device"}
          </a>
        )}

        {!adminLogin && !alreadySignedIn && !authLoading && (
          <section className="mt-6 rounded-2xl border border-emerald-200 bg-[linear-gradient(115deg,#ecfdf5_0%,#f8fffd_55%,#eef2ff_100%)] p-4 shadow-sm">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-800">
                  {locale === "si" ? "නියැදි අත්දැකීම" : locale === "ta" ? "மாதிரி அனுபவம்" : "EXPLORE LAKBIZ"}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {locale === "si"
                    ? "නියැදි වෙළඳසැලක් බලන්න. සජීවී වෙළඳසැලේ දත්ත වෙනස් නොවේ."
                    : locale === "ta"
                      ? "மாதிரி கடையைப் பாருங்கள். நேரடி கடைத் தரவு மாறாது."
                      : "Explore a sample shop. Live shop data stays untouched."}
                </p>
              </div>
              <button
                type="button"
                onClick={startDemo}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-extrabold text-white shadow-[0_8px_18px_rgba(4,120,87,0.18)] transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
              >
                {locale === "si" ? "ඩෙමෝව බලන්න" : locale === "ta" ? "டெமோவைப் பார்க்க" : "Try demo"}
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>
        )}

        {alreadySignedIn && (
          adminLogin ? (
            <div
              className="mt-6 rounded-xl border border-slate-800 bg-slate-900 p-6 text-center sm:p-7"
            >
              <p className="text-base font-semibold text-white">
                {t("auth.already_signed_in")}
              </p>
              <p className="mt-1 text-sm text-slate-400">{user?.email}</p>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <button
                  type="button"
                  onClick={() => window.location.assign(withBasePath(continueDestination))}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500"
                >
                  {t("auth.continue_dashboard")}
                </button>
                <SignOutButton
                  redirectTo="/login?next=/admin"
                  label={t("auth.sign_out_other")}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-700 px-4 text-sm font-semibold text-slate-300 hover:bg-slate-800"
                />
              </div>
            </div>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="mt-10 flex flex-col items-center rounded-2xl border border-emerald-100 bg-white px-6 py-10 text-center shadow-sm"
            >
              <span
                aria-hidden="true"
                className="mb-4 h-10 w-10 animate-spin rounded-full border-[3px] border-emerald-100 border-t-emerald-600"
              />
              <p className="text-base font-semibold text-slate-900">
                {locale === "si" ? "ඔබේ වෙළඳසැල විවෘත කරමින්" : locale === "ta" ? "உங்கள் கடையைத் திறக்கிறது" : "Opening your shop"}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {locale === "si"
                  ? "ඔබේ වැඩ අවකාශයට යොමු කරමින්..."
                  : locale === "ta"
                    ? "உங்கள் பணியிடத்திற்குச் செல்கிறது..."
                    : "Taking you to your workspace…"}
              </p>
            </div>
          )
        )}

        {!alreadySignedIn && (
        <div
          className={`mt-6 rounded-xl border p-6 shadow-sm sm:p-7 ${
            adminLogin ? "border-slate-800 bg-slate-900" : "border-slate-200 bg-white"
          }`}
        >
          {message && (
            <div className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {message}
              {needsEmailConfirm && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading || !email.trim()}
                  className="mt-3 block w-full rounded-lg border border-amber-300 bg-white py-2 text-sm font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                >
                  {t("sub.resend_email")}
                </button>
              )}
            </div>
          )}

          {adminOnly && (
            <p className="mb-4 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
              {t("sub.admin_created_shops")}
            </p>
          )}

          {!(adminOnly || adminLogin) && (
            <div className="mb-6 flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode("signin")}
                className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
                  mode === "signin" ? "bg-white text-teal-800 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t("sub.sign_in")}
              </button>
              <button
                type="button"
                onClick={() => setMode("signup")}
                className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
                  mode === "signup" ? "bg-white text-teal-800 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t("sub.create_shop")}
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <>
                <SectorPicker value={sector} onChange={setSector} />
                <label className="block text-sm">
                  {t("sub.shop_name")} *
                  <input
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
                <label className="block text-sm">
                  {t("sub.phone")}
                  <input
                    type="tel"
                    placeholder="07X XXX XXXX"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
              </>
            )}
            <label className={`block text-sm ${adminLogin ? "text-slate-300" : ""}`}>
              {t("sub.email")} *
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`mt-1 w-full rounded-lg border px-3 py-2.5 ${
                  adminLogin
                    ? "border-slate-700 bg-slate-950 text-white placeholder:text-slate-500"
                    : "border-slate-300"
                }`}
                placeholder={adminLogin ? "admin@lakbiz.lk" : undefined}
              />
            </label>
            <label className={`block text-sm ${adminLogin ? "text-slate-300" : ""}`}>
              {t("sub.password")} *
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`mt-1 w-full rounded-lg border px-3 py-2.5 ${
                  adminLogin
                    ? "border-slate-700 bg-slate-950 text-white"
                    : "border-slate-300"
                }`}
              />
            </label>

            <button
              type="submit"
              disabled={loading}
              className={`w-full rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${
                adminLogin
                  ? "bg-teal-600 hover:bg-teal-500"
                  : "bg-teal-700 hover:bg-teal-800"
              }`}
            >
              {loading
                ? t("auth.signing_in")
                : mode === "signup"
                  ? t("sub.create_account")
                  : t("sub.sign_in")}
            </button>
          </form>
        </div>
        )}

        {!adminLogin && !alreadySignedIn && (
          <p className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-center text-sm text-slate-600">
            {t("sub.need_access")}
          </p>
        )}

        <p className="mt-6 text-center text-xs text-slate-500">
          {!adminLogin ? (
            <>
              <Link href="/login?next=/admin" className="text-teal-700 underline">
                {t("admin.login_title")}
              </Link>
              {" · "}
              <Link href="/settings/plans" className="text-teal-700 underline">
                {t("sub.title")}
              </Link>
            </>
          ) : (
            <Link href="/login" className="text-teal-400 underline">
              {t("sub.login_title")}
            </Link>
          )}
        </p>
      </main>
    </div>
  );
}
