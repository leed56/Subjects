"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { SettingsNav } from "@/components/settings/settings-nav";
import { ProCard, ProLoadingState, ProMain, ProPageHeader } from "@/components/ui/pro-shell";
import { ConfirmDialog, Dialog, Drawer, DrawerFooter } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/components/auth-provider";
import { withBasePath } from "@/lib/base-path";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { getPlan } from "@/lib/subscription/plans";
import type { OrgRole } from "@/lib/subscription/types";
import { sectorAllowsTeamRole } from "@/lib/sector-features";

const EDITABLE_ROLES: OrgRole[] = ["data_entry", "cashier", "technician", "manager"];

// Grounded in org-role/permissions.ts's actual route tables, not marketing
// copy — SHOP_STAFF_ROUTES/MANAGER_ROUTES/DATA_ENTRY_ROUTES/TECHNICIAN_ROUTES
// and FINANCIAL_ROLES = ["owner"] only. So an owner deciding what to grant
// sees the real access boundary before creating a login, not a guess.
const ROLE_DESCRIPTION_KEYS: Record<OrgRole, string> = {
  owner: "team.role_desc_owner",
  manager: "team.role_desc_manager",
  data_entry: "team.role_desc_data_entry",
  cashier: "team.role_desc_cashier",
  technician: "team.role_desc_technician",
};

const NON_HVAC_ROLE_DESCRIPTIONS = {
  si: {
    manager: "දෛනික විකුණුම්, තොග සහ ගනුදෙනුකරු කටයුතු පාලනය කරයි. මූල්‍ය වාර්තා හිමිකරුට පමණි.",
    data_entry: "විකුණුම්, තොග සහ ගනුදෙනුකරු තොරතුරු සටහන් කරයි. හිමිකරුගේ මූල්‍ය වාර්තා ලබා ගත නොහැක.",
    cashier: "විකුණුම්, තොග, ගනුදෙනුකරුවන් සහ බිල්පත් සඳහා ප්‍රවේශය.",
  },
  en: {
    manager: "Manage daily sales, stock and customer operations. Financial reports are owner-only.",
    data_entry: "Record sales, stock and customer details. Owner financial reports are restricted.",
    cashier: "Access sales, stock, customers and bills.",
  },
  ta: {
    manager:
      "தினசரி விற்பனை, சரக்கு மற்றும் வாடிக்கையாளர் பணிகளை நிர்வகிக்கலாம். நிதி அறிக்கைகள் உரிமையாளருக்கு மட்டும்.",
    data_entry:
      "விற்பனை, சரக்கு மற்றும் வாடிக்கையாளர் விவரங்களைப் பதிவு செய்யலாம். உரிமையாளரின் நிதி அறிக்கைகளை அணுக முடியாது.",
    cashier: "விற்பனை, சரக்கு, வாடிக்கையாளர்கள் மற்றும் பில்களுக்கான அணுகல்.",
  },
};

type MemberRow = {
  userId: string;
  email: string | null;
  role: OrgRole;
  createdAt: string;
};

