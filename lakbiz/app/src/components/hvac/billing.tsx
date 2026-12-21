"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n/locale-provider";
import type { ACJob, AppData } from "@/lib/store/types";
import { eligible, localDay, preview, type Posting } from "@/lib/hvac";
import { jobStatusLabel } from "@/lib/ac-jobs";
import { formatLkr as rs } from "@/lib/format";
import { JobInvoiceView } from "@/components/job-invoice-view";
import { useLedger, useWords, LedgerStatus } from "./ledger";

export const invoicePath = (id: string) => "/jobs/" + encodeURIComponent(id) + "/invoice";
export const jobPath = (id: string) => "/jobs?job=" + encodeURIComponent(id);

export function HvacBilling({ data, archive = false }: { data: AppData; archive?: boolean }) {
  const l = useLedger();
  const w = useWords();
  const { t, locale } = useLocale();
  const [q, setQ] = useState("");
  const [due, setDue] = useState(false);
  useEffect(() => {
    setDue(new URLSearchParams(location.search).get("due") === "1");
  }, []);
  const match = (j: ACJob, no = "") =>
    [j.customerName, j.jobNo, j.phone, j.address, no]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const bills = [...l.register.values()]
    .reverse()
    .filter((b) => (!due || b.due > 0) && match(b.doc.job, b.issue.reference));
  const jobs = data.acJobs.filter((j) => eligible(j) && !l.register.has(j.id) && match(j));
  const create = w("Create HVAC invoice", "AC ඉන්වොයිසියක් සාදන්න", "AC விலைப்பட்டியல் உருவாக்கு");
  const search = w(
    "Customer, phone or ID",
    "පාරිභෝගිකයා, දුරකථනය හෝ අංකය",
    "வாடிக்கையாளர், தொலைபேசி அல்லது எண்",
  );
  return (
    <div className="hv-stack mb-6">
      <div className="hv-head">
        <div>
          <small>HVAC · {data.business.name}</small>
          <h1>{archive ? w("Invoice archive", "ඉන්වොයිසි ලේඛනය", "விலைப்பட்டியல் பதிவேடு") : create}</h1>
        </div>
        <div className="hv-actions">
          <Link className="hv-btn" href={archive ? "/sales?parts=1" : "/bills"}>
            {archive ? w("Parts sale", "අමතර කොටස් විකිණීම", "பாகங்கள் விற்பனை") : t("bills.title")}
          </Link>
          {l.canWrite && (
            <Link className="hv-btn primary" href={archive ? "/sales" : "/jobs?new=service"}>
              {archive ? create : w("+ Service job", "+ සේවා වැඩක්", "+ சேவைப் பணி")}
            </Link>
          )}
        </div>
      </div>
      {!archive && (
        <div className="hv-panel hv-stack">
          <b>
            {w(
              "Bill services with or without parts",
              "අමතර කොටස් ඇති හෝ නැති සේවා",
              "பாகங்களுடன் அல்லது இல்லாமல் சேவை",
            )}
          </b>
          <p>
            {w(
              "Open a job to add installation, repairs, maintenance or transport under labour. Add units, refrigerant and spares under parts. Only items taken from stock reduce inventory.",
              "ශ්‍රමය යටතේ ස්ථාපනය, අලුත්වැඩියා, නඩත්තු හෝ ප්‍රවාහනය එක් කරන්න. කොටස් යටතේ යන්ත්‍ර හා ගෑස් එක් කරන්න. තොගයෙන් ගත් ද්‍රව්‍ය පමණක් අඩුවේ.",
              "தொழிலாளர் பிரிவில் நிறுவல், பழுது, பராமரிப்பு அல்லது போக்குவரத்தைச் சேர்க்கவும். பாகங்களில் இயந்திரங்கள் மற்றும் குளிரூட்டியைச் சேர்க்கவும். கையிருப்பிலிருந்து எடுத்தவை மட்டுமே குறையும்.",
            )}
          </p>
          <div className="hv-actions">
            <Link className="hv-link" href="/jobs">
              {t("jobs.title")} →
            </Link>
            <Link className="hv-link" href="/sales?parts=1">
              {w("Sell stock directly", "තොග සෘජුව විකුණන්න", "நேரடி சரக்கு விற்பனை")} →
            </Link>
          </div>
        </div>
      )}
      <LedgerStatus ledger={l} />
      {l.ready && (
        <section className="hv-panel">
          <div className="hv-head">
            <h2>
              {archive
                ? w("Job invoices", "වැඩ ඉන්වොයිසි", "பணி விலைப்பட்டியல்கள்")
                : w("Ready for review", "සමාලෝචනයට සූදානම්", "மதிப்பாய்வுக்குத் தயார்")}{" "}
              · {archive ? bills.length : jobs.length}
            </h2>
            <div className="hv-actions">
              <input
                type="search"
                aria-label={search}
                placeholder={search}
                className="hv-field"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {archive && (
                <button className="hv-btn" aria-pressed={due} onClick={() => setDue(!due)}>
                  {w("Unpaid", "නොගෙවූ", "செலுத்தப்படாதவை")}
                </button>
              )}
            </div>
          </div>
          {archive
            ? bills.map(({ issue, doc: { job }, due, received }) => (
                <div className="hv-row" key={issue.id}>
                  <div>
                    <Link className="hv-link" href={invoicePath(job.id)}>
                      {issue.reference}
                    </Link>
                    <p>{localDay(new Date(issue.posted_at))}</p>
                  </div>
                  <div>
                    {job.customerId ? (
                      <Link
                        className="hv-link"
                        href={"/customers?customer=" + encodeURIComponent(job.customerId)}
                      >
                        {job.customerName}
                      </Link>
                    ) : (
                      job.customerName
                    )}
                    <p>
                      <Link href={jobPath(job.id)}>{job.jobNo} ↗</Link>
                    </p>
                  </div>
                  <div>
                    <b>{rs(issue.amount)}</b>
                    <p className={due ? "hv-warn" : "hv-ok"}>
                      {due
                        ? (received
                            ? w("Partial", "අර්ධ", "பகுதி")
                            : w("Unpaid", "නොගෙවූ", "செலுத்தவில்லை")) +
                          " · " +
                          rs(due)
                        : t("jinv.paid_in_full")}
                    </p>
                  </div>
                  <div className="hv-actions">
                    <Link className="hv-btn" href={invoicePath(job.id) + "?print=1"}>
                      {t("bills.print")}
                    </Link>
                    <Link className="hv-btn" href={invoicePath(job.id) + (due ? "#payment" : "")}>
                      {due && l.canWrite
                        ? w("Receive payment", "ගෙවීම ගන්න", "பணம் பெறு")
                        : t("jinv.view_invoice")}
                    </Link>
                  </div>
                </div>
              ))
            : jobs.map((job) => (
                <div className="hv-row" key={job.id}>
                  <div>
                    <Link className="hv-link" href={jobPath(job.id)}>
                      {job.customerName} ↗
                    </Link>
                    <p>{job.jobNo}</p>
                  </div>
                  <div>
                    {jobStatusLabel(job.status, locale)}
                    <p>{job.description}</p>
                  </div>
                  <div>
                    <small>{t("jobs.quote_label")}</small>
                    <b>{rs(job.quotedAmount)}</b>
                  </div>
                  <Link className="hv-btn" href={invoicePath(job.id)}>
                    {t("jinv.view_invoice")} →
                  </Link>
                </div>
              ))}
          {!(archive ? bills : jobs).length && (
            <p className="hv-empty">
              {q || due
                ? t("sales.no_match")
                : archive
                  ? w(
                      "Issued job invoices will appear here.",
                      "නිකුත් කළ ඉන්වොයිසි මෙහි දිස්වේ.",
                      "வழங்கிய பணி விலைப்பட்டியல்கள் இங்கே தெரியும்.",
                    )
                  : w(
                      "Complete a service or mark an installation installed to review its charges.",
                      "සේවාව හෝ ස්ථාපනය අවසන් කළ පසු ගාස්තු බලන්න.",
                      "சேவை அல்லது நிறுவலை முடித்த பின் கட்டணங்களைச் சரிபார்க்கவும்.",
                    )}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function JobBilling({ data, job }: { data: AppData; job: ACJob }) {
  const l = useLedger();
  const w = useWords();
  const { t } = useLocale();
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [reverse, setReverse] = useState<Posting>();
  const [error, setError] = useState(false);
  const bill = l.register.get(job.id);
  const printId = bill?.issue.id;
  useEffect(() => {
    if (!printId) return;
    const params = new URLSearchParams(location.search);
    if (params.get("print") === "1") {
      const timer = setTimeout(() => window.print(), 300);
      return () => clearTimeout(timer);
    }
    if (location.hash === "#payment") document.getElementById("payment")?.scrollIntoView();
  }, [printId]);
  if (!l.enabled) return <Link href="/jobs">{t("jobs.title")}</Link>;
  if (!l.ready) return <LedgerStatus ledger={l} />;
  const draft = preview(data, job);
  const doc = bill?.doc ?? draft.snapshot;
  const total = bill?.issue.amount ?? draft.total;
  const received = bill?.received ?? job.depositAmount;
  const due = bill?.due ?? total - received;
  const displayed = bill ? { ...doc.job, date: bill.issue.posted_at, jobNo: bill.issue.reference } : job;
  const payment = w("Receive payment", "ගෙවීම ගන්න", "பணம் பெறு");
  const correction = w("Reverse receipt", "ලදුපත ආපසු හරවන්න", "ரசீதைத் திரும்பப் பெறு");
  const unpriced = data.jobItems.filter(
    (i) => i.jobId === job.id && i.invoiceable && i.customerPrice == null,
  );
  const ready = eligible(job) && total > 0 && due >= 0 && job.depositAmount >= 0;
  async function submit() {
    const ok = await l.post({
      id: crypto.randomUUID(),
      kind: reverse ? "reversal" : bill ? "receipt" : "issue",
      amount: reverse ? -reverse.amount : bill ? Number(amount) : total,
      job_id: job.id,
      reference: bill ? ref.trim() : "INV-" + job.jobNo,
      version: (bill?.history.length ?? 0) + 1,
      posted_at: new Date().toISOString(),
      snapshot: bill ? null : doc,
      original: reverse?.id ?? null,
    });
    setError(!ok);
    if (ok) {
      setRef("");
      setAmount("");
      setReverse(undefined);
    }
  }
  return (
    <div className="hv-stack">
      <div className="hv-head no-print">
        <div>
          <small>
            {job.jobNo} · {displayed.customerName}
          </small>
          <h1>
            {bill
              ? bill.issue.reference
              : w("Invoice preview", "ඉන්වොයිසි පෙරදසුන", "விலைப்பட்டியல் முன்னோட்டம்")}
          </h1>
        </div>
        <div className="hv-actions">
          <Link href={jobPath(job.id)} className="hv-btn">
            {t("jobs.title")}
          </Link>
          <Link href="/bills" className="hv-btn">
            {t("bills.title")}
          </Link>
        </div>
      </div>
      <div className="hv-split">
        <div className="hv-paper">
          {!bill && (
            <div className="hv-note">
              {w("Draft · Not issued", "කෙටුම්පත · නිකුත් කර නැත", "வரைவு · வழங்கப்படவில்லை")}
            </div>
          )}
          <JobInvoiceView
            job={displayed}
            business={doc.business}
            items={doc.items}
            showActions={!!bill}
            paidAfterDeposit={received - displayed.depositAmount}
          />
        </div>
        <aside className="hv-stack">
          <div className="hv-panel no-print">
            {[
              [t("jobs.quote_label"), displayed.quotedAmount],
              [t("inv.total"), total],
              [t("jobs.deposit_label"), displayed.depositAmount],
              [t("jobs.collected_label"), received],
              [t("common.balance"), due],
            ].map(([label, value]) => (
              <div key={label} className="hv-pair">
                <span>{label}</span>
                <b>{rs(Number(value))}</b>
              </div>
            ))}
          </div>
          {bill && (
            <section className="hv-panel">
              <h2>{w("Payment history", "ගෙවීම් ඉතිහාසය", "கட்டண வரலாறு")}</h2>
              {displayed.depositAmount > 0 && (
                <div className="hv-pair">
                  {t("jobs.deposit_label")}
                  <b>{rs(displayed.depositAmount)}</b>
                </div>
              )}
              {bill.history.map((e) => (
                <div className="hv-pair" key={e.id}>
                  <div>
                    <b>{e.reference}</b>
                    <p>{new Date(e.posted_at).toLocaleString("en-LK", { timeZone: "Asia/Colombo" })}</p>
                    {e.original && (
                      <p>
                        {correction} · {bill.history.find((x) => x.id === e.original)?.reference}
                      </p>
                    )}
                    {l.canWrite && e.kind === "receipt" && !bill.history.some((x) => x.original === e.id) && (
                      <button
                        className="hv-link no-print"
                        onClick={() => {
                          setReverse(e);
                          setRef("");
                          setError(false);
                        }}
                      >
                        {correction}
                      </button>
                    )}
                  </div>
                  <b>{e.kind === "issue" ? t("inv.invoice") : rs(e.amount)}</b>
                </div>
              ))}
            </section>
          )}
          <div id="payment" className="hv-panel hv-stack no-print">
            {!bill && unpriced.length > 0 && (
              <div className="hv-note">
                {w(
                  "Unpriced lines are excluded. If no lines are priced, the quote is used.",
                  "මිල නැති පේළි ඇතුළත් නැත. කිසිදු මිලක් නැත්නම් ඇස්තමේන්තුව භාවිත වේ.",
                  "விலை இல்லாத வரிகள் சேராது. விலைகள் இல்லையெனில் மதிப்பீடு பயன்படுத்தப்படும்.",
                )}{" "}
                {unpriced.map((i) => i.name).join(", ")}
              </div>
            )}
            {!bill ? (
              <>
                <p>
                  {ready
                    ? w(
                        "Check the priced lines and deposit before issuing. The invoice is permanent.",
                        "නිකුත් කිරීමට පෙර ගාස්තු හා අත්තිකාරම බලන්න. මෙය ස්ථිරයි.",
                        "வழங்கும் முன் கட்டணம் மற்றும் முன்பணத்தைச் சரிபார்க்கவும். பதிவு நிரந்தரமானது.",
                      )
                    : w(
                        "Check job completion, price and deposit.",
                        "වැඩ අවසන් බව, මිල හා අත්තිකාරම බලන්න.",
                        "பணி நிறைவு, விலை மற்றும் முன்பணத்தைச் சரிபார்க்கவும்.",
                      )}
                </p>
                <button
                  className="hv-btn primary"
                  disabled={!ready || l.busy || !l.canWrite}
                  onClick={submit}
                >
                  {w("Issue invoice", "ඉන්වොයිසිය නිකුත් කරන්න", "விலைப்பட்டியல் வழங்கு")}
                </button>
              </>
            ) : l.canWrite && (due > 0 || reverse) ? (
              <form
                className="hv-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <h2>
                  {reverse ? correction + " · " + reverse.reference + " · " + rs(reverse.amount) : payment}
                </h2>
                {!reverse && (
                  <label>
                    {w("Amount", "මුදල", "தொகை")}
                    <input
                      className="hv-field"
                      required
                      type="number"
                      min=".01"
                      step=".01"
                      max={due}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {reverse
                    ? w("Reason", "හේතුව", "காரணம்")
                    : w("Unique receipt reference", "අනන්‍ය ලදුපත් අංකය", "தனித்துவ ரசீது எண்")}
                  <input
                    className="hv-field"
                    maxLength={150}
                    required
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                  />
                </label>
                <p>
                  {w(
                    "Records an external payment only. No bank or stock movement.",
                    "බාහිර ගෙවීමක් පමණි. බැංකු හෝ තොග වෙනස් නොවේ.",
                    "வெளிப்புறக் கட்டணம் மட்டும். வங்கி அல்லது சரக்கு மாற்றமில்லை.",
                  )}
                </p>
                <button className="hv-btn primary" disabled={l.busy}>
                  {reverse ? correction : payment}
                </button>
                {reverse && (
                  <button
                    type="button"
                    onClick={() => {
                      setRef("");
                      setReverse(undefined);
                    }}
                  >
                    {t("common.cancel")}
                  </button>
                )}
              </form>
            ) : (
              <b>{due === 0 ? t("jinv.paid_in_full") : t("common.balance") + " " + rs(due)}</b>
            )}
            {error && (
              <p role="alert" className="hv-danger">
                {w(
                  "Not confirmed. Check history, amount and reference before retrying.",
                  "තහවුරු නැත. නැවත පෙර ඉතිහාසය, මුදල හා අංකය බලන්න.",
                  "உறுதியாகவில்லை. மீண்டும் முயலும் முன் வரலாறு, தொகை, எண்ணைச் சரிபார்க்கவும்.",
                )}
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
