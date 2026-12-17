"use client";

import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { ProCard, ProMain } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";

export function WorkspaceSignInRequired() {
  const { locale } = useLocale();
  const copy = locale === "si" ? {
    title: "ව්‍යාපාර ගිණුමට පිවිසෙන්න", description: "මෙම මෙවලම භාවිත කිරීමට ඔබේ ව්‍යාපාර ගිණුමට පිවිසෙන්න.", action: "පිවිසෙන්න",
  } : locale === "ta" ? {
    title: "வணிகக் கணக்கில் உள்நுழையவும்", description: "இந்தக் கருவியைப் பயன்படுத்த உங்கள் வணிகக் கணக்கில் உள்நுழையவும்.", action: "உள்நுழைய",
  } : {
    title: "Business sign in required", description: "Sign in to your business workspace to use this tool.", action: "Sign in",
  };
  return <AppShell><ProMain><ProCard title={copy.title}>
    <p className="text-sm leading-6 text-slate-600">{copy.description}</p>
    <Link href="/login" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700">{copy.action}</Link>
  </ProCard></ProMain></AppShell>;
}