export default function TeamSettingsPage() {
  const { t, locale } = useLocale();
  const { canManageTeam, org, can, ready, subscription } = useSubscription();
  const w = (en: string, si: string, ta: string) => (locale === "si" ? si : locale === "ta" ? ta : en);
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState("");
  const loadSequence = useRef(0);
  const teamScope = useRef(org.id);
  teamScope.current = org.id;
  const userLimit =
    getPlan(subscription.planId).maxUsers + subscription.addons.filter((a) => a === "extra_user").length;
  const { canWrite, disabledHint } = useWriteAccess();
  const editableRoles = EDITABLE_ROLES.filter(
    (role) => sectorAllowsTeamRole(org.sector, role) && (role !== "technician" || can("ac_jobs")),
  );
  const { user } = useAuth();
  const { toast } = useToast();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<OrgRole>("data_entry");
  const roleDescription =
    org.sector !== "ac_hvac" && (role === "manager" || role === "data_entry" || role === "cashier")
      ? NON_HVAC_ROLE_DESCRIPTIONS[locale][role]
      : t(ROLE_DESCRIPTION_KEYS[role]);
  const [submitting, setSubmitting] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MemberRow | null>(null);
  const [removing, setRemoving] = useState(false);
  // Reset-password: the API already supported action: "reset_password"
  // (create-team-member.ts's resetTeamMemberPassword) — there was just no
  // UI calling it, so an owner had no way to help a staff member back into
  // a login besides removing and re-creating the whole account.
  const [resetTarget, setResetTarget] = useState<MemberRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetError, setResetError] = useState("");

  const load = useCallback(() => {
    const sequence = ++loadSequence.current;
    const expectedOrg = org.id;
    setLoading(true);
    setLoadError("");
    void fetch(withBasePath("/api/settings/team"))
      .then((r) => r.json())
      .then((json: { ok?: boolean; members?: MemberRow[]; error?: string }) => {
        if (sequence !== loadSequence.current || teamScope.current !== expectedOrg) return;
        if (json.ok && json.members) setMembers(json.members);
        else setLoadError(json.error ?? t("team.load_error"));
      })
      .catch(() => {
        if (sequence === loadSequence.current && teamScope.current === expectedOrg)
          setLoadError(t("team.load_error"));
      })
      .finally(() => {
        if (sequence === loadSequence.current && teamScope.current === expectedOrg) setLoading(false);
      });
  }, [t, org.id]);

  useEffect(() => {
    if (canManageTeam) load();
    return () => {
      loadSequence.current += 1;
    };
  }, [canManageTeam, load]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!canWrite || submitting) return;
    if (members.some((m) => m.email?.toLowerCase() === email.trim().toLowerCase())) {
      setMessage(
        w(
          "This member already exists. Use Reset password in the directory.",
          "මෙම සාමාජිකයා දැනටමත් ඇත. මුරපදය නැවත සකසන්න.",
          "இந்த உறுப்பினர் ஏற்கனவே உள்ளார். கடவுச்சொல்லை மீட்டமைக்கவும்.",
        ),
      );
      return;
    }
    // Credentials for this login are handed to the staff member off-screen
    // (there's no "reset password" flow yet) — a typo here silently hands
    // them a login they can't use, with no way for either side to notice
    // until they try to sign in. Catching the mismatch before it's ever
    // sent is the whole point; the server never sees a typo'd password.
    if (password !== confirmPassword) {
      setMessage(t("team.password_mismatch"));
      return;
    }
    setSubmitting(true);
    setMessage("");
    let json: { ok?: boolean; error?: string };
    try {
      const res = await fetch(withBasePath("/api/settings/team"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });
      json = await res.json();
    } catch {
      json = { error: t("team.create_failed") };
    } finally {
      setSubmitting(false);
    }
    if (!json.ok) {
      setMessage(json.error ?? t("team.create_failed"));
      return;
    }
    setMessage(t("team.create_ok"));
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setAddOpen(false);
    load();
  };

  const teamRequest = async (body: Record<string, unknown>): Promise<{ ok?: boolean; error?: string }> => {
    try {
      const res = await fetch(withBasePath("/api/settings/team"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return await res.json();
    } catch {
      return { error: t("common.save_failed") };
    }
  };

  const handleRoleChange = async (memberUserId: string, nextRole: OrgRole) => {
    if (!canWrite || updatingUserId) return;
    setUpdatingUserId(memberUserId);
    const json = await teamRequest({ action: "update_role", userId: memberUserId, role: nextRole });
    setUpdatingUserId(null);
    if (!json.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: json.error });
      return;
    }
    setMembers((prev) => prev.map((m) => (m.userId === memberUserId ? { ...m, role: nextRole } : m)));
    toast({ tone: "success", title: t("common.update") });
  };

  const confirmRemove = async () => {
    if (!canWrite || !removeTarget || removing) return;
    setRemoving(true);
    const json = await teamRequest({ action: "remove_member", userId: removeTarget.userId });
    setRemoving(false);
    if (!json.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: json.error });
      return;
    }
    setMembers((prev) => prev.filter((m) => m.userId !== removeTarget.userId));
    toast({ tone: "success", title: t("common.delete"), description: removeTarget.email ?? undefined });
    setRemoveTarget(null);
  };

  const openReset = (m: MemberRow) => {
    setResetTarget(m);
    setResetPassword("");
    setResetConfirmPassword("");
    setResetError("");
  };

  const confirmReset = async () => {
    if (!canWrite || !resetTarget || resettingPassword) return;
    if (resetPassword !== resetConfirmPassword) {
      setResetError(t("team.password_mismatch"));
      return;
    }
    if (!resetTarget.email) {
      setResetError(t("team.reset_no_email"));
      return;
    }
    setResettingPassword(true);
    setResetError("");
    const json = await teamRequest({
      action: "reset_password",
      email: resetTarget.email,
      password: resetPassword,
    });
    setResettingPassword(false);
    if (!json.ok) {
      setResetError(json.error ?? t("common.save_failed"));
      return;
    }
    toast({ tone: "success", title: t("team.reset_ok"), description: resetTarget.email ?? undefined });
    setResetTarget(null);
  };

  if (!ready)
    return (
      <AppShell>
        <ProMain>
          <ProLoadingState label={t("common.loading")} />
        </ProMain>
      </AppShell>
    );
  if (!canManageTeam) {
    return (
      <AppShell>
        <ProMain>
          <p className="text-sm font-semibold text-slate-600">{t("team.owner_only")}</p>
        </ProMain>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <ProMain>
        <ProPageHeader
          eyebrow={t("team.eyebrow")}
          title={t("team.title")}
          description={w(
            "Manage staff access and roles for your workspace.",
            "කාර්ය මණ්ඩල ප්‍රවේශය සහ භූමිකා කළමනාකරණය කරන්න.",
            "பணியாளர் அணுகலையும் பங்குகளையும் நிர்வகிக்கவும்.",
          )}
          actions={
            <button
              type="button"
              className="hv-btn primary"
              disabled={!canWrite || loading || !!loadError}
              onClick={() => {
                setMessage("");
                setEmail("");
                setPassword("");
                setConfirmPassword("");
                setRole("data_entry");
                setAddOpen(true);
              }}
            >
              {w("+ Add member", "+ සාමාජිකයෙක්", "+ உறுப்பினர்")}
            </button>
          }
        />
        <SettingsNav />

        {message && !addOpen && (
          <div className="mb-5 rounded-2xl border border-teal-100 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">
            {message}
          </div>
        )}

        {!canWrite && (
          <p role="status" className="mb-4 text-sm font-semibold text-amber-800">
            {disabledHint}
          </p>
        )}
        <div className="mb-5 hv-strip hv-team-summary">
          <span>
            {w("Team members", "කණ්ඩායම", "குழு உறுப்பினர்கள்")}{" "}
            <b>
              {loading || loadError ? "—" : members.length} / {userLimit}
            </b>
          </span>
          <span>
            {w("Owners", "හිමිකරුවන්", "உரிமையாளர்கள்")}{" "}
            <b>{loading || loadError ? "—" : members.filter((m) => m.role === "owner").length}</b>
          </span>
          <span>
            {w("Staff", "කාර්ය මණ්ඩලය", "பணியாளர்கள்")}{" "}
            <b>{loading || loadError ? "—" : members.filter((m) => m.role !== "owner").length}</b>
          </span>
        </div>
        <section className="min-w-0">
          <ProCard
            title={t("team.members_title")}
            action={
              <button type="button" className="hv-btn" onClick={load} disabled={loading}>
                {w("Refresh", "නැවත බලන්න", "புதுப்பி")}
              </button>
            }
          >
            <input
              type="search"
              aria-label={w("Find team member", "සාමාජිකයෙක් සොයන්න", "உறுப்பினரைத் தேடு")}
              placeholder={w("Search by email or role…", "ඊමේල් හෝ භූමිකාව…", "மின்னஞ்சல் அல்லது பங்கு…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="hv-field team-search mb-4 w-full"
            />
            {loadError && (
              <p role="alert" className="hv-note mb-3">
                {loadError}
              </p>
            )}
            {loading ? (
              <ProLoadingState label={t("common.loading")} />
            ) : (
              <ul className="divide-y divide-slate-200">
                {!members.some((m) =>
                  `${m.email ?? ""} ${t(`team.role_${m.role}`)}`
                    .toLowerCase()
                    .includes(search.trim().toLowerCase()),
                ) &&
                  !loadError && (
                    <li className="hv-empty">
                      {w("No matching members", "සාමාජිකයන් නැත", "உறுப்பினர்கள் இல்லை")}
                    </li>
                  )}
                {members
                  .filter((m) =>
                    `${m.email ?? ""} ${t(`team.role_${m.role}`)}`
                      .toLowerCase()
                      .includes(search.trim().toLowerCase()),
                  )
                  .map((m) => {
                    const isSelf = m.userId === user?.id;
                    const isOwner = m.role === "owner";
                    return (
                      <li
                        key={m.userId}
                        className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-teal-50 font-bold text-teal-800"
                          >
                            {(m.email ?? "?").slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="break-words font-bold text-slate-900">
                              {m.email ?? m.userId.slice(0, 8)}{" "}
                              {isSelf && (
                                <small className="font-medium text-slate-500">
                                  ({w("You", "ඔබ", "நீங்கள்")})
                                </small>
                              )}
                            </p>
                            <span className="hv-pill">{t(`team.role_${m.role}`)}</span>
                            {m.createdAt && (
                              <small className="ml-2 text-slate-600">
                                {w("Joined", "එක්වූ දිනය", "சேர்ந்த நாள்")}{" "}
                                {new Date(m.createdAt).toLocaleDateString(
                                  locale === "en" ? "en-GB" : locale + "-LK",
                                )}
                              </small>
                            )}
                          </div>
                        </div>
                        {!isSelf && !isOwner && (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={m.role}
                              disabled={!canWrite || updatingUserId === m.userId}
                              aria-label={t("team.role")}
                              onChange={(e) => void handleRoleChange(m.userId, e.target.value as OrgRole)}
                              className="h-9 rounded-lg border border-slate-200 px-2 text-xs font-semibold disabled:opacity-50"
                            >
                              {!editableRoles.includes(m.role) && (
                                <option value={m.role} disabled>
                                  {t(`team.role_${m.role}`)}
                                </option>
                              )}
                              {editableRoles.map((r) => (
                                <option key={r} value={r}>
                                  {t(`team.role_${r}`)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => openReset(m)}
                              disabled={!canWrite || !m.email}
                              title={m.email ? undefined : t("team.reset_no_email")}
                              className="text-xs font-semibold text-teal-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:no-underline"
                            >
                              {t("team.reset_password")}
                            </button>
                            <button
                              type="button"
                              disabled={!canWrite}
                              onClick={() => setRemoveTarget(m)}
                              className="text-xs font-semibold text-rose-600 hover:underline"
                            >
                              {t("team.remove")}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </ProCard>
        </section>

        <Drawer
          open={addOpen}
          onClose={() => {
            if (!submitting) {
              setAddOpen(false);
              setPassword("");
              setConfirmPassword("");
              setMessage("");
            }
          }}
          title={w("Add staff member", "කාර්ය මණ්ඩල සාමාජිකයෙක් එක් කරන්න", "பணியாளரைச் சேர்க்கவும்")}
          size="md"
          footer={
            <DrawerFooter
              primaryLabel={submitting ? t("common.saving") : t("team.create_btn")}
              primaryType="submit"
              primaryForm="new-team-member"
              primaryDisabled={
                !canWrite ||
                submitting ||
                !email.trim() ||
                password.length < 8 ||
                password !== confirmPassword
              }
              cancelLabel={t("common.cancel")}
              onCancel={() => {
                if (!submitting) {
                  setAddOpen(false);
                  setPassword("");
                  setConfirmPassword("");
                  setMessage("");
                }
              }}
            />
          }
        >
          <p className="hv-note mb-4">
            {w(
              "LakBiz creates a staff login immediately. Share credentials privately. Existing members can reset their password from the directory.",
              "LakBiz පිවිසුමක් සාදයි. මුරපදය පෞද්ගලිකව ලබා දෙන්න.",
              "LakBiz உடனடியாக உள்நுழைவை உருவாக்கும். கடவுச்சொல்லை தனிப்பட்ட முறையில் பகிரவும்.",
            )}
          </p>
          {message && (
            <p className="hv-note mb-3" role="alert">
              {message}
            </p>
          )}
          <form onSubmit={handleCreateUser} id="new-team-member" autoComplete="off" className="space-y-4">
            <label className="block text-sm font-bold text-slate-700">
              {t("team.email")}
              <input
                type="email"
                autoComplete="section-new-staff email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              {t("team.password")}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              {t("team.confirm_password")}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={confirmPassword.length > 0 && confirmPassword !== password}
                className={`mt-1 h-11 w-full rounded-xl border px-3 text-sm font-semibold ${
                  confirmPassword.length > 0 && confirmPassword !== password
                    ? "border-rose-300 focus:border-rose-400"
                    : "border-slate-200"
                }`}
              />
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <span className="mt-1 block text-xs font-semibold text-rose-600">
                  {t("team.password_mismatch")}
                </span>
              )}
            </label>
            <label className="block text-sm font-bold text-slate-700">
              {t("team.role")}
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as OrgRole)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
              >
                {editableRoles.map((r) => (
                  <option key={r} value={r}>
                    {t(`team.role_${r}`)}
                  </option>
                ))}
              </select>
              <span className="mt-1.5 block text-xs font-medium leading-4 text-slate-500">
                {roleDescription}
              </span>
            </label>
          </form>
        </Drawer>

        <ConfirmDialog
          open={!!removeTarget}
          title={t("team.remove_confirm_title")}
          description={removeTarget?.email ?? undefined}
          tone="danger"
          confirmLabel={t("team.remove")}
          cancelLabel={t("common.cancel")}
          loading={removing}
          onConfirm={() => void confirmRemove()}
          onClose={() => setRemoveTarget(null)}
        />

        <Dialog
          open={!!resetTarget}
          onClose={() => setResetTarget(null)}
          title={t("team.reset_password")}
          description={resetTarget?.email ?? undefined}
          footer={
            <>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void confirmReset()}
                disabled={
                  resettingPassword || resetPassword.length < 8 || resetPassword !== resetConfirmPassword
                }
                className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {resettingPassword ? t("common.saving") : t("team.reset_password")}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            {resetError && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {resetError}
              </p>
            )}
            <label className="block text-sm font-bold text-slate-700">
              {t("team.password")}
              <input
                type="password"
                minLength={8}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              {t("team.confirm_password")}
              <input
                type="password"
                minLength={8}
                value={resetConfirmPassword}
                onChange={(e) => setResetConfirmPassword(e.target.value)}
                aria-invalid={resetConfirmPassword.length > 0 && resetConfirmPassword !== resetPassword}
                className={`mt-1 h-11 w-full rounded-xl border px-3 text-sm font-semibold ${
                  resetConfirmPassword.length > 0 && resetConfirmPassword !== resetPassword
                    ? "border-rose-300"
                    : "border-slate-200"
                }`}
              />
              {resetConfirmPassword.length > 0 && resetConfirmPassword !== resetPassword && (
                <span className="mt-1 block text-xs font-semibold text-rose-600">
                  {t("team.password_mismatch")}
                </span>
              )}
            </label>
          </div>
        </Dialog>

        <p className="mt-6 text-center text-sm text-slate-500">
          <Link href="/dashboard" className="text-teal-700 underline">
            {t("team.back_dash")}
          </Link>
        </p>
      </ProMain>
    </AppShell>
  );
}
