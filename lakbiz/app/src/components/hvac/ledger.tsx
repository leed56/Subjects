"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { createBrowserClient } from "@/lib/supabase/client";
import { fetchAllPages } from "@/lib/supabase/pagination";
import { invoices, validatePosting, type Posting } from "@/lib/hvac";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { useLocale } from "@/lib/i18n/locale-provider";

export function useWords() {
  const { locale } = useLocale();
  return (en: string, si: string, ta: string) => (locale === "si" ? si : locale === "ta" ? ta : en);
}

export function useLedger() {
  const { org, orgRole, subscription, can } = useSubscription();
  const access = useWriteAccess();
  const online = useOnlineStatus();
  const canWrite = access.canWrite;
  const enabled = org.sector === "ac_hvac" && orgRole === "owner" && can("ac_jobs");
  const demo = !org.isAuthenticated && subscription.isDemo;
  const scope = enabled ? (demo ? "lakbiz-hvac-demo:" + (org.id || org.name) : org.id) : null;
  const [state, setState] = useState<{ scope: string; events: Posting[]; failed: boolean }>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!scope) return;
    const request = ++seq.current;
    try {
      let events: Posting[];
      if (demo) events = JSON.parse(localStorage.getItem(scope) || "[]");
      else {
        const db = createBrowserClient();
        if (!db) throw Error();
        const result = await fetchAllPages<Posting>((a, b) =>
          db
            .from("hvac_invoice_events")
            .select("*")
            .eq("organization_id", scope)
            .order("posted_at")
            .order("id")
            .range(a, b),
        );
        if (result.error) throw Error();
        events = result.data ?? [];
      }
      invoices(events);
      if (seq.current === request) setState({ scope, events, failed: false });
    } catch {
      if (seq.current === request) setState({ scope, events: [], failed: true });
    }
  }, [scope, demo]);
  useEffect(() => {
    void reload();
    window.addEventListener("focus", reload);
    window.addEventListener("hvac-posted", reload);
    const refresh = (e: StorageEvent) => {
      if (e.key === scope) void reload();
    };
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener("hvac-posted", reload);
      window.removeEventListener("storage", refresh);
    };
  }, [reload, scope]);
  const current = state?.scope === scope ? state : undefined;
  const register = useMemo(() => invoices(current?.events ?? []), [current]);
  const ready = !!current && !current.failed && (online || demo);
  async function post(e: Posting) {
    if (
      lock.current ||
      (!online && !demo) ||
      !canWrite ||
      !ready ||
      !scope ||
      !current ||
      !validatePosting(e, current.events)
    )
      return false;
    lock.current = true;
    setBusy(true);
    try {
      if (demo) {
        const save = () => {
          const rows: Posting[] = JSON.parse(localStorage.getItem(scope) || "[]");
          if (!validatePosting(e, rows)) throw Error();
          localStorage.setItem(scope, JSON.stringify([...rows, e]));
        };
        if (navigator.locks) await navigator.locks.request(scope, save);
        else save();
      } else {
        const db = createBrowserClient();
        if (!db) throw Error();
        const { error } = await db.rpc("post_hvac_event", {
          p_org: scope,
          p_job: e.job_id,
          p_id: e.id,
          p_version: e.version - 1,
          p_kind: e.kind,
          p_amount: e.amount,
          p_reference: e.reference,
          p_original: e.original,
          p_preview: e.snapshot && {
            ...e.snapshot,
            items: e.snapshot.items.map((i) => ({
              ...i,
              unit: i.unit ?? null,
              discount: i.discount ?? null,
            })),
          },
        });
        if (error) throw Error();
      }
      window.dispatchEvent(new Event("hvac-posted"));
      return true;
    } catch {
      return false;
    } finally {
      await reload();
      lock.current = false;
      setBusy(false);
    }
  }
  return { enabled, ready, failed: current?.failed, register, post, busy, reload, canWrite, demo, online };
}
export type Ledger = ReturnType<typeof useLedger>;
export function LedgerStatus({ ledger: l }: { ledger: Ledger }) {
  const w = useWords();
  const { t } = useLocale();
  if (!l.enabled) return null;
  if (!l.online && !l.demo)
    return (
      <p className="hv-note">
        {w(
          "Connect to verify invoices and record payments.",
          "ගෙවීම් සටහන් කිරීමට සම්බන්ධ වන්න.",
          "கட்டணத்தைப் பதிவு செய்ய இணைக்கவும்.",
        )}
      </p>
    );
  if (l.ready) return null;
  return (
    <div role="status" className="hv-note">
      {l.failed ? (
        <>
          {w(
            "Invoice history unavailable. Posting is paused.",
            "ඉන්වොයිසි ලබාගත නොහැක. ගනුදෙනු නවතා ඇත.",
            "விலைப்பட்டியல் கிடைக்கவில்லை. பதிவுகள் நிறுத்தப்பட்டன.",
          )}{" "}
          <button className="hv-link" onClick={l.reload}>
            {w("Retry", "නැවත", "மீண்டும்")}
          </button>
        </>
      ) : (
        t("common.loading")
      )}
    </div>
  );
}
