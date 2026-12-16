"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MessageSendButton } from "@/components/messaging/message-send-button";
import { GroceryWorkspaceHeader } from "@/components/grocery/grocery-workspace-header";
import { groceryWorkspaceCopy } from "@/lib/grocery-localization";
import { AppShell } from "@/components/shell/app-shell";
import {
  ProBadge,
  ProButton,
  ProCard,
  ProEmptyState,
  ProLoadingState,
  ProMain,
  ProPageHeader,
  ProStatCard,
} from "@/components/ui/pro-shell";
import { BillsIcon, CostingIcon, ReportsIcon, CustomersIcon, FilterIcon, SearchIcon } from "@/components/ui/icons";
import { ActionMenu, Pagination } from "@/components/ui/primitives";
import { formatLkr } from "@/lib/format";
import { exportSalesCsv, printSalesReport } from "@/lib/export";
import { useLocale } from "@/lib/i18n/locale-provider";
import { PAYMENT_OPTIONS, paymentLabel } from "@/lib/i18n/payment";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Sale } from "@/lib/store/types";
import type { PaymentMethod } from "@/lib/types";
import { useSubscription } from "@/lib/subscription/subscription-provider";

// Same page size and pattern Stock Control already uses — see
// Pagination in components/ui/primitives.tsx. Bills rendered its full
// filtered invoice list in one continuously-scrolling table/card list
// with no pagination at all; a shop with 1,200+ invoices had no way to
// jump to a page, only to keep scrolling.
const BILLS_PAGE_SIZE = 50;

function customerPhoneForSale(
  sale: Sale,
  customers: { id: string; phone?: string }[],
): string | undefined {
  if (!sale.customerId) return undefined;
  return customers.find((c) => c.id === sale.customerId)?.phone;
}

