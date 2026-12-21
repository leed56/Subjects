"use client";
import Link from "next/link";
import { useState } from "react";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { jobTypeLabel } from "@/lib/ac-job-types";
import { jobStatusLabel } from "@/lib/ac-jobs";
import { formatLkr as rs } from "@/lib/format";
import {
  appointment,
  eligible,
  unassigned,
  overdue,
  localDay,
  shiftDay,
  phoneDigits,
  type Register,
} from "@/lib/hvac";
import type { ACJob, AppData } from "@/lib/store/types";
import { useLedger, useWords, LedgerStatus } from "./ledger";
import { invoicePath, jobPath } from "./billing";

function Stage({ job }: { job: ACJob }) {
  const { locale } = useLocale();
  const w = useWords();
  return (
    <span
      className={
        "hv-pill " +
        (job.status === "completed" || job.status === "installed"
          ? "green"
          : job.status === "scheduled"
            ? "blue"
            : "")
      }
    >
      {job.status === "scheduled" && job.jobType !== "installation"
        ? w("Scheduled", "සැලසුම් කර ඇත", "திட்டமிடப்பட்டது")
        : jobStatusLabel(job.status, locale)}
    </span>
  );
}
export function HvacDashboard({ data }: { data: AppData }) {
  const { org, orgRole, canAccessShopRoute } = useSubscription();
  const l = useLedger();
  const w = useWords();
  const { t, locale } = useLocale();
  const today = localDay();
  const jobs = data.acJobs.filter((j) => j.status !== "cancelled");
  const sorted = jobs
    .filter((j) => j.scheduledDate && j.scheduledDate >= today)
    .sort((a, b) => appointment(a).localeCompare(appointment(b)));
  const now = sorted.filter((j) => j.scheduledDate === today);
  const next = sorted.filter((j) => j.scheduledDate !== today && j.status !== "completed").slice(0, 4);
  const open = jobs.filter(unassigned);
  const late = jobs
    .filter((j) => overdue(j, today))
    .sort((a, b) => a.serviceDueDate!.localeCompare(b.serviceDueDate!));
  const bills = [...l.register.values()];
  const owing = bills.filter((b) => b.due > 0);
  const due = owing.reduce((sum, b) => sum + b.due, 0);
  const waiting = jobs.filter((j) => eligible(j) && !l.register.has(j.id));
  const unowned = w("Unassigned", "පවරා නැත", "ஒதுக்கப்படவில்லை");
  const date = (day: string) =>
    new Date(day + "T12:00:00Z").toLocaleDateString(locale === "en" ? "en-GB" : locale + "-LK", {
      timeZone: "Asia/Colombo",
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  function visits(list: ACJob[], future = false) {
    return list.map((j) => (
      <Link href={jobPath(j.id)} key={j.id} className="hv-visit">
        <div>
          {future && <small>{date(j.scheduledDate!)}</small>}
          <strong>{j.scheduledTime || "—"}</strong>
        </div>
        <div>
          <b>{j.customerName}</b>
          <p>{j.address}</p>
        </div>
        <div>
          <span className={unassigned(j) ? "hv-warn" : ""}>{j.assignedTechnician || unowned}</span>
          <p>{jobTypeLabel(j.jobType, locale)}</p>
        </div>
        <Stage job={j} />
      </Link>
    ));
  }
  return (
    <div className="hv-stack hv-home">
      <div className="hv-head">
        <div>
          <small>HVAC · {org.name}</small>
          <h1>{w("Field operations", "ක්ෂේත්‍ර මෙහෙයුම්", "களப் பணிகள்")}</h1>
        </div>
        <nav className="hv-actions">
          {l.enabled && (
            <>
              <Link className="hv-btn" href="/bills?due=1">
                {w("Receive payment", "ගෙවීම ගන්න", "பணம் பெறு")}
              </Link>
              <Link className="hv-btn" href="/sales">
                {t("inv.invoice")}
              </Link>
            </>
          )}
          <Link className="hv-btn" href="/schedule">
            {w("Schedule", "කාලසටහන", "அட்டவணை")}
          </Link>
          {orgRole !== "technician" && l.canWrite && (
            <Link className="hv-btn primary" href="/jobs?new=1">
              {t("jobs.new")}
            </Link>
          )}
        </nav>
      </div>
      <div className="hv-split">
        <section className="hv-panel">
          <div className="hv-head">
            <div>
              <small>{date(today)}</small>
              <h2>
                {w("Today's schedule", "අද කාලසටහන", "இன்றைய அட்டவணை")} · {now.length}
              </h2>
            </div>
            <Link className="hv-link" href="/jobs">
              {t("jobs.title")} →
            </Link>
          </div>
          {now.length ? (
            visits(now)
          ) : (
            <p className="hv-empty">
              {w("No appointments today", "අද හමුවීම් නැත", "இன்று சந்திப்புகள் இல்லை")}
            </p>
          )}
          {!!next.length && (
            <>
              <h3>{w("Up next", "ඉදිරියට", "அடுத்து")}</h3>
              {visits(next, true)}
            </>
          )}
        </section>
        <section className="hv-panel">
          <div className="hv-head">
            <h2>{w("Needs attention", "අවධානය අවශ්‍යයි", "கவனம் தேவை")}</h2>
          </div>
          <Link className="hv-issue" href="/jobs?focus=overdue">
            <strong className={late.length ? "hv-danger" : ""}>{late.length}</strong>
            <div>
              <b>{w("Overdue services", "කල් ඉකුත් වූ සේවා", "தாமதமான சேவைகள்")}</b>
              <p>
                {late[0]?.customerName} {late[0]?.serviceDueDate}
              </p>
            </div>
            →
          </Link>
          <Link className="hv-issue" href="/jobs?focus=unassigned">
            <strong className={open.length ? "hv-warn" : ""}>{open.length}</strong>
            <div>
              <b>{unowned}</b>
              <p>
                {open
                  .slice(0, 2)
                  .map((j) => j.customerName)
                  .join(" · ")}
              </p>
            </div>
            →
          </Link>
          {l.ready && (
            <>
              <Link className="hv-issue" href="/sales">
                <strong>{waiting.length}</strong>
                <b>{w("Awaiting invoice", "ඉන්වොයිසිය අවශ්‍යයි", "விலைப்பட்டியல் நிலுவை")}</b>→
              </Link>
              <Link className="hv-issue" href="/bills?due=1">
                <strong className={due ? "hv-warn" : ""}>{owing.length}</strong>
                <div>
                  <b>{w("Unpaid invoices", "නොගෙවූ ඉන්වොයිසි", "செலுத்தாதவை")}</b>
                  <p>{rs(due)}</p>
                </div>
                →
              </Link>
            </>
          )}
        </section>
      </div>
      <LedgerStatus ledger={l} />
      {l.ready && (
        <section className="hv-panel">
          <div className="hv-head">
            <h2>{w("Job billing · All time", "වැඩ බිල්පත් · සියල්ල", "பணி கட்டணம் · மொத்தம்")}</h2>
            <Link className="hv-link" href="/bills">
              {t("bills.title")} →
            </Link>
          </div>
          <div className="hv-metrics">
            {[
              [w("Issued", "නිකුත් කළ", "வழங்கியவை"), bills.reduce((s, b) => s + b.issue.amount, 0)],
              [t("jobs.deposit_label"), bills.reduce((s, b) => s + b.doc.job.depositAmount, 0)],
              [
                w("Later payments", "පසු ගෙවීම්", "பிற கட்டணங்கள்"),
                bills.reduce((s, b) => s + b.received - b.doc.job.depositAmount, 0),
              ],
              [t("common.balance"), due],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{rs(Number(value))}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="hv-actions">
        {["jobs", "stock", "customers", "suppliers", "reports"].map(
          (x) =>
            canAccessShopRoute("/" + x) && (
              <Link key={x} className="hv-btn" href={"/" + x}>
                {x === "reports" ? t("reports.title") : t("nav." + x)} ↗
              </Link>
            ),
        )}
      </div>
    </div>
  );
}

export type Mode = "list" | "board" | "calendar" | "cards";
type Props = {
  jobs: ACJob[];
  mode: Mode;
  register: Register;
  money: boolean;
  open: (job: ACJob) => void;
  edit?: (job: ACJob) => void;
  service?: (job: ACJob) => void;
  complete?: (job: ACJob) => void;
};
export function Dispatch({ jobs, mode, register, money, open, edit, complete, service }: Props) {
  const w = useWords();
  const { t, locale } = useLocale();
  const today = localDay();
  const [day, setDay] = useState(today);
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(day, i));
  const displayDate = (value?: string) =>
    value
      ? new Date(value.slice(0, 10) + "T12:00:00Z").toLocaleDateString(
          locale === "en" ? "en-GB" : locale + "-LK",
          { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Colombo" },
        )
      : w("No date", "දිනයක් නැත", "தேதி இல்லை");
  const render = (j: ACJob) => {
    const bill = register.get(j.id);
    const install = j.status === "scheduled" && j.jobType === "installation";
    const digits = phoneDigits(j.phone ?? "");
    const late = overdue(j, today);
    const needsTechnician = unassigned(j);
    const quoteDue = Math.max(0, j.quotedAmount - j.depositAmount);
    return (
      <div className={`hv-dispatch ${late ? "hv-dispatch-late" : ""}`} key={j.id}>
        <div>
          <b>{displayDate(j.scheduledDate)}</b>
          <p>{j.scheduledDate ? j.scheduledTime || w("Time not set", "වේලාව නැත", "நேரம் இல்லை") : ""}</p>
          <p className={needsTechnician ? "hv-warn font-semibold" : ""}>
            {j.assignedTechnician || w("Unassigned", "පවරා නැත", "ஒதுக்கப்படவில்லை")}
          </p>
        </div>
        <div>
          <button className="hv-link" onClick={() => open(j)}>
            {j.customerName || j.jobNo}
          </button>
          <p>{j.address}</p>
          <p className="text-xs">{j.jobNo}</p>
          {digits && (
            <div className="mt-1 flex flex-wrap gap-2">
              <a
                className="hv-link text-xs"
                href={"tel:+" + digits}
                aria-label={w("Call", "අමතන්න", "அழை") + " " + j.customerName}
              >
                {w("Call", "අමතන්න", "அழை")}
              </a>
              <a
                className="hv-link text-xs"
                target="_blank"
                rel="noopener noreferrer"
                href={"https://wa.me/" + digits}
              >
                WhatsApp ↗
              </a>
            </div>
          )}
        </div>
        <div>
          <b>{jobTypeLabel(j.jobType, locale)}</b>
          <p>
            {[
              j.brand && !j.description?.includes(j.brand) ? j.brand : null,
              j.description,
              j.btu && !j.description?.includes(String(j.btu)) ? j.btu + " BTU" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {late && (
            <p className="hv-danger font-semibold">
              {w("Overdue", "කල් ඉකුත්", "தாமதம்")} · {displayDate(j.serviceDueDate)}
            </p>
          )}
          {(j.pipeMeters ?? 0) > 100 && (
            <p className="hv-warn">
              {w("Check length", "දිග බලන්න", "நீளத்தைச் சரிபார்")} · {j.pipeMeters?.toLocaleString("en-LK")}{" "}
              m
            </p>
          )}
        </div>
        <div>
          <Stage job={j} />
          {money && j.status !== "cancelled" && (
            <div className="hv-job-financial">
              <p>
                <span>{t("jobs.quote_label")}</span>
                <b>{rs(j.quotedAmount)}</b>
              </p>
              <p>
                <span>{t("jobs.deposit_label")}</span>
                <b>{rs(bill ? bill.doc.job.depositAmount : j.depositAmount)}</b>
              </p>
              {bill ? (
                <>
                  <p>
                    <span>{w("Invoice", "ඉන්වොයිසිය", "விலைப்பட்டியல்")}</span>
                    <b>{rs(bill.issue.amount)}</b>
                  </p>
                  <p>
                    <span>{w("Received", "ලැබුණු", "பெற்றது")}</span>
                    <b>{rs(bill.received)}</b>
                  </p>
                  <p className={bill.due > 0 ? "hv-warn" : "hv-ok"}>
                    <span>{t("common.balance")}</span>
                    <b>{rs(bill.due)}</b>
                  </p>
                  <Link
                    className={"hv-link " + (bill.due > 0 ? "hv-warn" : "hv-ok")}
                    href={invoicePath(j.id)}
                  >
                    {bill.due === 0
                      ? t("jinv.paid_in_full")
                      : bill.received > 0
                        ? w("Partially paid", "අර්ධ ගෙවීම", "பகுதி கட்டணம்")
                        : w("Unpaid", "නොගෙවූ", "செலுத்தப்படவில்லை")}{" "}
                    →
                  </Link>
                </>
              ) : (
                <>
                  <p>
                    <span>{w("Quote balance", "මිල ගණනේ ඉතිරි", "மதிப்பீட்டு மீதி")}</span>
                    <b>{rs(quoteDue)}</b>
                  </p>
                  {eligible(j) ? (
                    <Link className="hv-link" href={invoicePath(j.id)}>
                      {t("inv.invoice")} →
                    </Link>
                  ) : (
                    <small>
                      {w("Awaiting invoice", "ඉන්වොයිසියක් බලාපොරොත්තු වේ", "விலைப்பட்டியல் நிலுவை")}
                    </small>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        <div className="hv-actions">
          {edit && (
            <button className="hv-btn" onClick={() => edit(j)}>
              {w("Assign / edit", "පවරන්න / වෙනස් කරන්න", "ஒதுக்கு / திருத்து")}
            </button>
          )}
          {complete && ["scheduled", "installed"].includes(j.status) && (
            <button className="hv-btn" onClick={() => complete(j)}>
              {install ? t("jobs.mark_installed") : t("jobs.complete")}
            </button>
          )}
          {service && j.status === "service_due" && (
            <button className="hv-btn" onClick={() => service(j)}>
              {w("Record service", "සේවාව සටහන් කරන්න", "சேவையைப் பதிவு செய்")}
            </button>
          )}
          {!edit && (
            <button className="hv-btn" onClick={() => open(j)}>
              {t("jobs.open")}
            </button>
          )}
        </div>
      </div>
    );
  };
  if (mode === "calendar")
    return (
      <section className="hv-panel hv-calendar">
        <div className="hv-head">
          <h2>
            {day} – {dates[6]}
          </h2>
          <div className="hv-actions">
            <button
              className="hv-btn"
              aria-label={w("Previous week", "පසුගිය සතිය", "முந்தைய வாரம்")}
              onClick={() => setDay(shiftDay(day, -7))}
            >
              ←
            </button>
            <input
              type="date"
              className="hv-field"
              aria-label={t("common.date")}
              value={day}
              onChange={(e) => {
                if (e.target.value) setDay(e.target.value);
              }}
            />
            <button
              className="hv-btn"
              aria-label={w("Next week", "ඊළඟ සතිය", "அடுத்த வாரம்")}
              onClick={() => setDay(shiftDay(day, 7))}
            >
              →
            </button>
          </div>
        </div>
        {dates.map((date) => (
          <div key={date}>
            <h3>
              {new Date(date + "T12:00:00Z").toLocaleDateString(locale === "en" ? "en-GB" : locale + "-LK", {
                weekday: "long",
                day: "numeric",
                month: "short",
                timeZone: "Asia/Colombo",
              })}{" "}
              · {jobs.filter((j) => j.scheduledDate === date).length}
            </h3>
            {jobs.filter((j) => j.scheduledDate === date).map(render)}
          </div>
        ))}
        {jobs.some((j) => !j.scheduledDate) && (
          <details>
            <summary>{w("Unscheduled", "දිනයක් නැත", "திட்டமிடப்படாதவை")}</summary>
            {jobs.filter((j) => !j.scheduledDate).map(render)}
          </details>
        )}
      </section>
    );
  if (mode === "board") {
    const groups = [
      ["quote", "deposit_received"],
      ["scheduled"],
      ["installed", "service_due"],
      ["completed", "cancelled"],
    ];
    const labels = [
      t("jobs.quote_label"),
      w("Scheduled", "සැලසුම් කළ", "திட்டமிட்டவை"),
      w("Installed / service", "ස්ථාපිත / සේවා", "நிறுவல் / சேவை"),
      w("Closed", "අවසන්", "மூடியவை"),
    ];
    return (
      <div className="hv-board">
        {groups.map((g, i) => {
          const rows = jobs.filter((j) => g.includes(j.status));
          return (
            <section key={i}>
              <h3>
                {labels[i]} · {rows.length}
              </h3>
              {rows.map(render)}
            </section>
          );
        })}
      </div>
    );
  }
  return (
    <section className="hv-panel hv-list">
      <div className="hv-dispatch-head" aria-hidden="true">
        <span>{w("Appointment / team", "හමුවීම / කණ්ඩායම", "சந்திப்பு / குழு")}</span>
        <span>{t("nav.customers")}</span>
        <span>{w("Work / equipment", "වැඩ / උපකරණ", "பணி / உபகரணம்")}</span>
        <span>
          {money ? w("Stage & billing", "තත්ත්වය සහ බිල්පත්", "நிலை & கட்டணம்") : t("common.status")}
        </span>
        <span>{w("Actions", "ක්‍රියා", "செயல்கள்")}</span>
      </div>
      {jobs.map(render)}
    </section>
  );
}
