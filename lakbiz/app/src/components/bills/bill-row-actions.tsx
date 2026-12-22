"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MessageSendButton } from "@/components/messaging/message-send-button";
import { ActionMenu } from "@/components/ui/primitives";
import { useLocale } from "@/lib/i18n/locale-provider";
import type { AppData, Sale } from "@/lib/store/types";

export function BillRowActions({ sale, business, phone, canReturn, onQuickPrint }: {
  sale: Sale; business: AppData["business"]; phone?: string; canReturn: boolean; onQuickPrint?: (sale: Sale) => void;
}) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [message, setMessage] = useState<"receipt" | "quote" | null>(null);
  const view = locale === "si" ? "බලන්න" : locale === "ta" ? "பார்" : "View";
  const send = locale === "si" ? "පණිවිඩය" : locale === "ta" ? "செய்தி" : "Message";
  const recordReturn = locale === "si" ? "ආපසු භාරදීම සටහන් කරන්න" : locale === "ta" ? "திரும்பப் பெறுதலைப் பதிவு செய்" : "Record return";
  const context = { type: "sale" as const, sale, business };
  return (
    <div className="flex items-center justify-end gap-2">
      <Link
        href={`/bills/${sale.id}`}
        onClick={(e) => {
          if (onQuickPrint && typeof navigator !== "undefined" && navigator.onLine === false) {
            e.preventDefault();
            onQuickPrint(sale);
          }
        }}
        className="inline-flex min-h-10 items-center px-2 text-sm font-bold text-teal-700 hover:underline"
      >
        {view}
      </Link>
      {onQuickPrint ? (
        <button
          type="button"
          onClick={() => onQuickPrint(sale)}
          className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          {t("bills.print")}
        </button>
      ) : (
        <Link href={`/bills/${sale.id}?print=1`} className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{t("bills.print")}</Link>
      )}
      <ActionMenu label={t("common.actions")} items={[
        ...(canReturn ? [{ label: recordReturn, onSelect: () => router.push(`/bills/${sale.id}/return`) }] : []),
        { label: send, onSelect: () => setMessage("receipt") },
        { label: t("bills.quote_whatsapp"), onSelect: () => setMessage("quote") },
      ]} />
      <MessageSendButton renderTrigger={false} open={message === "receipt"} onOpenChange={(open) => { if (!open) setMessage(null); }}
        phone={phone} recipientName={sale.customerName ?? t("common.customer")} context={context} defaultTemplate="bill_receipt" contextId={sale.id} />
      <MessageSendButton renderTrigger={false} open={message === "quote"} onOpenChange={(open) => { if (!open) setMessage(null); }}
        phone={phone} recipientName={sale.customerName ?? t("common.customer")} context={context} defaultTemplate="sales_quote" contextId={sale.id} />
    </div>
  );
}