export default function BillsPage() {
  const router = useRouter();
  const { data, ready } = useAppStore();
  const { t, locale } = useLocale();
  const { canSeeFinancials, can, orgRole, org } = useSubscription();
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<PaymentMethod | "all">("all");
  const [invoiceType, setInvoiceType] = useState<"all" | "vehicle" | "retail">("all");
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [search, paymentFilter, invoiceType]);

  if (!ready || !data) {
    return (
      <AppShell>
        <ProMain>
          <ProLoadingState label={t("common.loading")} />
        </ProMain>
      </AppShell>
    );
  }

  const salesTotal = data.sales.reduce((sum, s) => sum + s.total, 0);
  const profitTotal = data.sales.reduce((sum, s) => sum + s.profit, 0);
  const creditTotal = data.sales
    .filter((s) => s.paymentMethod === "credit")
    .reduce((sum, s) => sum + s.total, 0);
  const query = search.trim().toLowerCase();
  const vehicleSaleIds = new Set(data.vehicles.map((vehicle) => vehicle.id));
  const bills = data.sales.filter((sale) => {
    const isVehicle = vehicleSaleIds.has(sale.id);
    if (paymentFilter !== "all" && sale.paymentMethod !== paymentFilter) return false;
    if (invoiceType === "vehicle" && !isVehicle) return false;
    if (invoiceType === "retail" && isVehicle) return false;
    if (!query) return true;
    return (
      (sale.billNo ?? sale.id).toLowerCase().includes(query) ||
      (sale.customerName ?? "").toLowerCase().includes(query) ||
      paymentLabel(t, sale.paymentMethod).toLowerCase().includes(query) ||
      sale.lines.some((line) => line.productName.toLowerCase().includes(query))
    );
  }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const totalPages = Math.max(1, Math.ceil(bills.length / BILLS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * BILLS_PAGE_SIZE;
  const pageBills = bills.slice(pageStart, pageStart + BILLS_PAGE_SIZE);
  const pageEnd = Math.min(pageStart + BILLS_PAGE_SIZE, bills.length);

  const canExport = can("export");
  const canRecordReturn = org.isAuthenticated && (orgRole === "owner" || orgRole === "manager");
  const invoiceManagementCopy = locale === "si"
    ? {
        recordReturn: "ආපසු භාරදීම සටහන් කරන්න",
        guidanceTitle: "නිකුත් කළ බිල්පතක් නිවැරදි කරන්නේ කෙසේද?",
        guidance: "ගෙවීමට පෙර POS හි බිල්පත රඳවා තබා ඕනෑම උපාංගයකින් නැවත විවෘත කර සංස්කරණය කරන්න. ගෙවීමෙන් පසු බිල්පත ගිණුම් ඉතිහාසයේ තබාගන්න; භාණ්ඩ සැබවින්ම ආපසු ලැබුණු විට පමණක් ආපසු භාරදීම සටහන් කරන්න.",
      }
    : locale === "ta"
      ? {
          recordReturn: "திரும்பப் பெறுதலைப் பதிவு செய்",
          guidanceTitle: "வழங்கிய பிலை எவ்வாறு சரிசெய்வது?",
          guidance: "பணம் செலுத்துவதற்கு முன் POS-இல் பில்லை சேமித்து மீண்டும் திறந்து திருத்தலாம். செலுத்திய பின் பில்லை கணக்கு வரலாற்றில் வைத்திருக்கவும்; பொருள் உண்மையில் திரும்பியபோது மட்டுமே திருப்பிப் பெறுதலைப் பதிவு செய்யவும்.",
        }
      : {
          recordReturn: "Record return",
          guidanceTitle: "Need to correct an issued bill?",
          guidance: "Use Hold/Recall in POS to save, reopen and edit unpaid bills on any device. Completed bills stay in the account history; record a return only when goods were actually brought back.",
        };
  const activeFilterCount = Number(paymentFilter !== "all") + Number(invoiceType !== "all");
  const salesExportLabels = {
    billNo: t("bills.bill_no"),
    date: t("common.date"),
    customer: t("common.customer"),
    payment: t("common.payment"),
    items: t("common.items"),
    discount: t("sales.discount"),
    subtotal: t("vat.subtotal"),
    vat: t("vat.output_vat"),
    total: t("common.total"),
    profit: t("common.profit"),
  };
  const clearFilters = () => {
    setSearch("");
    setPaymentFilter("all");
    setInvoiceType("all");
  };
  const exportVisibleCsv = () =>
    exportSalesCsv(data.business, bills, {
      includeProfit: canSeeFinancials,
      labels: salesExportLabels,
      paymentLabel: (method) => paymentLabel(t, method),
    });
  const printVisibleReport = () =>
    printSalesReport(data.business, bills, {
      includeProfit: canSeeFinancials,
      labels: salesExportLabels,
      reportTitle: t("export.sales_report"),
      paymentLabel: (method) => paymentLabel(t, method),
    });

  return (
    <AppShell>
      <ProMain>
        {org.sector === "grocery" ? (
          <GroceryWorkspaceHeader
            eyebrow={groceryWorkspaceCopy(locale, "bills").eyebrow}
            title={groceryWorkspaceCopy(locale, "bills").title}
            description={groceryWorkspaceCopy(locale, "bills").description}
            detail={<><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">Real checkout records</span><span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">LKR totals</span></>}
            actions={<><ProButton href="/sales">{t("bills.create_sale")}</ProButton>{orgRole === "owner" && <ProButton href="/returns" variant="secondary">Returns control</ProButton>}</>}
          />
        ) : (
        <ProPageHeader
          eyebrow={t("bills.archive_eyebrow")}
          title={t("bills.title")}
          description={`${t("bills.subtitle")} · ${data.sales.length} ${t("bills.count")}`}
          actions={
            <>
              <ProButton href="/sales">{t("bills.create_sale")}</ProButton>
              {orgRole === "owner" && (
                <ProButton href="/returns" variant="secondary">Returns control</ProButton>
              )}
              <ActionMenu
                label={t("common.actions")}
                items={[
                  ...(canExport
                    ? [
                        { label: bills.length === 0 ? `${t("export.csv")} · ${t("sales.no_match")}` : t("export.csv"), onSelect: exportVisibleCsv, disabled: bills.length === 0 },
                        { label: bills.length === 0 ? `${t("export.pdf")} · ${t("sales.no_match")}` : t("export.pdf"), onSelect: printVisibleReport, disabled: bills.length === 0 },
                      ]
                    : []),
                  { label: t("bills.shop_details"), onSelect: () => router.push("/settings/shop") },
                ]}
              />
            </>
          }
        />
        )}

        {data.sales.length > 0 && (
          <section className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label={t("bills.archive_eyebrow")}>
            <ProStatCard label={t("bills.count")} value={String(data.sales.length)} hint={t("bills.invoices_issued")} icon={<BillsIcon className="h-5 w-5" />} tone="teal" />
            <ProStatCard label={t("common.total")} value={formatLkr(salesTotal)} hint={t("bills.total_billed")} icon={<CostingIcon className="h-5 w-5" />} tone="emerald" />
            {canSeeFinancials && (
              <ProStatCard label={t("common.profit")} value={formatLkr(profitTotal)} hint={t("bills.recorded_profit")} icon={<ReportsIcon className="h-5 w-5" />} tone="blue" />
            )}
            {canSeeFinancials && (
              <ProStatCard label={t("bills.credit_bills")} value={formatLkr(creditTotal)} hint={t("bills.credit_sales")} icon={<CustomersIcon className="h-5 w-5" />} tone="amber" />
            )}
          </section>
        )}

        {data.sales.length > 0 && (
          <section>
            <ProCard title={t("bills.find_invoices")} eyebrow={t("bills.search_archive_eyebrow")} action={<ProBadge tone={bills.length === data.sales.length ? "slate" : "teal"}>{bills.length} {t("bills.shown")}</ProBadge>}>
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]">
              <div className="relative">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("bills.search_placeholder")}
                  className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 pl-11 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-300 focus:bg-white focus:ring-2 focus:ring-teal-100"
                />
                <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              </div>
              <button
                type="button"
                onClick={() => setShowMobileFilters((value) => !value)}
                aria-expanded={showMobileFilters}
                className="flex h-12 items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-800 lg:hidden"
              >
                <span className="flex items-center gap-2"><FilterIcon className="h-4 w-4" />{t("jobs.filters")}</span>
                <span>{activeFilterCount > 0 ? activeFilterCount : "+"}</span>
              </button>
              <select value={invoiceType} onChange={(event) => setInvoiceType(event.target.value as typeof invoiceType)} className={`${showMobileFilters ? "block" : "hidden"} h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-800 outline-none focus:border-teal-300 focus:bg-white focus:ring-2 focus:ring-teal-100 lg:block`}>
                <option value="all">{t("bills.all_invoice_types")}</option>
                <option value="vehicle">{t("bills.vehicle_invoices")}</option>
                <option value="retail">{t("bills.retail_service")}</option>
              </select>
              <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value as PaymentMethod | "all")} className={`${showMobileFilters ? "block" : "hidden"} h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-800 outline-none focus:border-teal-300 focus:bg-white focus:ring-2 focus:ring-teal-100 lg:block`}>
                <option value="all">{t("bills.all_payment_methods")}</option>
                {PAYMENT_OPTIONS.map((method) => <option key={method} value={method}>{paymentLabel(t, method)}</option>)}
              </select>
            </div>
            </ProCard>
          </section>
        )}

        <section className={data.sales.length > 0 ? "mt-5" : ""}>
          {data.sales.length === 0 ? (
            <ProCard>
              <ProEmptyState
                title={t("bills.no_bills")}
                description={t("bills.no_bills_desc")}
                action={<ProButton href="/sales">{t("bills.create_sale")}</ProButton>}
              />
            </ProCard>
          ) : bills.length === 0 ? (
            <ProCard>
              <ProEmptyState
                title={t("sales.no_match")}
                description={t("bills.search_no_match_desc")}
                action={<button type="button" onClick={clearFilters} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">{t("common.clear")}</button>}
              />
            </ProCard>
          ) : (
            <ProCard title={t("bills.invoice_history")} action={<ProBadge tone="teal">{bills.length} {t("bills.invoices_count")}</ProBadge>}>
              <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="text-sm font-bold text-slate-900">{invoiceManagementCopy.guidanceTitle}</p>
                <p className="mt-1 text-xs leading-5 text-slate-600">{invoiceManagementCopy.guidance}</p>
              </div>
              <div className="mb-3">
                <Pagination
                  page={currentPage}
                  totalPages={totalPages}
                  start={pageStart + 1}
                  end={pageEnd}
                  total={bills.length}
                  pageSize={BILLS_PAGE_SIZE}
                  itemLabel={t("bills.invoices_count")}
                  onPageChange={setPage}
                />
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">{t("bills.bill_no")}</th>
                      <th className="whitespace-nowrap px-4 py-3">{t("common.date")}</th>
                      <th className="whitespace-nowrap px-4 py-3">{t("common.customer")}</th>
                      <th className="whitespace-nowrap px-4 py-3">{t("common.total")}</th>
                      <th className="whitespace-nowrap px-4 py-3">{t("common.payment")}</th>
                      <th className="px-4 py-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageBills.map((s) => {
                      const isVehicle = vehicleSaleIds.has(s.id);
                      const phone = customerPhoneForSale(s, data.customers);
                      return (
                      <tr key={s.id} className="border-b border-slate-200 last:border-0">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-bold text-slate-700">{s.billNo ?? s.id.slice(0, 8)}</p>
                          {isVehicle && <span className="mt-1 inline-flex rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-700">{t("nav.vehicles")}</span>}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-600">{new Date(s.date).toLocaleString("en-LK", { timeZone: "Asia/Colombo", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">{s.customerName || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums font-semibold text-slate-950">{formatLkr(s.total)}</td>
                        <td className="px-4 py-3"><ProBadge tone="slate">{paymentLabel(t, s.paymentMethod)}</ProBadge></td>
                        <td className="px-4 py-3 text-right">
                          {/* Was three separate WhatsApp entry points -- a raw
                              "WA" deep link with the full receipt text, a
                              second raw deep link with the quote text, and
                              this same Message button, all doing overlapping
                              jobs. The two deep links could never reach a
                              phone the caller didn't already have (no way to
                              add one for a walk-in with no saved number,
                              unlike Message's own editable phone field) and
                              never got the Auto WhatsApp option once
                              configured. Down to two Message buttons -- one
                              per intent (receipt, quote) -- same pattern
                              already established on the invoice detail page
                              itself (invoice-view.tsx). */}
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Link href={`/bills/${s.id}`} className="font-bold text-teal-700 hover:underline">{t("common.view_print")}</Link>
                            {canRecordReturn && !isVehicle && (
                              <Link href={`/bills/${s.id}/return`} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100">
                                {invoiceManagementCopy.recordReturn}
                              </Link>
                            )}
                            <MessageSendButton
                              phone={phone}
                              recipientName={s.customerName ?? t("common.customer")}
                              context={{ type: "sale", sale: s, business: data.business }}
                              defaultTemplate="bill_receipt"
                              contextId={s.id}
                              variant="compact"
                            />
                            <MessageSendButton
                              phone={phone}
                              recipientName={s.customerName ?? t("common.customer")}
                              context={{ type: "sale", sale: s, business: data.business }}
                              defaultTemplate="sales_quote"
                              contextId={s.id}
                              variant="compact"
                              label={t("bills.quote_whatsapp")}
                            />
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 lg:hidden">
                {pageBills.map((s) => {
                  const isVehicle = vehicleSaleIds.has(s.id);
                  return (
                    <article key={s.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 transition hover:bg-white">
                      <Link href={`/bills/${s.id}`} className="block rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-teal-100">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-mono text-xs font-bold uppercase tracking-wide text-teal-700">{s.billNo ?? s.id.slice(0, 8)}</p>
                              {isVehicle && <ProBadge tone="teal">{t("nav.vehicles")}</ProBadge>}
                            </div>
                            <p className="mt-2 text-base font-bold text-slate-950">{s.customerName || t("bills.walk_in_customer")}</p>
                            <p className="mt-1 text-xs font-semibold text-slate-500">{new Date(s.date).toLocaleString("en-LK", { timeZone: "Asia/Colombo", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</p>
                          </div>
                          <ProBadge tone="slate">{paymentLabel(t, s.paymentMethod)}</ProBadge>
                        </div>
                        <div className="mt-4 flex items-end justify-between">
                          <p className="tabular-nums text-xl font-semibold text-slate-950">{formatLkr(s.total)}</p>
                          <span className="text-xs font-bold text-teal-700">{t("common.view_print")} →</span>
                        </div>
                      </Link>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                        <Link href={`/bills/${s.id}`} className="inline-flex min-h-10 items-center font-bold text-teal-700 hover:underline">
                          {t("common.view_print")}
                        </Link>
                        {canRecordReturn && !isVehicle && (
                          <Link href={`/bills/${s.id}/return`} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100">
                            {invoiceManagementCopy.recordReturn}
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {bills.length > BILLS_PAGE_SIZE && (
                <div className="mt-3">
                  <Pagination
                    page={currentPage}
                    totalPages={totalPages}
                    start={pageStart + 1}
                    end={pageEnd}
                    total={bills.length}
                    pageSize={BILLS_PAGE_SIZE}
                    itemLabel={t("bills.invoices_count")}
                    onPageChange={setPage}
                  />
                </div>
              )}
            </ProCard>
          )}
        </section>

        {orgRole === "owner" && data.voidedSales.length > 0 && (() => {
          const voidDateLocale = locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK";
          const voidCopy = locale === "si"
            ? {
                title: "අවලංගු කළ පරීක්ෂණ බිල්පත්",
                eyebrow: "හිමිකරු විගණන ඉතිහාසය",
                archived: `${data.voidedSales.length} සංරක්ෂිතයි`,
                desc: "මෙම පරීක්ෂණ ගනුදෙනු සක්‍රිය විකුණුම් සහ මූල්‍ය එකතුවලින් ඉවත් කර ඇත. මුල් ඉන්වොයිසි සහ ආපසු භාරදීමේ ලේඛන විගණනය සඳහා සුරක්ෂිතව පවතී.",
                badge: "පරීක්ෂණ · අවලංගුයි",
              }
            : locale === "ta"
              ? {
                  title: "ரத்து செய்யப்பட்ட சோதனை பில்கள்",
                  eyebrow: "உரிமையாளர் தணிக்கை வரலாறு",
                  archived: `${data.voidedSales.length} காப்பகப்படுத்தப்பட்டது`,
                  desc: "இந்த சோதனைப் பரிவர்த்தனைகள் செயலில் உள்ள விற்பனை மற்றும் நிதி மொத்தங்களிலிருந்து விலக்கப்பட்டுள்ளன. மூல பில்கள் மற்றும் திரும்பப் பெறுதல் ஆவணங்கள் தணிக்கைக்காகப் பாதுகாக்கப்படுகின்றன.",
                  badge: "சோதனை · ரத்து",
                }
              : {
                  title: "Voided test bills",
                  eyebrow: "Owner audit history",
                  archived: `${data.voidedSales.length} archived`,
                  desc: "These test transactions are excluded from active sales and financial totals. Original invoices and linked return documents remain preserved for audit.",
                  badge: "Test · voided",
                };
          return (
          <section className="mt-5">
            <ProCard
              title={voidCopy.title}
              eyebrow={voidCopy.eyebrow}
              action={<ProBadge tone="amber">{voidCopy.archived}</ProBadge>}
            >
              <p className="mb-4 text-sm leading-6 text-slate-600">
                {voidCopy.desc}
              </p>
              <div className="space-y-3">
                {data.voidedSales.map((sale) => (
                  <Link
                    key={sale.id}
                    href={`/bills/${sale.id}`}
                    className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4 transition hover:border-amber-300 hover:bg-amber-50 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold text-slate-900">{sale.billNo ?? sale.id}</p>
                      <p className="mt-1 truncate text-sm font-semibold text-slate-700">{sale.lines.map((line) => line.productName).join(", ")}</p>
                      <p className="mt-1 text-xs text-slate-500">{new Date(sale.voidedAt).toLocaleString(voidDateLocale, { timeZone: "Asia/Colombo" })} · {sale.voidReason}</p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">{voidCopy.badge}</span>
                      <span className="font-mono font-bold text-slate-900">{formatLkr(sale.total)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </ProCard>
          </section>
          );
        })()}

      </ProMain>
    </AppShell>
  );
}
