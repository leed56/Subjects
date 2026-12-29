"use client";

import { useState } from "react";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import {
  createDefaultHeadOffice,
  formatBranchInvoiceNumber,
  type BranchRecord,
} from "@/lib/branches";

const LABELS = {
  en: {
    title: "Multi-Branch Management",
    subtitle: "Configure head office, additional branches, invoice prefixes, and active branch context. Single-shop workspaces work with zero setup.",
    addBranch: "Add Branch",
  },
  si: {
    title: "බහු-ශාඛා කළමනාකරණය",
    subtitle: "ප්‍රධාන කාර්යාලය, ශාඛා, බිල්පත් අංකන සහ සක්‍රීය ශාඛා මාරුවීම්.",
    addBranch: "ශාඛාවක් එක් කරන්න",
  },
  ta: {
    title: "பல கிளை மேலாண்மை",
    subtitle: "தலைமை அலுவலகம், கிளைகள், பில் எண் முன்னொட்டுகள் மற்றும் கிளை மாற்றம்.",
    addBranch: "கிளையைச் சேர்",
  },
} as const;

function nextId(): string {
  return `br-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson<T>(key: string, val: T) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore
  }
}

export function BranchesWorkspace() {
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];
  const scope = org.id ?? "local";

  const [branches, setBranches] = useState<BranchRecord[]>(() =>
    loadJson(`lakbiz_branches_${scope}`, [createDefaultHeadOffice(org.name || "Main Shop")]),
  );
  const [activeBranchId, setActiveBranchId] = useState<string>(() =>
    loadJson(`lakbiz_active_branch_${scope}`, "head-office"),
  );
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [prefix, setPrefix] = useState("BR1");
  const [managerName, setManagerName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const persistBranches = (next: BranchRecord[]) => {
    setBranches(next);
    saveJson(`lakbiz_branches_${scope}`, next);
  };

  const handleAddBranch = () => {
    if (!name.trim() || !code.trim()) {
      setNotice("Branch name and branch code are required.");
      return;
    }
    const rec: BranchRecord = {
      id: nextId(),
      code: code.trim().toUpperCase(),
      name: name.trim(),
      isHeadOffice: false,
      invoicePrefix: (prefix.trim() || code.trim()).toUpperCase(),
      managerName: managerName.trim() || undefined,
      active: true,
    };
    persistBranches([...branches, rec]);
    setName("");
    setCode("");
    setManagerName("");
    setNotice(`Added branch ${rec.name} (${rec.code}).`);
  };

  const handleSwitchBranch = (branchId: string) => {
    setActiveBranchId(branchId);
    saveJson(`lakbiz_active_branch_${scope}`, branchId);
    const chosen = branches.find((b) => b.id === branchId);
    setNotice(`Active branch switched to ${chosen?.name ?? branchId}.`);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
        <p className="text-sm text-slate-500">{t.subtitle}</p>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {org.role === "owner" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase text-slate-500">{t.addBranch}</div>
          <div className="mt-3 grid gap-2 sm:grid-cols-4">
            <input
              placeholder="Branch name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="Code (e.g. KSL)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="Invoice prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="Branch manager (optional)"
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={handleAddBranch}
            className="mt-3 rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"
          >
            {t.addBranch}
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Code</th>
              <th className="px-4 py-2">Branch Name</th>
              <th className="px-4 py-2">Invoice Format</th>
              <th className="px-4 py-2">Manager</th>
              <th className="px-4 py-2 text-right">Context</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {branches.map((b) => {
              const isActive = b.id === activeBranchId;
              return (
                <tr key={b.id}>
                  <td className="px-4 py-2 font-mono text-xs font-semibold">{b.code}</td>
                  <td className="px-4 py-2 font-medium text-slate-900">
                    {b.name}{" "}
                    {b.isHeadOffice && (
                      <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        HQ
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-slate-600">
                    {formatBranchInvoiceNumber(b.invoicePrefix, 1)}
                  </td>
                  <td className="px-4 py-2 text-xs text-slate-600">{b.managerName ?? "—"}</td>
                  <td className="px-4 py-2 text-right">
                    {isActive ? (
                      <span className="rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-800">
                        Active Branch
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchBranch(b.id)}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Switch
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
