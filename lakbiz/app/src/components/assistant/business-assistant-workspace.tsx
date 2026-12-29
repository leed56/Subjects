"use client";

import { useState } from "react";
import { useAppStore } from "@/lib/store/use-app-store";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { answerBusinessQuestion, type AssistantAnswer } from "@/lib/ai-assistant";

const LABELS = {
  en: {
    title: "LakBiz Business Assistant",
    subtitle: "Permission-aware insights computed strictly from your authorized business records.",
    placeholder: "Ask about today's sales, net profit, fast movers, reorder alerts, or overdue debts...",
    ask: "Ask",
  },
  si: {
    title: "LakBiz ව්‍යාපාරික සහායක",
    subtitle: "ඔබේ අනුමත ව්‍යාපාරික වාර්තා මත පදනම්ව නිවැරදි විශ්ලේෂණ.",
    placeholder: "අද අලෙවිය, ශුද්ධ ලාභය, අඩු තොග හෝ ණය පාරිභෝගිකයින් ගැන විමසන්න...",
    ask: "විමසන්න",
  },
  ta: {
    title: "LakBiz வணிக உதவியாளர்",
    subtitle: "உங்கள் அங்கீகரிக்கப்பட்ட வணிகப் பதிவுகளிலிருந்து துல்லியமான பகுப்பாய்வு.",
    placeholder: "இன்றைய விற்பனை, நிகர லாபம், குறைந்த சரக்கு அல்லது கடன்கள் பற்றி கேளுங்கள்...",
    ask: "கேள்",
  },
} as const;

const SUGGESTED_PROMPTS = [
  "How much did we sell today?",
  "What was our actual net profit last month?",
  "Which products are selling fastest?",
  "Which items should we reorder?",
  "Which customers have overdue debts?",
  "Which products are approaching expiry?",
  "Detect unusual transactions",
];

type ThreadEntry = {
  id: string;
  question: string;
  answer: AssistantAnswer;
};

function nextId(): string {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function BusinessAssistantWorkspace() {
  const { data } = useAppStore();
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];

  const [query, setQuery] = useState("");
  const [thread, setThread] = useState<ThreadEntry[]>([]);

  const runQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const answer = answerBusinessQuestion(trimmed, {
      orgRole: org.role,
      products: data?.products ?? [],
      sales: data?.sales ?? [],
      customers: data?.customers ?? [],
      expenses: [],
    });
    setThread((prev) => [{ id: nextId(), question: trimmed, answer }, ...prev]);
    setQuery("");
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
        <p className="text-sm text-slate-500">{t.subtitle}</p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runQuestion(query);
          }}
          className="flex gap-2"
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.placeholder}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            {t.ask}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => runQuestion(p)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {thread.map((item) => (
          <div key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              {item.question}
            </div>
            <div className="flex items-center gap-2">
              {item.answer.restricted && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  Owner Only
                </span>
              )}
              <h2 className="text-base font-bold text-slate-900">{item.answer.title}</h2>
            </div>
            <p className="text-sm text-slate-600">{item.answer.summary}</p>

            {item.answer.metrics.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                {item.answer.metrics.map((m) => (
                  <div key={m.label} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">{m.label}</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">{m.value}</div>
                  </div>
                ))}
              </div>
            )}

            {item.answer.rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {item.answer.rows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-medium text-slate-900">{r.col1}</td>
                        <td className="px-3 py-2 text-slate-500">{r.col2}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-teal-700">
                          {r.col3}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
        {thread.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center text-sm text-slate-500">
            Select a quick question above or type your own query to run a deterministic analysis on your live organization data.
          </div>
        )}
      </div>
    </div>
  );
}
