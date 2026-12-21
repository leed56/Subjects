"use client";
import Link from "next/link";
import { useLocale } from "@/lib/i18n/locale-provider";
import { phoneDigits } from "@/lib/hvac";
import type { ACJob } from "@/lib/store/types";
import { jobStatusLabel } from "@/lib/ac-jobs";
import { formatLkr } from "@/lib/format";
import { useWords, type Ledger, LedgerStatus } from "./ledger";
import { invoicePath, jobPath } from "./billing";

export function ContactActions({ phone }: { phone?: string }) {
  const { t } = useLocale();
  const digits = phoneDigits(phone || "");
  return (
    <div className="hv-actions">
      {digits ? (
        <>
          <a className="hv-link" aria-label={t("common.call") + " " + phone} href={"tel:+" + digits}>
            {phone}
          </a>
          <a className="hv-link" href={"https://wa.me/" + digits} target="_blank" rel="noopener noreferrer">
            WhatsApp ↗
          </a>
        </>
      ) : (
        phone || "—"
      )}
    </div>
  );
}
export function serviceSummary(jobs: ACJob[], id: string, w: ReturnType<typeof useWords>) {
  const list = jobs.filter((j) => j.customerId === id && j.status !== "cancelled");
  const units = list
    .filter(
      (j) =>
        j.jobType === "installation" &&
        (j.installedDate || j.status === "installed" || j.status === "completed"),
    )
    .reduce((n, j) => n + j.unitCount, 0);
  const last = list
    .map((j) => j.lastServiceDate)
    .filter(Boolean)
    .sort()
    .at(-1);
  const next = list
    .map((j) => j.serviceDueDate)
    .filter(Boolean)
    .sort()[0];
  return (
    [
      units ? units + " AC" : null,
      last ? w("Last", "අවසන්", "கடந்த") + " " + last : null,
      next ? w("Due", "නියමිත", "அடுத்து") + " " + next : null,
    ]
      .filter(Boolean)
      .join(" · ") || "—"
  );
}
export function CustomerJobs({ id, jobs, ledger }: { id: string; jobs: ACJob[]; ledger: Ledger }) {
  const { t, locale } = useLocale();
  const w = useWords();
  return (
    <section className="hv-panel mb-4">
      <h2>{t("jobs.title")}</h2>
      <p>{serviceSummary(jobs, id, w)}</p>
      <LedgerStatus ledger={ledger} />
      {jobs
        .filter((j) => j.customerId === id)
        .map((j) => {
          const b = ledger.register.get(j.id);
          return (
            <div className="hv-pair" key={j.id}>
              <div>
                <Link className="hv-link" href={jobPath(j.id)}>
                  {j.jobNo}
                </Link>
                <p>
                  {j.description} · {jobStatusLabel(j.status, locale)}
                </p>
              </div>
              {b && (
                <Link className="hv-link" href={invoicePath(j.id)}>
                  {b.issue.reference} ·{" "}
                  {b.due ? t("common.balance") + " " + formatLkr(b.due) : t("jinv.paid_in_full")}
                </Link>
              )}
            </div>
          );
        })}
    </section>
  );
}
