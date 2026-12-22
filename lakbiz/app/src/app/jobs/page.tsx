"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcJobReminderTimeline } from "@/components/ac-job-reminder-timeline";
import { AcRemindersBanner } from "@/components/ac-reminders-banner";
import { AcInAppAlertSettings } from "@/components/ac-in-app-alert-settings";
import { AcServiceDoneDialog } from "@/components/ac-service-done-dialog";
import { useAcInAppAlerts } from "@/hooks/use-ac-in-app-alerts";
import { MessageSendButton } from "@/components/messaging/message-send-button";
import { CallLink, NavigateLink } from "@/components/ui/field-links";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain, ProLoadingState } from "@/components/ui/pro-shell";
import {

  EmptyState,
  SearchInput,
  Tabs,
  FormSection,
  ActionMenu,
  Button,
  type ActionMenuItem,
} from "@/components/ui/primitives";
import { Drawer, DrawerFooter, Dialog, ConfirmDialog } from "@/components/ui/overlay";
import { Dispatch, type Mode } from "@/components/hvac/dispatch";
import { useLedger, useWords, LedgerStatus } from "@/components/hvac/ledger";
import { appointment, eligible, localDay, overdue, unassigned, validMaterial, phoneDigits } from "@/lib/hvac";
import { FormField, TextInput, SelectInput, MoneyInput, DateInput } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { AssetIcon, FilterIcon, CloseIcon } from "@/components/ui/icons";
import {
  AC_BRANDS,
  AC_BTU_OPTIONS,
  AC_JOB_STATUSES,
  jobStatusClass,
  jobStatusLabel,
} from "@/lib/ac-jobs";
import type { ACJobStatus } from "@/lib/ac-jobs";
import {
  AC_JOB_TYPES,
  defaultStatusForJobType,
  jobTypeLabel,
  type ACJobType,
} from "@/lib/ac-job-types";
import {
  canMarkServiceDone,
  computeServiceDueFromDays,
  daysUntilDate,
  DEFAULT_SERVICE_INTERVAL_DAYS,
  resolveServiceIntervalDays,
  SERVICE_INTERVAL_DAY_PRESETS,
  serviceDueLabel,
  serviceDueUrgency,
  serviceDueUrgencyClass,
} from "@/lib/ac-service";
import { formatLkr } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import type { Locale } from "@/lib/i18n/translations";
import type { BusinessInfo } from "@/lib/invoice";
import { defaultTemplateForJob, loadNotificationSettings } from "@/lib/messaging";
import { useNotificationLogs } from "@/lib/messaging/use-notification-logs";
import { useAppStore } from "@/lib/store/use-app-store";
import type { ACJob, ACJobInput, JobAssigneeType, JobItem, JobItemType, JobItemSource, JobItemInput, JobItemDisposition, JobItemWarrantyType, JobStatusEntry, Supplier, Technician } from "@/lib/store/types";
import type { Product } from "@/lib/types";
import { HVAC_COMPONENT_TYPES } from "@/lib/hvac-components";
import { createExpense } from "@/lib/supabase/expenses-client";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { canManageAcJobs, canOperateAcJobs } from "@/lib/org-role/permissions";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { fetchAsset, fetchCustomerAssets, fetchJobAssetId, linkJobAsset, type AcAsset } from "@/lib/supabase/ac-assets-client";
import { computeJobProfitability, type JobLinkedExpense, type JobProfitability } from "@/lib/job-profitability";
import { fetchOrgExpenses } from "@/lib/supabase/expenses-client";
import { invoiceableLinesTotal } from "@/lib/job-invoice";

const UNIT_TYPES = ["Wall mounted", "Cassette", "Ducted", "Ceiling suspended", "Portable", "Window"];

export default function JobsPage() {
  const ledger=useLedger();
  const w=useWords();
  const [focus,setFocus]=useState("");
  const [scheduledTime,setScheduledTime]=useState("");
  const { data, ready, saveACJobToCloud, updateACJobToCloud, deleteACJobToCloud, recordACServiceToCloud, addJobItemToCloud, deleteJobItemToCloud } = useAppStore();
  const { t, locale } = useLocale();
  const { org, orgRole, canSeeFinancials } = useSubscription();
  const canManageJobs = canManageAcJobs(orgRole);
  const canOperateJobs = canOperateAcJobs(orgRole);
  const { canWrite, disabledHint } = useWriteAccess();
  const notificationLogs = useNotificationLogs(org.id);
  const { markAllSeen, enabled: alertsFeatureEnabled } = useAcInAppAlerts();
  // Part 11 — detailed reminder config lives behind a compact trigger,
  // not permanently inline on the main page (see AcInAppAlertSettings's
  // own header comment).
  const [alertSettingsOpen, setAlertSettingsOpen] = useState(false);
  const notifySettings = loadNotificationSettings();
  const { toast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const jobFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (formOpen) jobFormRef.current?.parentElement?.scrollTo({ top: 0 });
  }, [formOpen]);
  const [editing, setEditing] = useState<ACJob | null>(null);
  const [filter, setFilter] = useState<ACJobStatus | "all">("all");
  const [typeFilter, setTypeFilter] = useState<ACJobType | "all">("all");
  const [search, setSearch] = useState("");
  const [jobType, setJobType] = useState<ACJobType>("installation");
  const [assigneeKey, setAssigneeKey] = useState("");
  const [subcontractCost, setSubcontractCost] = useState("");
  const [savingJob, setSavingJob] = useState(false);
  const [updatingJobId, setUpdatingJobId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ACJob | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [serviceDoneJob, setServiceDoneJob] = useState<ACJob | null>(null);
  const [sheetJob, setSheetJob] = useState<ACJob | null>(null);
  // Part 13 — non-blocking cost-completeness check: never prevent
  // completion, just make sure it wasn't an oversight. Holds the exact
  // status-update call so confirming re-issues the same input, not a
  // hardcoded one.
  const [pendingComplete, setPendingComplete] = useState<{ jobId: string; input: Partial<ACJobInput> } | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [brand, setBrand] = useState(AC_BRANDS[0]);
  const [btu, setBtu] = useState(18000);
  const [unitType, setUnitType] = useState(UNIT_TYPES[0]);
  const [unitCount, setUnitCount] = useState(1);
  const [description, setDescription] = useState("");
  const [quotedAmount, setQuotedAmount] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [pipeMeters, setPipeMeters] = useState(4);
  const [status, setStatus] = useState<ACJobStatus>("quote");
  const [scheduledDate, setScheduledDate] = useState("");
  const [serviceIntervalDays, setServiceIntervalDays] = useState(180);
  const [serviceDueManual, setServiceDueManual] = useState(false);
  const [serviceDueDate, setServiceDueDate] = useState("");
  const [amcContract, setAmcContract] = useState(false);
  const [notes, setNotes] = useState("");
  const [complaint, setComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState("");

  const [viewMode,setViewMode]=useState<Mode>("list");
  const initialized=useRef(false);
  useEffect(()=>{
    if(!ready||!data||initialized.current) return;
    initialized.current=true;
    const params=new URLSearchParams(location.search);
    const saved=localStorage.getItem("lakbiz.dispatch.view");
    if(saved==="calendar"||saved==="board"||saved==="cards") setViewMode(saved);
    if(params.has("focus")){setFocus(params.get("focus")||"");setViewMode("list");}
    if(params.has("job"))setSheetJob(data.acJobs.find(j=>j.id===params.get("job"))??null);
    if(params.has("new")&&canOperateJobs&&canWrite){
      if(params.get("new")==="service"){setJobType("service");setStatus(defaultStatusForJobType("service"));setPipeMeters(0);}
      if(params.get("new")==="scheduled"){setStatus("scheduled");setScheduledDate(localDay());}
      setFormOpen(true);
    }
  },[ready,data,canOperateJobs,canWrite]);

  const [teamFilter, setTeamFilter] = useState("all");
  const [sortKey, setSortKey] = useState<"scheduled" | "newest" | "jobNo">("scheduled");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    markAllSeen();
  }, [markAllSeen]);

  // Unsaved-changes guard for the New/Edit drawer (Part 1) — snapshot the
  // form's values the moment it opens, then compare on every render; the
  // drawer only prompts before closing if something actually changed.
  const formSnapshotRef = useRef<string>("");
  const formSnapshot = JSON.stringify([
    customerId, customerName, phone, address, brand, btu, unitType, unitCount,
    quotedAmount, depositAmount, pipeMeters, status, scheduledDate, scheduledTime, serviceIntervalDays,
    serviceDueManual, serviceDueDate, amcContract, notes, complaint, diagnosis, jobType,
    assigneeKey, subcontractCost,
  ]);
  useEffect(() => {
    if (formOpen) formSnapshotRef.current = formSnapshot;
    // Only re-snapshot on open/close transitions, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen]);
  const formDirty = formOpen && formSnapshot !== formSnapshotRef.current;

  // Round 5 finding: JobCard's "Margin" figure (contractor-assigned jobs
  // only) was its own simplified quotedAmount - subcontractCost formula,
  // entirely bypassing computeJobProfitability -- the "one authoritative
  // job-cost/profit calculation" this codebase explicitly established
  // (see job-profitability.ts's own header comment, and Round 2's fix
  // for the same class of cross-page mismatch on Dashboard/Reports/VAT).
  // A contractor job that also has material/other costs recorded showed
  // a Margin here that didn't match Net Profit in the Job Sheet a click
  // away. Same fetch-on-mount pattern job-costing/reports/the Job Sheet
  // drawer itself already use for job-linked Expenses (cloud-only, not
  // part of the local-first store), lifted to the list level so every
  // JobCard can use the real calculation instead of a second one.
  const [jobLinkedExpenseTotals, setJobLinkedExpenseTotals] = useState<Map<string, JobLinkedExpense[]> | null>(null);
  useEffect(() => {
    if (!org.id || !canSeeFinancials) {
      setJobLinkedExpenseTotals(new Map());
      return;
    }
    let cancelled = false;
    void fetchOrgExpenses(org.id).then((result) => {
      if (cancelled) return;
      const totals = new Map<string, JobLinkedExpense[]>();
      for (const e of result.data) {
        if (!e.jobId) continue;
        const list = totals.get(e.jobId) ?? [];
        list.push({ category: e.category, amount: e.amount });
        totals.set(e.jobId, list);
      }
      setJobLinkedExpenseTotals(totals);
    });
    return () => {
      cancelled = true;
    };
  }, [org.id, canSeeFinancials]);

  if (!ready || !data) {
    return (
      <AppShell>
        <ProMain><ProLoadingState label={t("common.loading")} /></ProMain>
      </AppShell>
    );
  }

  const resetForm = () => {
    setCustomerId(""); setCustomerName(""); setPhone(""); setAddress(""); setBrand(AC_BRANDS[0]);
    setBtu(18000); setUnitType(UNIT_TYPES[0]); setUnitCount(1); setDescription("");
    setQuotedAmount(""); setDepositAmount(""); setPipeMeters(4); setStatus("quote"); setScheduledDate("");setScheduledTime("");
    setServiceIntervalDays(180); setServiceDueManual(false); setServiceDueDate(""); setAmcContract(false);
    setJobType("installation"); setAssigneeKey(""); setSubcontractCost(""); setNotes("");
    setComplaint(""); setDiagnosis(""); setEditing(null);
  };

  const openCreate = () => {
    resetForm();
    setFormOpen(true);
  };

  const loadJob = (job: ACJob) => {
    setEditing(job); setCustomerId(job.customerId ?? ""); setCustomerName(job.customerName); setPhone(job.phone ?? "");
    setAddress(job.address); setBrand(job.brand ?? AC_BRANDS[0]); setBtu(job.btu ?? 18000);
    setUnitType(job.unitType ?? UNIT_TYPES[0]); setUnitCount(job.unitCount); setDescription(job.description);
    setQuotedAmount(String(job.quotedAmount || "")); setDepositAmount(String(job.depositAmount || "")); setPipeMeters(job.pipeMeters ?? 4);
    setStatus(job.status); setScheduledDate(job.scheduledDate ?? "");setScheduledTime(job.scheduledTime??""); setServiceIntervalDays(resolveServiceIntervalDays(job));
    setServiceDueManual(job.serviceDueManual ?? false); setServiceDueDate(job.serviceDueDate ?? "");
    setAmcContract(job.amcContract ?? false); setJobType(job.jobType ?? "installation");
    // Older records may only carry the technician's name. Preserve it on reschedule.
    const teamKey = job.assigneeId ? `${job.assigneeType}:${job.assigneeId}` : "";
    setAssigneeKey(teamKey && teamOptions.some(x => x.value === teamKey)
      ? teamKey
      : job.assignedTechnician || job.assigneeId ? "existing" : "");
    setSubcontractCost(String(job.subcontractCost ?? "")); setNotes(job.notes ?? "");
    setComplaint(job.complaint ?? ""); setDiagnosis(job.diagnosis ?? ""); setFormOpen(true);
  };

  const autoServiceDuePreview = (): string | undefined => {
    const interval = serviceIntervalDays || DEFAULT_SERVICE_INTERVAL_DAYS;
    const today = new Date().toISOString().slice(0, 10);
    const base = jobType === "installation" ? editing?.installedDate ?? (status === "installed" ? today : scheduledDate || today) : scheduledDate || today;
    if (jobType === "installation" && status !== "installed" && !scheduledDate) return undefined;
    return computeServiceDueFromDays(base, interval);
  };

  const buildInput = () => {
    const [aType, aId] = assigneeKey === "existing"
      ? [editing?.assigneeType, editing?.assigneeId]
      : assigneeKey
      ? (assigneeKey.split(":") as [JobAssigneeType, string])
      : [undefined, undefined];
    const assigneeName = assigneeKey === "existing"
      ? editing?.assignedTechnician
      : aType === "team"
        ? data.technicians.find((x) => x.id === aId)?.name
        : aType === "contractor"
          ? data.contractors.find((x) => x.id === aId)?.name
          : undefined;
    return {
      jobType,
      assignedTechnician: assigneeName,
      assigneeType: aType,
      assigneeId: aId,
      subcontractCost: canManageJobs && aType === "contractor" ? Number(subcontractCost) || 0 : undefined,
      serviceDueManual,
      serviceDueDate: serviceDueManual ? serviceDueDate || undefined : autoServiceDuePreview(),
      serviceIntervalDays,
      customerId: customerId || undefined,
      customerName: customerName || "Customer",
      phone,
      address,
      brand,
      btu,
      unitType,
      unitCount,
      description: description || `${brand} ${btu} BTU ${unitType} × ${unitCount}`,
      quotedAmount: Number(quotedAmount) || 0,
      depositAmount: Number(depositAmount) || 0,
      pipeMeters,
      status,
      scheduledDate:editing?scheduledDate:scheduledDate||undefined,
      scheduledTime: scheduledDate ? scheduledTime : "",
      amcContract,
      installedDate: status === "installed" && !editing?.installedDate ? new Date().toISOString().slice(0, 10) : editing?.installedDate,
      notes,
      complaint: complaint || undefined,
      diagnosis: diagnosis || undefined,
    };
  };

  const handleJobSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!address.trim() || !customerName.trim() || savingJob) return;
    if(posted&&(Number(depositAmount)!==posted.doc.job.depositAmount||Number(quotedAmount)!==posted.doc.job.quotedAmount)){
      toast({tone:"error",title:w("Review the issued invoice first.","පළමුව ඉන්වොයිසිය බලන්න.","முதலில் விலைப்பட்டியலைப் பார்க்கவும்.")});return;
    }
    if(phone && phone!==editing?.phone && !phoneDigits(phone)) {
      toast({tone:"error",title:w("Check the phone number or include the country code.","දුරකථන අංකය සහ රටේ කේතය බලන්න.","தொலைபேசி எண் மற்றும் நாட்டுக் குறியீட்டைச் சரிபார்க்கவும்.")});return;
    }
    if(pipeMeters!==editing?.pipeMeters && pipeMeters!==0 && (!validMaterial(pipeMeters,"m")||Math.abs(pipeMeters*100-Math.round(pipeMeters*100))>1e-7)){
      toast({tone:"error",title:w("Check pipe length in metres (up to two decimals).","නළ දිග මීටර් වලින් බලන්න.","குழாய் நீளத்தை மீட்டரில் சரிபார்க்கவும்.")});return;
    }
    if(scheduledTime&&!scheduledDate){toast({tone:"error",title:t("common.date")});return;}
    const changedAmounts = !editing || Number(quotedAmount) !== editing.quotedAmount ||
      Number(depositAmount) !== editing.depositAmount;
    if (canSeeFinancials && changedAmounts && !posted && (Number(quotedAmount) < 0 || Number(depositAmount) < 0 ||
        Number(depositAmount) > Number(quotedAmount))) {
      toast({ tone: "error", title: w("Check the quote and deposit. The deposit cannot exceed the quote.",
        "අත්තිකාරම මිල ගණන ඉක්මවිය නොහැක.", "முன்பணம் விலை மதிப்பீட்டை விட அதிகமாக இருக்கக் கூடாது.") });
      return;
    }
    const input = buildInput();
    setSavingJob(true);
    const result = await saveACJobToCloud(input, editing?.id);
    setSavingJob(false);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    toast({ tone: "success", title: editing ? t("jobs.updated") : t("jobs.created") });
    setFormOpen(false);
    resetForm();
  };

  const applyJobStatusUpdate = async (jobId: string, input: Partial<ACJobInput>) => {
    setUpdatingJobId(jobId);
    const result = await updateACJobToCloud(jobId, input);
    setUpdatingJobId(null);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
    }
  };

  // Part 13, docs/JOB_PARTS_ARCHITECTURE.md — "do not completely block
  // completion... warning: 'No job costs have been recorded. Complete
  // anyway?' Authorized user can continue." Only intercepts the
  // transition to "completed"; every other status change (schedule,
  // installed) goes straight through, unchanged.
  const handleJobStatusUpdate = async (jobId: string, input: Partial<ACJobInput>) => {
    if (updatingJobId) return;
    if (input.status === "completed" && !data.jobItems.some((i) => i.jobId === jobId)) {
      setPendingComplete({ jobId, input });
      return;
    }
    await applyJobStatusUpdate(jobId, input);
  };

  const confirmCompleteWithoutCosts = async () => {
    if (!pendingComplete) return;
    const { jobId, input } = pendingComplete;
    setPendingComplete(null);
    await applyJobStatusUpdate(jobId, input);
  };

  const confirmDeleteJob = async () => {
    if (!deleteTarget || deletingJobId) return;
    setDeletingJobId(deleteTarget.id);
    const result = await deleteACJobToCloud(deleteTarget.id);
    setDeletingJobId(null);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    if (editing?.id === deleteTarget.id) { resetForm(); setFormOpen(false); }
    if (serviceDoneJob?.id === deleteTarget.id) setServiceDoneJob(null);
    if (sheetJob?.id === deleteTarget.id) setSheetJob(null);
    toast({ tone: "success", title: t("common.delete"), description: deleteTarget.jobNo });
    setDeleteTarget(null);
  };

  // Same authoritative-calculation fix as above -- built once here
  // rather than re-filtering data.jobItems per card.
  const jobItemsByJob = new Map<string, typeof data.jobItems>();
  for (const item of data.jobItems) {
    const list = jobItemsByJob.get(item.jobId) ?? [];
    list.push(item);
    jobItemsByJob.set(item.jobId, list);
  }

  const query = search.trim().toLowerCase();
  const teamOptions = [
    { value: "all", label: t("jobs.all_types") },
    ...data.technicians.filter((x) => x.active).map((x) => ({ value: `team:${x.id}`, label: x.name })),
    ...data.contractors.filter((x) => x.active).map((x) => ({ value: `contractor:${x.id}`, label: x.name })),
  ];
  const jobs = data.acJobs
    .filter((j) => {
      if(focus==="unassigned"&&!unassigned(j))return false;
      if(focus==="overdue"&&!overdue(j,localDay()))return false;
      const type = j.jobType ?? "installation";
      if (typeFilter !== "all" && type !== typeFilter) return false;
      if (filter !== "all" && j.status !== filter) return false;
      if (teamFilter !== "all" && `${j.assigneeType}:${j.assigneeId}` !== teamFilter) return false;
      if (!query) return true;
      return (
        j.jobNo.toLowerCase().includes(query) ||
        j.customerName.toLowerCase().includes(query) ||
        [j.address,j.phone,j.brand,j.btu,j.description,j.assignedTechnician].join(" ").toLowerCase().includes(query)
      );
    })
    .sort((a, b) => {
      if (sortKey === "jobNo") return a.jobNo < b.jobNo ? -1 : a.jobNo > b.jobNo ? 1 : 0;
      if (sortKey === "newest") return a.id < b.id ? 1 : -1;
      // "scheduled": soonest scheduled date first, unscheduled jobs last.
      return appointment(a).localeCompare(appointment(b));
    });
  const activeFilterCount = [typeFilter !== "all", filter !== "all", teamFilter !== "all"].filter(Boolean).length;
  const pending = data.acJobs.filter((j) => ["quote", "deposit_received", "scheduled"].includes(j.status));
  const scheduled = data.acJobs.filter((j) => j.status === "scheduled");
  const serviceDue=data.acJobs.filter(j=>overdue(j,localDay()));
  const quoteTotal = data.acJobs.filter(j=>j.status!=="cancelled").reduce((sum, j) => sum + j.quotedAmount, 0);

  const posted=editing?ledger.register.get(editing.id):undefined;

  return (
    <AppShell>
      <ProMain>
        <div className="hv-head mb-3">
          <div><small>HVAC · {org.name}</small><h1>{t("jobs.title")}</h1></div>
          <div className="hv-actions">
            {canOperateJobs&&<button className="hv-btn" onClick={()=>setAlertSettingsOpen(true)}>{w("Reminders","සිහිගැන්වීම්","நினைவூட்டல்கள்")}</button>}
            {canOperateJobs&&<button className="hv-btn primary" disabled={!canWrite} onClick={openCreate}>{t("jobs.new")}</button>}
          </div>
        </div>
        <div className="hv-strip hv-jobs-summary">
          <span>{w("Pending", "පොරොත්තුවෙන්", "நிலுவை")} <b>{pending.length}</b></span>
          <span>{w("Scheduled","සැලසුම් කළ","திட்டமிட்டவை")} <b>{scheduled.length}</b></span>
          <span>{w("Overdue","කල් ඉකුත්","தாமதம்")} <b className={serviceDue.length ? "hv-danger" : ""}>{serviceDue.length}</b></span>
          <span>{w("Unassigned","පවරා නැත","ஒதுக்கப்படவில்லை")} <b className={data.acJobs.some(unassigned)?"hv-warn":""}>{data.acJobs.filter(unassigned).length}</b></span>
          {canSeeFinancials&&<span>{t("jobs.quote_label")} <b>{formatLkr(quoteTotal)}</b></span>}
        </div>
        <WriteDisabledHint className="mb-4" />
        <LedgerStatus ledger={ledger}/>



        <Dialog open={alertSettingsOpen} onClose={() => setAlertSettingsOpen(false)} title={t("ac_alerts.settings_title")} size="sm">
          {alertSettingsOpen && <AcRemindersBanner/>}
          {alertsFeatureEnabled&&<AcInAppAlertSettings />}
        </Dialog>

        {/* Simplified toolbar (Part 5): search + one dropdown per filter
            instead of ~13 individual pill buttons. Dropdowns collapse into
            a "Filters" sheet below md so the bar itself stays to search +
            the view toggle on mobile. */}
        <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder={t("cust.search_placeholder")} className="min-w-[180px] flex-1" />

          <div className="hidden items-center gap-2 md:flex">
            <SelectInput
              ariaLabel={t("jobs.filter_type")}
              value={typeFilter}
              onChange={(v) => setTypeFilter(v as ACJobType | "all")}
              className="w-auto"
              options={[
                { value: "all", label: t("jobs.all_types") },
                ...AC_JOB_TYPES.map((tpe) => ({ value: tpe.value, label: jobTypeLabel(tpe.value,locale) })),
              ]}
            />
            <SelectInput
              ariaLabel={t("jobs.filter_status")}
              value={filter}
              onChange={(v) => setFilter(v as ACJobStatus | "all")}
              className="w-auto"
              options={[
                { value: "all", label: `${t("jobs.all")} (${data.acJobs.length})` },
                ...AC_JOB_STATUSES.map((s) => ({ value: s.value, label: s.value==="scheduled"?w("Scheduled","සැලසුම් කළ","திட்டமிட்டவை"):jobStatusLabel(s.value,locale) })),
              ]}
            />
            <SelectInput
              ariaLabel={t("jobs.filter_team")}
              value={teamFilter}
              onChange={setTeamFilter}
              className="w-auto"
              options={[{ value: "all", label: t("jobs.filter_all_teams") }, ...teamOptions.slice(1)]}
            />
            <SelectInput
              ariaLabel={t("jobs.sort")}
              value={sortKey}
              onChange={(v) => setSortKey(v as typeof sortKey)}
              className="w-auto"
              options={[
                { value: "scheduled", label: t("jobs.sort_scheduled") },
                { value: "newest", label: t("jobs.sort_newest") },
                { value: "jobNo", label: t("jobs.sort_job_no") },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 md:hidden"
          >
            <FilterIcon className="h-4 w-4" />
            {t("jobs.filters")}
            {activeFilterCount > 0 && (
              <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

        </div>
        <div className="hv-head mb-3">
          <div className="hv-actions">
            {(["list","board","calendar","cards"] as const).map((mode,i)=><button key={mode} type="button" className="hv-btn" aria-pressed={viewMode===mode} onClick={()=>{setViewMode(mode);localStorage.setItem("lakbiz.dispatch.view",mode);}}>
              {[t("jobs.view_list"),w("Board","පුවරුව","பலகை"),w("Calendar","දින දර්ශනය","நாட்காட்டி"),t("jobs.view_cards")][i]}
            </button>)}
          </div>
          <div className="hv-actions">{["unassigned","overdue"].map((name,i)=><button key={name} className="hv-btn" aria-pressed={focus===name} onClick={()=>setFocus(focus===name?"":name)}>{i?w("Overdue","කල් ඉකුත්","தாமதம்"):w("Unassigned","පවරා නැත","ஒதுக்கப்படவில்லை")}</button>)}</div>
        </div>

        {/* Mobile filters sheet — the same three dropdowns, full-width. */}
        <Drawer
          open={mobileFiltersOpen}
          onClose={() => setMobileFiltersOpen(false)}
          title={t("jobs.filters")}
          size="sm"
          footer={
            <DrawerFooter
              onCancel={() => setMobileFiltersOpen(false)}
              cancelLabel={t("common.close")}
              primaryLabel={t("common.done")}
              onPrimary={() => setMobileFiltersOpen(false)}
            />
          }
        >
          <div className="space-y-4">
            <FormField label={t("jobs.filter_type")}>
              <SelectInput
                value={typeFilter}
                onChange={(v) => setTypeFilter(v as ACJobType | "all")}
                options={[{ value: "all", label: t("jobs.all_types") }, ...AC_JOB_TYPES.map((tpe) => ({ value: tpe.value, label: jobTypeLabel(tpe.value,locale) }))]}
              />
            </FormField>
            <FormField label={t("jobs.filter_status")}>
              <SelectInput
                value={filter}
                onChange={(v) => setFilter(v as ACJobStatus | "all")}
                options={[{ value: "all", label: `${t("jobs.all")} (${data.acJobs.length})` }, ...AC_JOB_STATUSES.map((s) => ({ value: s.value, label: s.value==="scheduled"?w("Scheduled","සැලසුම් කළ","திட்டமிட்டவை"):jobStatusLabel(s.value,locale) }))]}
              />
            </FormField>
            <FormField label={t("jobs.filter_team")}>
              <SelectInput value={teamFilter} onChange={setTeamFilter} options={[{ value: "all", label: t("jobs.filter_all_teams") }, ...teamOptions.slice(1)]} />
            </FormField>
            <FormField label={t("jobs.sort")}>
              <SelectInput
                value={sortKey}
                onChange={(v) => setSortKey(v as typeof sortKey)}
                options={[
                  { value: "scheduled", label: t("jobs.sort_scheduled") },
                  { value: "newest", label: t("jobs.sort_newest") },
                  { value: "jobNo", label: t("jobs.sort_job_no") },
                ]}
              />
            </FormField>
          </div>
        </Drawer>

        {jobs.length === 0 ? (
          <EmptyState
            title={t("jobs.no_jobs")}
            description={t("jobs.no_jobs_hint")}
            action={
              data.acJobs.length === 0 && canWrite && canOperateJobs ? (
                <button type="button" onClick={openCreate} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700">{t("jobs.new")}</button>
              ) : undefined
            }
          />
        ) : viewMode !== "cards" ? (
          <Dispatch jobs={jobs} mode={viewMode} register={ledger.register} money={ledger.ready}
            open={setSheetJob} service={canOperateJobs&&canWrite?setServiceDoneJob:undefined} edit={canOperateJobs&&canWrite?loadJob:undefined}
            complete={canOperateJobs&&canWrite?(job)=>void handleJobStatusUpdate(job.id,job.status==="scheduled"&&job.jobType==="installation"?{status:"installed",installedDate:localDay()}:{status:"completed"}):undefined}
          />
        ) : (
          <div className="hv-job-cards">
            {jobs.map((job) => (
              <JobCard issued={ledger.register.get(job.id)} ledgerReady={ledger.ready}
                key={job.id}
                job={job}
                profit={computeJobProfitability(job, jobItemsByJob.get(job.id) ?? [], jobLinkedExpenseTotals?.get(job.id) ?? [])}
                assigneePhone={job.assigneeType === "team" ? data.technicians.find((x) => x.id === job.assigneeId)?.phone : job.assigneeType === "contractor" ? data.contractors.find((x) => x.id === job.assigneeId)?.phone : undefined}
                locale={locale}
                business={data.business}
                notificationLogs={notificationLogs}
                notifySettings={notifySettings}
                canManageJobs={canManageJobs&&!ledger.register.has(job.id)}
                canOperateJobs={canOperateJobs}
                canSeeFinancials={canSeeFinancials}
                canWrite={canWrite}
                disabledHint={disabledHint}
                onServiceDone={() => setServiceDoneJob(job)}
                onJobSheet={() => setSheetJob(job)}
                onEdit={() => loadJob(job)}
                onSchedule={() => {loadJob(job);setStatus("scheduled");}}
                onInstalled={() => void handleJobStatusUpdate(job.id, { status: "installed", installedDate: localDay() })}
                onComplete={() => void handleJobStatusUpdate(job.id, { status: "completed" })}
                onDelete={() => setDeleteTarget(job)}
                deleting={deletingJobId === job.id}
              />
            ))}
          </div>
        )}
      </ProMain>

      {/* Create / edit drawer — grouped into named sections (Part 2) instead
          of one flat ~20-field list; Advanced collapses service-interval/
          service-due/AMC since those are touched far less often than the
          fields above. Cancel/Save live in a DrawerFooter outside the
          scrollable body, so Save is never scrolled out of view. */}
      <Drawer
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `${t("jobs.edit_job")} ${editing.jobNo}` : t("jobs.new_job")}
        size="lg"
        unsavedChanges={formDirty}
        toolbar={
          <nav aria-label={w("Jump to section", "කොටසට යන්න", "பகுதிக்குச் செல்")} className="hv-job-section-nav">
            {[
              ["schedule", t("jobs.section_schedule")],
              ["customer", t("jobs.section_customer_site")],
              ["equipment", t("jobs.section_equipment")],
              ...(canSeeFinancials ? [["commercial", t("jobs.section_commercial")]] : []),
              ["work", t("jobs.section_work_details")],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-controls={"job-section-" + id}
                className="hv-job-section-link"
                onClick={() => {
                  const section = document.getElementById("job-section-" + id);
                  const scrollBody = jobFormRef.current?.parentElement;
                  if (!section || !scrollBody) return;
                  scrollBody.scrollTo({
                    top: scrollBody.scrollTop + section.getBoundingClientRect().top - scrollBody.getBoundingClientRect().top - 10,
                    behavior: "auto",
                  });
                }}
              >
                {label}
              </button>
            ))}
          </nav>
        }
        footer={
          <DrawerFooter
            onCancel={() => setFormOpen(false)}
            primaryLabel={savingJob ? t("common.saving") : editing ? t("jobs.update_job") : t("jobs.create")}
            primaryType="submit"
            primaryForm="job-form"
            primaryDisabled={!canWrite || savingJob}
            primaryLoading={savingJob}
          />
        }
      >
        <form ref={jobFormRef} id="job-form" onSubmit={handleJobSubmit} className="space-y-4 hv-job-form">
          <FormSection id="job-section-schedule" title={t("jobs.section_schedule")}>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t("common.status")}>
                <SelectInput value={status} onChange={(v) => setStatus(v as ACJobStatus)} options={AC_JOB_STATUSES.map((s) => ({ value: s.value, label: s.value==="scheduled"?w("Scheduled","සැලසුම් කළ","திட்டமிட்டவை"):jobStatusLabel(s.value,locale) }))} />
              </FormField>
              <FormField label={t("common.date")}>
                <DateInput value={scheduledDate} onChange={setScheduledDate} />
              </FormField>
              <FormField label={w("Appointment time","හමුවීමේ වේලාව","சந்திப்பு நேரம்")}>
                <TextInput aria-label={w("Appointment time","හමුවීමේ වේලාව","சந்திப்பு நேரம்")} type="time" value={scheduledTime} onChange={e=>setScheduledTime(e.target.value)}/>
              </FormField>
            <FormField label={t("jobs.assignee")}>
              <SelectInput
                value={assigneeKey}
                onChange={setAssigneeKey}
                options={[
                  { value: "", label: t("jobs.assignee_unassigned") },
                  ...(editing && (editing.assignedTechnician || editing.assigneeId) && !teamOptions.some(
                    x => x.value === `${editing.assigneeType}:${editing.assigneeId}`
                  ) ? [{ value: "existing", label: editing.assignedTechnician || editing.assigneeId || "" }] : []),
                  ...data.technicians.filter((x) => x.active).map((x) => ({ value: `team:${x.id}`, label: `${x.name} (${t("work.team")})` })),
                  ...data.contractors.filter((x) => x.active).map((x) => ({ value: `contractor:${x.id}`, label: `${x.name}${x.company ? ` (${x.company})` : ""} (${t("work.contractors")})` })),
                ]}
              />
            </FormField>
            </div>
            {canSeeFinancials && assigneeKey.startsWith("contractor:") && (
              <FormField label={t("jobs.subcontract_cost")}>
                <MoneyInput value={subcontractCost} onChange={setSubcontractCost} />
              </FormField>
            )}
          </FormSection>

          <FormSection title={t("jobs.section_job_type")}>
            <div className="flex flex-wrap gap-2">
              {AC_JOB_TYPES.map((tpe) => (
                <button key={tpe.value} type="button" aria-pressed={jobType===tpe.value} onClick={() => { setJobType(tpe.value); if (!editing) setStatus(defaultStatusForJobType(tpe.value)); }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${jobType === tpe.value ? "bg-teal-600 text-white" : "border border-slate-300 bg-white text-slate-600"}`}>
                  {jobTypeLabel(tpe.value,locale)}
                </button>
              ))}
            </div>
          </FormSection>

          <FormSection id="job-section-customer" title={t("jobs.section_customer_site")}>
            <FormField label={t("jobs.customer_opt")}>
              <SelectInput
                value={customerId}
                disabled={!!posted}
                onChange={(v) => {
                  setCustomerId(v);
                  const c = data.customers.find((x) => x.id === v);
                  if (c) { setCustomerName(c.name); setPhone(c.phone ?? ""); setAddress(c.address ?? ""); }
                }}
                options={[{ value: "", label: t("jobs.customer_opt") }, ...data.customers.map((c) => ({ value: c.id, label: c.name }))]}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t("jobs.customer_name")}>
                <TextInput required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
              </FormField>
              <FormField label={t("common.phone")}>
                <TextInput value={phone} onChange={(e) => setPhone(e.target.value)} />
                {/* Reported: editing a customer's phone on /customers left this
                    job showing the old number -- expected, not a bug. A job's
                    contact fields are a snapshot copied in the moment a
                    customer is picked above (site phone can legitimately
                    diverge from the customer's registered one), not a live
                    join, so a later edit on the customer record never
                    reaches jobs that already captured their own copy. Surface
                    the drift instead of silently re-syncing it -- opt-in,
                    one click, only shown once the two numbers actually
                    differ. */}
                {customerId && (() => {
                  const linkedCustomer = data.customers.find((x) => x.id === customerId);
                  if (!linkedCustomer || (linkedCustomer.phone ?? "") === phone) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setPhone(linkedCustomer.phone ?? "")}
                      className="mt-1 text-left text-xs font-semibold text-teal-700 hover:underline"
                    >
                      {locale === "si"
                        ? `පාරිභෝගිකයාගේ දැනට ඇති දුරකථනය භාවිත කරන්න (${linkedCustomer.phone || "—"})`
                        : `Use customer's current phone (${linkedCustomer.phone || "—"})`}
                    </button>
                  );
                })()}
              </FormField>
            </div>
            <FormField label={t("jobs.site_address")}>
              <TextInput required value={address} onChange={(e) => setAddress(e.target.value)} />
            </FormField>
          </FormSection>

          <FormSection id="job-section-equipment" title={t("jobs.section_equipment")}>
            <FormField label={w("Model / description","මාදිලිය / විස්තරය","மாதிரி / விளக்கம்")}>
              <TextInput value={description} onChange={e=>setDescription(e.target.value)}/>
            </FormField>
            <div className="grid grid-cols-3 gap-3">
              <FormField label={w("Brand","වෙළඳ නාමය","தயாரிப்பு")}>
                <SelectInput value={brand} onChange={setBrand} options={AC_BRANDS.map((b) => ({ value: b, label: b }))} />
              </FormField>
              <FormField label="BTU">
                <SelectInput value={String(btu)} onChange={(v) => setBtu(Number(v))} options={AC_BTU_OPTIONS.map((b) => ({ value: String(b), label: `${b} BTU` }))} />
              </FormField>
              <FormField label={t("jobs.units")}>
                <TextInput type="number" min={1} value={String(unitCount)} onChange={(e) => setUnitCount(Number(e.target.value))} />
              </FormField>
            </div>
            <FormField label="Unit type">
              <SelectInput value={unitType} onChange={setUnitType} options={UNIT_TYPES.map((u) => ({ value: u, label: u }))} />
            </FormField>
            {jobType === "installation" && (
              <FormField label={t("jobs.pipe_est")}>
                <TextInput type="number" step="0.01" min={0} value={String(pipeMeters)} onChange={(e) => setPipeMeters(Number(e.target.value))} />
                {pipeMeters>100&&<p role="alert" className="hv-warn">{w("Unusual length. Check metres and decimal point.","දිග සහ දශම ලකුණ බලන්න.","நீளத்தையும் தசமத்தையும் சரிபார்க்கவும்.")}</p>}
              </FormField>
            )}
          </FormSection>

          {canSeeFinancials&&<FormSection id="job-section-commercial" title={t("jobs.section_commercial")}>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t("jobs.quote")}>
                <MoneyInput value={quotedAmount} disabled={!!posted || (!!editing && !ledger.ready)} onChange={setQuotedAmount} />
              </FormField>
              <FormField label={t("jobs.deposit")}>
                <MoneyInput value={depositAmount} disabled={!!posted || (!!editing && !ledger.ready)} onChange={setDepositAmount} />
              </FormField>
            </div>
          </FormSection>}

          <FormSection id="job-section-work" title={t("jobs.section_work_details")}>
            <FormField label={t("jobs.complaint")} hint={t("jobs.complaint_hint")}>
              <TextInput value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder={t("jobs.complaint_ph")} />
            </FormField>
            <FormField label={t("jobs.diagnosis")} hint={t("jobs.diagnosis_hint")}>
              <TextInput value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} placeholder={t("jobs.diagnosis_ph")} />
            </FormField>
            <FormField label={t("jobs.job_notes")}>
              <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </FormSection>

          <FormSection
            title={t("jobs.section_advanced")}
            hint={t("jobs.section_advanced_hint")}
            collapsible
            defaultOpen={false}
          >
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase text-slate-500">{t("jobs.service_interval_days")}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SERVICE_INTERVAL_DAY_PRESETS.map((d) => (
                  <button key={d} type="button" onClick={() => setServiceIntervalDays(d)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${serviceIntervalDays === d ? "bg-teal-600 text-white" : "border border-slate-300 bg-white text-slate-600"}`}>
                    {d} {t("jobs.days")}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase text-slate-500">{t("jobs.service_due_section")}</p>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input type="radio" checked={!serviceDueManual} onChange={() => { setServiceDueManual(false); setServiceDueDate(""); }} />
                  {t("jobs.service_due_auto")}
                </label>
                <label className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input type="radio" checked={serviceDueManual} onChange={() => { setServiceDueManual(true); setServiceDueDate(serviceDueDate || autoServiceDuePreview() || ""); }} />
                  {t("jobs.service_due_manual")}
                </label>
              </div>
              {serviceDueManual ? (
                <DateInput value={serviceDueDate} onChange={setServiceDueDate} className="mt-2" />
              ) : (
                <p className="mt-2 text-sm font-medium text-teal-800">{autoServiceDuePreview() ? `${t("jobs.service_due_label")}: ${autoServiceDuePreview()}` : t("jobs.service_due_auto_hint")}</p>
              )}
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={amcContract} onChange={(e) => setAmcContract(e.target.checked)} />
              {t("jobs.amc")}
            </label>
          </FormSection>
        </form>
      </Drawer>

      <AcServiceDoneDialog
        job={serviceDoneJob}
        business={data.business}
        open={!!serviceDoneJob}
        onClose={() => setServiceDoneJob(null)}
        onConfirm={async (input) => {
          if (!serviceDoneJob) return { ok: false, error: t("common.save_failed") };
          const result = await recordACServiceToCloud(serviceDoneJob.id, input);
          if (result.ok) toast({ tone: "success", title: t("jobs.service_done_saved") });
          return result;
        }}
      />

      {sheetJob && (
        <JobSheetDrawer issued={ledger.register.get(sheetJob.id)}
          job={data.acJobs.find(j=>j.id===sheetJob.id)??sheetJob}
          locale={locale}
          business={data.business}
          items={data.jobItems.filter((i) => i.jobId === sheetJob.id)}
          history={data.jobStatusHistory.filter((h) => h.jobId === sheetJob.id)}
          products={data.products}
          suppliers={data.suppliers}
          technicians={data.technicians}
          orgId={org.isAuthenticated ? org.id : null}
          canSeeFinancials={canSeeFinancials}
          canOperateJobs={canOperateJobs}
          canManageJobs={canManageJobs&&!ledger.register.has(sheetJob.id)}
          canWrite={canWrite}
          onAddItem={addJobItemToCloud}
          onDeleteItem={deleteJobItemToCloud}
          onEdit={() => { setSheetJob(null); loadJob(sheetJob); }}
          onDelete={() => { setSheetJob(null); setDeleteTarget(sheetJob); }}
          onClose={() => setSheetJob(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t("jobs.delete_confirm")}
        description={deleteTarget?.jobNo}
        tone="danger"
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        loading={!!deletingJobId}
        onConfirm={() => void confirmDeleteJob()}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={!!pendingComplete}
        title={t("jobs.no_costs_recorded")}
        description={t("jobs.no_costs_recorded_hint")}
        confirmLabel={t("jobs.complete_anyway")}
        cancelLabel={t("common.cancel")}
        loading={!!updatingJobId}
        onConfirm={() => void confirmCompleteWithoutCosts()}
        onClose={() => setPendingComplete(null)}
      />
    </AppShell>
  );
}

function JobCard({
  issued, ledgerReady, job, profit, assigneePhone, locale, business, notificationLogs, notifySettings,
  canManageJobs, canOperateJobs, canSeeFinancials, canWrite, disabledHint,
  onServiceDone, onJobSheet, onEdit, onSchedule, onInstalled, onComplete, onDelete, deleting,
}: {
  issued?: ReturnType<ReturnType<typeof useLedger>["register"]["get"]>;
  ledgerReady: boolean;
  job: ACJob;
  profit: JobProfitability;
  assigneePhone?: string;
  locale: Locale;
  business: BusinessInfo;
  notificationLogs: ReturnType<typeof useNotificationLogs>;
  notifySettings: ReturnType<typeof loadNotificationSettings>;
  canManageJobs: boolean;
  canOperateJobs: boolean;
  canSeeFinancials: boolean;
  canWrite: boolean;
  disabledHint: string | null;
  onServiceDone: () => void;
  onJobSheet: () => void;
  onEdit: () => void;
  onSchedule: () => void;
  onInstalled: () => void;
  onComplete: () => void;
  onDelete: () => void;
  deleting?: boolean;
}) {
  const { t } = useLocale();
  const w = useWords();
  const router = useRouter();
  const bill = ledgerReady ? issued : undefined;
  const invoiceHref = "/jobs/" + encodeURIComponent(job.id) + "/invoice";
  const quoteBalance = Math.max(0, job.quotedAmount - job.depositAmount);
  const isContractor = job.assigneeType === "contractor";
  const late = overdue(job, localDay());
  const [messageTarget, setMessageTarget] = useState<"customer" | "assignee" | null>(null);
  const displayDate = (day: string) => new Date(day.slice(0, 10) + "T12:00:00Z").toLocaleDateString(
    locale === "en" ? "en-GB" : locale + "-LK",
    { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Colombo" },
  );
  const equipment = job.description || [job.brand, job.btu && job.btu + " BTU", job.unitType, job.unitCount && "× " + job.unitCount].filter(Boolean).join(" ");
  const serviceAction = job.status === "service_due" || (job.status === "completed" && late);
  const statusAction = !canOperateJobs ? null :
    job.status === "quote" || job.status === "deposit_received"
      ? { label: w("Schedule / edit", "සැලසුම් / වෙනස් කරන්න", "அட்டவணை / திருத்து"), onClick: onSchedule }
      : job.status === "scheduled"
        ? job.jobType === "installation" ? { label: t("jobs.mark_installed"), onClick: onInstalled } : { label: t("jobs.complete"), onClick: onComplete }
        : serviceAction
          ? { label: w("Record service", "සේවාව සටහන් කරන්න", "சேவையைப் பதிவு செய்"), onClick: onServiceDone }
          : job.status === "installed"
            ? { label: t("jobs.complete"), onClick: onComplete }
            : null;

  const invoiceAction = bill
    ? bill.due > 0
      ? w("Receive payment", "ගෙවීම ගන්න", "பணம் பெறு")
      : t("jinv.view_invoice")
    : eligible(job)
      ? w("Create invoice", "ඉන්වොයිසිය සාදන්න", "விலைப்பட்டியல் உருவாக்கு")
      : "";
  const menuItems: ActionMenuItem[] = [
    ...(job.phone ? [{ label: t("msg.send_message"), onSelect: () => setMessageTarget("customer") }] : []),
    ...(canOperateJobs && assigneePhone && job.assignedTechnician
      ? [{ label: t("jobs.notify_assignee"), onSelect: () => setMessageTarget("assignee") }]
      : []),
    ...(canOperateJobs && canMarkServiceDone(job) && !serviceAction
      ? [{ label: t("jobs.service_done"), onSelect: onServiceDone, disabled: !canWrite }]
      : []),
    ...(canSeeFinancials ? [{ label: t("jinv.view_invoice"), onSelect: () => router.push(invoiceHref) }] : []),
    ...(canOperateJobs ? [{ label: t("common.edit"), onSelect: onEdit, disabled: !canWrite }] : []),
    ...(canManageJobs ? [{ label: deleting ? t("common.saving") : t("common.delete"), onSelect: onDelete, tone: "danger" as const, disabled: !canWrite || deleting }] : []),
  ];

  return (
    <article className={"hv-job-card" + (late ? " is-overdue" : "")}>
      <div className="hv-job-card-heading">
        <div>
          <p className="hv-job-ref">{job.jobNo}</p>
          <button type="button" onClick={onJobSheet} className="hv-job-customer">{job.customerName || job.jobNo}</button>
          <p className="hv-card-muted">{jobTypeLabel(job.jobType ?? "installation", locale)}</p>
        </div>
        <span className={`hv-job-stage ${jobStatusClass(job.status)}`}>
          {job.status === "scheduled" && job.jobType !== "installation" ? w("Scheduled", "සැලසුම් කර ඇත", "திட்டமிடப்பட்டது") : jobStatusLabel(job.status, locale)}
          {job.amcContract && " · AMC"}
        </span>
      </div>

      <div className="hv-card-site">
        <div>
          <p className="hv-job-equipment">{equipment}</p>
          {job.address && <p className="hv-card-muted">{job.address}</p>}
        </div>
        {job.address && <NavigateLink address={job.address} label={t("common.navigate")} variant="icon" />}
      </div>

      <div className="hv-card-details">
        <div>
          <small>{t("jobs.assignee")}</small>
          <b className={unassigned(job) ? "hv-warn" : ""}>{job.assignedTechnician || (unassigned(job) ? w("Unassigned", "පවරා නැත", "ஒதுக்கப்படவில்லை") : "—")}</b>
          {job.assignedTechnician && job.assigneeType && <span className="hv-card-muted"> · {isContractor ? t("work.contractors") : t("work.team")}</span>}
        </div>
        <div>
          <small>{t("common.date")}</small>
          <b>{job.scheduledDate ? displayDate(job.scheduledDate) : w("Not scheduled", "සැලසුම් කර නැත", "திட்டமிடப்படவில்லை")}</b>
          {job.scheduledTime && job.scheduledDate && <span className="hv-card-muted"> · {job.scheduledTime}</span>}
        </div>
        {job.serviceDueDate && (
          <div className={"hv-card-service " + serviceDueUrgencyClass(serviceDueUrgency(job.serviceDueDate))}>
            <b>{t("jobs.service_due_label")} · {displayDate(job.serviceDueDate)}</b>
            <span>{serviceDueLabel(job.serviceDueDate, locale)}{job.serviceDueManual && " · " + t("jobs.service_due_manual_short")}</span>
          </div>
        )}
        {(job.pipeMeters ?? 0) > 100 ? (
          <p className="hv-card-pipe-warning">{w("Check pipe length", "නල දිග පරීක්ෂා කරන්න", "குழாய் நீளத்தைச் சரிபார்")} · {job.pipeMeters?.toLocaleString("en-LK")} m</p>
        ) : job.pipeMeters != null && job.pipeMeters > 0 && <p className="hv-card-muted">{w("Pipe", "නල", "குழாய்")} · {job.pipeMeters} m</p>}
      </div>

      {canSeeFinancials && (job.status !== "cancelled" || bill) && (
        <div className="hv-card-finance">
          <div className="hv-pair">
            <b>{bill ? w("Issued invoice", "නිකුත් කළ ඉන්වොයිසිය", "வழங்கிய விலைப்பட்டியல்") : w("Job quotation", "වැඩ මිල ගණන", "பணி மதிப்பீடு")}</b>
            {bill ? <span className={"hv-pill " + (bill.due > 0 ? "amber" : "green")}>{bill.due === 0 ? t("jinv.paid_in_full") : bill.received > 0 ? w("Partially paid", "අර්ධ ගෙවීම", "பகுதி கட்டணம்") : w("Unpaid", "නොගෙවූ", "செலுத்தப்படவில்லை")}</span> : <span className="hv-card-muted">{ledgerReady ? w("Invoice not issued", "ඉන්වොයිසිය නිකුත් කර නැත", "விலைப்பட்டியல் வழங்கப்படவில்லை") : w("Verifying invoice status", "ඉන්වොයිසි තත්ත්වය පරීක්ෂා කරමින්", "விலைப்பட்டியல் நிலை சரிபார்க்கப்படுகிறது")}</span>}
          </div>
          <dl className="hv-card-amounts">
            <div><dt>{bill ? w("Invoice total", "ඉන්වොයිස් එකතුව", "விலைப்பட்டியல் மொத்தம்") : t("jobs.quote_label")}</dt><dd>{formatLkr(bill ? bill.issue.amount : job.quotedAmount)}</dd></div>
            <div><dt>{bill ? w("Total received", "ලැබුණු මුළු මුදල", "பெற்ற மொத்தம்") : w("Advance", "අත්තිකාරම්", "முன்பணம்")}</dt><dd>{formatLkr(bill ? bill.received : job.depositAmount)}</dd></div>
            {ledgerReady && <div><dt>{bill ? w("Outstanding", "හිඟ මුදල", "நிலுவை") : w("Quote balance", "මිල ගණනේ ඉතිරි", "மதிப்பீட்டு மீதி")}</dt><dd className={bill && bill.due === 0 ? "hv-ok" : (bill?.due ?? quoteBalance) > 0 ? "hv-warn" : ""}>{formatLkr(bill?.due ?? quoteBalance)}</dd></div>}
          </dl>
          {isContractor && job.subcontractCost != null && (
            <div className="hv-card-cost">
              <span>{t("jobs.subcontract_cost")} <b>{formatLkr(job.subcontractCost)}</b></span>
              <span>{t("jobs.margin")} <b>{profit.hasCostData ? formatLkr(profit.grossProfit) : "—"}</b></span>
            </div>
          )}
          {ledgerReady && invoiceAction && (
            <Link className="hv-link" href={invoiceHref + (bill && bill.due > 0 ? "#payment" : "")}>{invoiceAction} →</Link>
          )}
        </div>
      )}

      {job.serviceDueDate && <AcJobReminderTimeline job={job} logs={notificationLogs} settings={notifySettings} />}
      <div className="hv-card-actions">
        {statusAction && (
          <button type="button" className="hv-btn primary" onClick={statusAction.onClick} disabled={!canWrite} title={!canWrite ? (disabledHint ?? undefined) : undefined}>{statusAction.label}</button>
        )}
        <button type="button" className={"hv-btn" + (statusAction ? "" : " primary")} onClick={onJobSheet}>{t("jobs.open")}</button>
        {job.phone && <CallLink phone={job.phone} label={t("common.call")} variant="icon" />}
        {menuItems.length > 0 && <div className="ml-auto"><ActionMenu items={menuItems} label={t("jobs.more_actions")} /></div>}
      </div>

      {job.phone && (
        <MessageSendButton renderTrigger={false} open={messageTarget === "customer"} onOpenChange={(v) => setMessageTarget(v ? "customer" : null)} phone={job.phone} recipientName={job.customerName} context={{ type: "ac_job", job, business }} defaultTemplate={defaultTemplateForJob(job.status)} contextId={job.id} />
      )}
      {assigneePhone && job.assignedTechnician && (
        <MessageSendButton renderTrigger={false} open={messageTarget === "assignee"} onOpenChange={(v) => setMessageTarget(v ? "assignee" : null)} phone={assigneePhone} recipientName={job.assignedTechnician} context={{ type: "ac_job", job, business }} defaultTemplate="job_assignee_dispatch" contextId={job.id} label={t("jobs.notify_assignee")} />
      )}
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg bg-slate-50 p-2.5"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{value}</p></div>;
}

/** job-parts-materials phase — one of the 3 primary "+ From Stock /
 * + Manual Part / + External Purchase" actions, plus the secondary
 * "+ Service / Charge", each Part 2 of the brief asks for as its own
 * compact form rather than one dropdown-driven catch-all. One shared
 * component parameterized by `mode` (not 4 near-duplicate ones) — each
 * mode only renders the fields relevant to it, so no user ever sees
 * every field at once. Keyed by mode at the call site so switching modes
 * remounts with fresh state instead of needing manual reset wiring. */
type AddPartMode = "stock" | "manual" | "purchased" | "charge";
type ExternalPurchaseOutcome = "expense" | "inventory";

function AddJobItemDialog({
  mode,
  open,
  onClose,
  products,
  suppliers,
  technicians,
  canSeeFinancials,
  canWrite,
  saving,
  onSubmit,
}: {
  mode: AddPartMode;
  open: boolean;
  onClose: () => void;
  products: Product[];
  suppliers: Supplier[];
  technicians: Technician[];
  canSeeFinancials: boolean;
  canWrite: boolean;
  saving: boolean;
  onSubmit: (input: JobItemInput, outcome: ExternalPurchaseOutcome) => void;
}) {
  const { t,locale } = useLocale();
  const w=useWords();
  const isPart = mode !== "charge";

  const [itemType, setItemType] = useState<JobItemType>(mode === "charge" ? "service" : "part");
  const [name, setName] = useState("");
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState(mode === "manual" ? "pcs" : "");
  const [unitPrice, setUnitPrice] = useState("");
  const [customerPrice, setCustomerPrice] = useState("");
  const [discount, setDiscount] = useState("");
  const [notes, setNotes] = useState("");

  const [productQuery, setProductQuery] = useState("");
  const [productId, setProductId] = useState("");
  const activeProducts = products.filter((p) => p.active !== false);
  const activeProductsInStock = activeProducts.filter((p) => p.stockQty > 0);
  const filteredProducts = activeProducts.filter((p) => {
    if (mode === "stock" && p.stockQty <= 0) return false;
    if (!productQuery.trim()) return true;
    const q = productQuery.trim().toLowerCase();
    const brand = String(p.customFields?.brand ?? "");
    return (
      p.name.toLowerCase().includes(q) ||
      (p.sku ?? "").toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      brand.toLowerCase().includes(q)
    );
  });
  // A generic "No items yet" doesn't tell an owner WHY the From Stock
  // picker is empty — three genuinely different situations look
  // identical otherwise: no products in the catalogue at all, products
  // exist but every one is at 0 quantity on hand, or a search just has
  // no match. Distinguish them so this is diagnosable at a glance
  // instead of reading as a broken dialog.
  const stockEmptyReason: "no_products" | "out_of_stock" | "no_match" | null =
    filteredProducts.length > 0
      ? null
      : products.length === 0
        ? "no_products"
        : activeProductsInStock.length === 0
          ? "out_of_stock"
          : "no_match";
  const selectedProduct = productId ? products.find((p) => p.id === productId) : undefined;

  const [supplierId, setSupplierId] = useState("");
  const [purchaseRef, setPurchaseRef] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));

  const [technicianId, setTechnicianId] = useState("");
  const activeTechnicians = technicians.filter((tc) => tc.active);

  const [outcome, setOutcome] = useState<ExternalPurchaseOutcome>("expense");
  const [receiveQty, setReceiveQty] = useState(1);
  const [newProductName, setNewProductName] = useState("");

  const [isReplacement, setIsReplacement] = useState(false);
  const [oldComponentName, setOldComponentName] = useState("");
  const [oldComponentSerial, setOldComponentSerial] = useState("");
  const [disposition, setDisposition] = useState<JobItemDisposition>("unknown");
  const [newComponentSerial, setNewComponentSerial] = useState("");
  const [warrantyType, setWarrantyType] = useState<JobItemWarrantyType>("none");
  // 0 = "no warranty" chip active by default, kept in lockstep with
  // warrantyType by the quick-chip picker below (see the replacement
  // block) so a single tap sets both at once in the fast path.
  const [warrantyDays, setWarrantyDays] = useState(0);
  const [warrantyStartDate, setWarrantyStartDate] = useState(new Date().toISOString().slice(0, 10));

  const titleKey =
    mode === "stock" ? "jobs.dialog.from_stock_title"
    : mode === "manual" ? "jobs.dialog.manual_title"
    : mode === "purchased" ? "jobs.dialog.external_purchase_title"
    : "jobs.dialog.charge_title";

  const qtyOk=validMaterial(qty,unit) && (mode!=="stock"||!!selectedProduct && qty<=selectedProduct.stockQty && unit===String(selectedProduct.customFields.unit||"pcs")) && (mode!=="purchased"||outcome!=="inventory"||validMaterial(receiveQty,unit));
  const canSubmit=qtyOk&&(mode==="stock"?Boolean(selectedProduct):name.trim().length>0);

  const handleSubmit = () => {
    if (!canWrite || saving || !canSubmit) return;
    const finalItemType: JobItemType = mode === "charge" ? itemType : "part";
    const finalName = mode === "stock" ? selectedProduct?.name ?? "" : name.trim();
    const input: JobItemInput = {
      jobId: "", // filled in by the caller (JobSheetDrawer already knows job.id)
      itemType: finalItemType,
      name: finalName,
      qty,
      unitPrice: canSeeFinancials ? Number(unitPrice) || 0 : 0,
      source: mode === "stock" ? "stock" : mode === "manual" ? "manual" : mode === "purchased" ? "purchased" : undefined,
      productId: mode === "stock" ? productId : mode === "purchased" && outcome === "inventory" ? productId || undefined : undefined,
      supplierId: isPart && mode !== "stock" ? supplierId || undefined : undefined,
      purchaseRef: isPart && mode !== "stock" ? purchaseRef.trim() || undefined : undefined,
      purchaseDate: isPart && mode !== "stock" ? purchaseDate : undefined,
      customerPrice: canSeeFinancials && customerPrice !== "" ? Number(customerPrice) || 0 : undefined,
      discount: canSeeFinancials && discount !== "" ? Number(discount) || 0 : undefined,
      unit: unit.trim() || undefined,
      notes: notes.trim() || undefined,
      technicianId: mode === "charge" && itemType === "labour" ? technicianId || undefined : undefined,
      isReplacement: isPart ? isReplacement : undefined,
      oldComponentName: isPart && isReplacement ? oldComponentName.trim() || undefined : undefined,
      oldComponentSerial: isPart && isReplacement ? oldComponentSerial.trim() || undefined : undefined,
      oldComponentDisposition: isPart && isReplacement ? disposition : undefined,
      newComponentSerial: isPart && isReplacement ? newComponentSerial.trim() || undefined : undefined,
      warrantyType: isPart && isReplacement ? warrantyType : undefined,
      warrantyDays: isPart && isReplacement && warrantyType !== "none" ? warrantyDays : undefined,
      warrantyStartDate: isPart && isReplacement && warrantyType !== "none" ? warrantyStartDate : undefined,
      receiveQty: mode === "purchased" && outcome === "inventory" ? receiveQty : undefined,
      newProductName: mode === "purchased" && outcome === "inventory" && !productId ? newProductName.trim() || undefined : undefined,
    };
    onSubmit(input, outcome);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(titleKey)}
      size="lg"
      footer={
        <DrawerFooter
          onCancel={onClose}
          primaryLabel={saving ? t("common.saving") : t("jobs.add_item")}
          primaryDisabled={!canWrite || saving || !canSubmit}
          primaryLoading={saving}
          onPrimary={handleSubmit}
        />
      }
    >
      <div className="space-y-5">
        {!qtyOk&&(mode!=="stock"||selectedProduct)&&<p className="hv-danger" role="alert">{w("Check available quantity and unit. Pieces must be whole.","ප්‍රමාණය සහ ඒකකය බලන්න.","அளவு மற்றும் அலகைச் சரிபார்க்கவும்.")}</p>}
        {mode==="charge"&&<div className="hv-actions">
          {(["labour","labour","service","transport"] as const).map((type,i)=>{
            const title=[w("Installation labour","ස්ථාපන ශ්‍රමය","நிறுவல் கூலி"),w("Repair labour","අලුත්වැඩියා ශ්‍රමය","பழுது கூலி"),jobTypeLabel("service",locale),t("jobs.item.transport")][i];
            return <button type="button" className="hv-btn" key={i} onClick={()=>{setName(title);setItemType(type);}}>{title}</button>;
          })}
        </div>}
        {mode === "charge" && (
          <FormField label={t("jobs.charge_item_type")}>
            <SelectInput
              value={itemType}
              onChange={(v) => setItemType(v as JobItemType)}
              options={(["labour", "service", "transport", "other"] as JobItemType[]).map((ty) => ({
                value: ty,
                label: t(`jobs.item.${ty}`),
              }))}
            />
          </FormField>
        )}

        {mode === "stock" ? (
          <FormSection title={t("jobs.pick_product")}>
            <SearchInput value={productQuery} onChange={setProductQuery} placeholder={t("jobs.search_products")} />
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-1.5">
              {filteredProducts.length === 0 ? (
                <div className="p-3 text-center text-sm text-slate-400">
                  <p>
                    {stockEmptyReason === "no_products"
                      ? t("jobs.stock_empty_no_products")
                      : stockEmptyReason === "out_of_stock"
                        ? t("jobs.stock_empty_out_of_stock")
                        : t("jobs.no_items")}
                  </p>
                  {(stockEmptyReason === "no_products" || stockEmptyReason === "out_of_stock") && (
                    <Link href="/stock" className="mt-1.5 inline-block font-semibold text-teal-700 hover:underline">
                      {t("jobs.stock_empty_cta")}
                    </Link>
                  )}
                </div>
              ) : (
                filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setProductId(p.id);
                      setUnitPrice(String(p.buyPrice));
                      setUnit(String(p.customFields.unit||"pcs"));
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition ${
                      productId === p.id ? "border-teal-400 bg-teal-50" : "border-transparent hover:bg-slate-50"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-900">{p.name}</span>
                      <span className="block text-xs text-slate-500">
                        {p.sku && `${p.sku} · `}{p.category}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-xs font-semibold text-slate-700">{t("jobs.available_qty")}: {p.stockQty}</span>
                      {canSeeFinancials && <span className="block text-xs text-slate-500">{formatLkr(p.buyPrice)} → {formatLkr(p.sellPrice)}</span>}
                    </span>
                  </button>
                ))
              )}
            </div>
            {selectedProduct && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <FormField label={t("jobs.qty")}>
                  <TextInput type="number" min={0.001} step={0.001} max={selectedProduct.stockQty} value={String(qty)} onChange={(e) => setQty(Number(e.target.value))} />
                </FormField>
                {canSeeFinancials && (
                  <FormField label={t("jobs.unit_cost")} hint={t("jobs.stock_cost_hint")}>
                    <MoneyInput value={String(selectedProduct.buyPrice)} onChange={() => {}} disabled />
                  </FormField>
                )}
                {canSeeFinancials && (
                  <FormField label={t("jobs.field.customer_price")}>
                    <MoneyInput value={customerPrice} onChange={setCustomerPrice} />
                  </FormField>
                )}
              </div>
            )}
          </FormSection>
        ) : (
          <FormSection title={t("jobs.item_name")}>
            <FormField label={t("jobs.item_name")} required>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder={mode === "manual" ? t("jobs.manual_name_ph") : undefined} />
            </FormField>
            {/* Fast-entry requirement: Part → Qty → Cost → Charge customer
             * in one row, no more. Unit ("pcs"/"hrs"/"m") only matters
             * immediately for a labor/charge line (mode "charge") — for a
             * part it defaults silently and lives in "More details"
             * below, not competing for attention here. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <FormField label={t("jobs.qty")}>
                <TextInput type="number" min={0.001} step={0.001} value={String(qty)} onChange={(e) => setQty(Number(e.target.value))} />
              </FormField>
              {mode === "charge" && (
                <FormField label={t("jobs.field.unit")}>
                  <TextInput value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pcs, m, hrs…" />
                </FormField>
              )}
              {canSeeFinancials && (
                <FormField label={t("jobs.field.internal_cost")}>
                  <MoneyInput value={unitPrice} onChange={setUnitPrice} />
                </FormField>
              )}
              {canSeeFinancials && isPart && (
                <FormField label={t("jobs.field.customer_price")}>
                  <MoneyInput value={customerPrice} onChange={setCustomerPrice} />
                </FormField>
              )}
            </div>
          </FormSection>
        )}

        {mode === "charge" && itemType === "labour" && (
          <FormField label={t("jobs.assignee")}>
            <SelectInput
              value={technicianId}
              onChange={(v) => {
                setTechnicianId(v);
                const tc = activeTechnicians.find((row) => row.id === v);
                if (tc?.hourlyRate) setUnitPrice(String(tc.hourlyRate));
              }}
              options={[{ value: "", label: t("jobs.no_technician") }, ...activeTechnicians.map((tc) => ({ value: tc.id, label: tc.name }))]}
            />
          </FormField>
        )}

        {/* Part modes already got their Customer price field inline above
         * (stock/manual/purchased) — this is the "charge" (labour/
         * service/transport/other) fallback only. Discount lives in
         * "More details" below for every mode, part or charge alike. */}
        {canSeeFinancials && !isPart && (
          <FormField label={t("jobs.field.customer_price")}>
            <MoneyInput value={customerPrice} onChange={setCustomerPrice} />
          </FormField>
        )}

        {isPart && mode !== "stock" && (
          <FormSection title={t("jobs.field.supplier")} collapsible defaultOpen={mode === "purchased"}>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t("jobs.field.supplier")}>
                <SelectInput value={supplierId} onChange={setSupplierId} options={[{ value: "", label: t("jobs.no_supplier") }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />
              </FormField>
              <FormField label={t("jobs.field.purchase_date")}>
                <DateInput value={purchaseDate} onChange={setPurchaseDate} />
              </FormField>
            </div>
            <FormField label={t("jobs.field.purchase_ref")}>
              <TextInput value={purchaseRef} onChange={(e) => setPurchaseRef(e.target.value)} />
            </FormField>
          </FormSection>
        )}

        {mode === "purchased" && (
          <FormSection title={t("jobs.external_purchase_outcome")}>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setOutcome("expense")}
                className={`rounded-lg border p-3 text-left text-sm ${outcome === "expense" ? "border-teal-400 bg-teal-50" : "border-slate-200"}`}
              >
                <span className="block font-semibold text-slate-900">{t("jobs.outcome_expense")}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{t("jobs.outcome_expense_hint")}</span>
              </button>
              <button
                type="button"
                onClick={() => setOutcome("inventory")}
                className={`rounded-lg border p-3 text-left text-sm ${outcome === "inventory" ? "border-teal-400 bg-teal-50" : "border-slate-200"}`}
              >
                <span className="block font-semibold text-slate-900">{t("jobs.outcome_inventory")}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{t("jobs.outcome_inventory_hint")}</span>
              </button>
            </div>
            {outcome === "inventory" && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <FormField label={t("jobs.pick_existing_product")}>
                  <SelectInput
                    value={productId}
                    onChange={setProductId}
                    options={[{ value: "", label: t("jobs.new_product_name") }, ...activeProducts.map((p) => ({ value: p.id, label: p.name }))]}
                  />
                </FormField>
                {!productId && (
                  <FormField label={t("jobs.new_product_name")}>
                    <TextInput value={newProductName} onChange={(e) => setNewProductName(e.target.value)} />
                  </FormField>
                )}
                <FormField label={t("jobs.field.qty_purchased")} hint={t("jobs.receive_qty_hint")}>
                  <TextInput type="number" min={qty} value={String(receiveQty)} onChange={(e) => setReceiveQty(Math.max(qty, Number(e.target.value)))} />
                </FormField>
              </div>
            )}
          </FormSection>
        )}

        {/* Fast-entry requirement: "Replacing old component?" must be a
         * direct, always-visible Yes/No — not a question hidden behind a
         * collapsible section the user has to discover and open first.
         * Picking Yes reveals only the two fields a technician actually
         * needs on the spot (Disposition, Warranty) — everything else
         * about the old/new component lives in "More details" below. */}
        {isPart && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-sm font-semibold text-slate-800">{t("jobs.is_replacement")}</p>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsReplacement(false)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${!isReplacement ? "bg-slate-700 text-white" : "border border-slate-300 bg-white text-slate-600"}`}
                >
                  {t("common.no")}
                </button>
                <button
                  type="button"
                  onClick={() => setIsReplacement(true)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${isReplacement ? "bg-teal-600 text-white" : "border border-slate-300 bg-white text-slate-600"}`}
                >
                  {t("common.yes")}
                </button>
              </div>
            </div>
            {isReplacement && (
              <>
                <FormField label={t("jobs.disposition")}>
                  <SelectInput
                    value={disposition}
                    onChange={(v) => setDisposition(v as JobItemDisposition)}
                    options={(["returned_to_customer", "retained_by_company", "sent_for_warranty", "disposed", "repairable_core_return", "unknown"] as JobItemDisposition[]).map((d) => ({
                      value: d,
                      label: t(`jobs.disposition.${d}`),
                    }))}
                  />
                </FormField>
                <FormField label={t("jobs.warranty_duration")}>
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 30, 90, 180, 365, 730].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setWarrantyDays(d);
                          // A duration pick implies a warranty type in one
                          // tap — defaults to "company" (this shop's own),
                          // the common case; Advanced can override to
                          // supplier/manufacturer without losing the days.
                          setWarrantyType(d === 0 ? "none" : warrantyType === "none" ? "company" : warrantyType);
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${warrantyDays === d ? "bg-teal-600 text-white" : "border border-slate-300 bg-white text-slate-600"}`}
                      >
                        {d === 0 ? t("jobs.no_warranty") : d < 365 ? `${d} ${t("jobs.days")}` : `${Math.round(d / 365)} ${t("jobs.years")}`}
                      </button>
                    ))}
                  </div>
                </FormField>
              </>
            )}
          </div>
        )}

        {/* Everything below is secondary for a fast field-service entry —
         * collapsed by default, always reachable. */}
        <FormSection title={t("jobs.more_details")} collapsible defaultOpen={false}>
          {mode !== "charge" && (
            <FormField label={t("jobs.field.unit")}>
              <TextInput disabled={mode==="stock"} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pcs, m, hrs…" />
            </FormField>
          )}
          {canSeeFinancials && (
            <FormField label={t("jobs.field.discount")}>
              <MoneyInput value={discount} onChange={setDiscount} />
            </FormField>
          )}
          {isReplacement && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <FormField label={t("jobs.old_component")}>
                  <TextInput list="hvac-component-types" value={oldComponentName} onChange={(e) => setOldComponentName(e.target.value)} />
                </FormField>
                <FormField label={t("jobs.old_component_serial")}>
                  <TextInput value={oldComponentSerial} onChange={(e) => setOldComponentSerial(e.target.value)} />
                </FormField>
              </div>
              <FormField label={t("jobs.new_component_serial")}>
                <TextInput value={newComponentSerial} onChange={(e) => setNewComponentSerial(e.target.value)} />
              </FormField>
              <FormField label={t("jobs.warranty_type")}>
                <SelectInput
                  value={warrantyType}
                  onChange={(v) => setWarrantyType(v as JobItemWarrantyType)}
                  options={(["none", "company", "supplier", "manufacturer"] as JobItemWarrantyType[]).map((w) => ({ value: w, label: t(`jobs.warranty_type.${w}`) }))}
                />
              </FormField>
              {warrantyType !== "none" && (
                <FormField label={t("jobs.warranty_start")}>
                  <DateInput value={warrantyStartDate} onChange={setWarrantyStartDate} />
                </FormField>
              )}
            </>
          )}
          <FormField label={t("jobs.field.notes")}>
            <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </FormSection>

        <datalist id="hvac-component-types">
          {HVAC_COMPONENT_TYPES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
    </Dialog>
  );
}

/** job-parts-materials phase, Part 8 — the polished Materials/Labor
 * table: Item / Source / Type / Qty / Cost / Sell / Customer Total /
 * Warranty / Actions, with an internal-cost/customer-value/margin totals
 * row gated behind canSeeFinancials (never shown to a role that
 * shouldn't see profit). Shared by both the Parts and Labor & Other
 * Costs tabs — same column shape either way, just a different item set. */
function MaterialsTable({
  items,
  itemTypeLabels,
  sourceLabels,
  technicians,
  canSeeFinancials,
  canOperateJobs,
  deletingItemId,
  onDelete,
}: {
  items: JobItem[];
  itemTypeLabels: Record<JobItemType, string>;
  sourceLabels: Record<JobItemSource, string>;
  technicians: Technician[];
  canSeeFinancials: boolean;
  canOperateJobs: boolean;
  deletingItemId: string | null;
  onDelete: (id: string) => void;
}) {
  const { t } = useLocale();

  const lineCustomerTotal = (i: JobItem) =>
    i.customerPrice != null ? Math.max(0, i.qty * i.customerPrice - (i.discount ?? 0)) : null;

  const warrantyLabel = (i: JobItem) => {
    if (!i.isReplacement || !i.warrantyExpiryDate) return "—";
    const daysLeft = daysUntilDate(i.warrantyExpiryDate);
    if (daysLeft < 0) return <span className="text-rose-600">{t("jobs.warranty_expired")}</span>;
    return `${i.warrantyExpiryDate} (${daysLeft}${t("jobs.days_short")})`;
  };

  if (items.length === 0) {
    return (
      <EmptyState size="compact" title={t("jobs.no_items")} />
    );
  }

  const totalInternalCost = items.reduce((s, i) => s + i.lineTotal, 0);
  const totalCustomerValue = items.reduce((s, i) => s + (lineCustomerTotal(i) ?? 0), 0);

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">{t("jobs.item_name")}</th>
              <th className="px-3 py-2">{t("bank.type")}</th>
              <th className="px-3 py-2 text-right">{t("jobs.qty")}</th>
              {canSeeFinancials && <th className="px-3 py-2 text-right">{t("jobs.cost_label")}</th>}
              {canSeeFinancials && <th className="px-3 py-2 text-right">{t("jobs.field.customer_price")}</th>}
              {canSeeFinancials && <th className="px-3 py-2 text-right">{t("jobs.customer_total")}</th>}
              <th className="px-3 py-2">{t("jobs.warranty_type")}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((i) => (
              <tr key={i.id}>
                <td className="px-3 py-2 font-medium text-slate-900">
                  {i.name}
                  {i.isReplacement && (
                    <span className="ml-1.5 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                      {t("jobs.item.replacement")}
                    </span>
                  )}
                  {i.source && (
                    <p className="mt-0.5 text-xs font-normal text-slate-400">
                      {sourceLabels[i.source]}
                      {i.purchasedForJob && ` · ${t("jobs.purchased_for_job")}`}
                    </p>
                  )}
                  {i.technicianId && (
                    <p className="mt-0.5 text-xs font-normal text-slate-400">
                      {technicians.find((tc) => tc.id === i.technicianId)?.name ?? t("jobs.no_technician")}
                    </p>
                  )}
                  {i.purchaseRef && <p className="mt-0.5 text-xs font-normal text-slate-400">{i.purchaseRef}</p>}
                </td>
                <td className="px-3 py-2 text-slate-600">
                  {itemTypeLabels[i.itemType]}
                  {i.unit && <span className="text-slate-400"> · {i.unit}</span>}
                </td>
                <td className="px-3 py-2 text-right font-mono">{i.qty}</td>
                {canSeeFinancials && <td className="px-3 py-2 text-right font-mono">{formatLkr(i.unitPrice)}</td>}
                {canSeeFinancials && (
                  <td className="px-3 py-2 text-right font-mono">{i.customerPrice != null ? formatLkr(i.customerPrice) : "—"}</td>
                )}
                {canSeeFinancials && (
                  <td className="px-3 py-2 text-right font-mono font-semibold">
                    {lineCustomerTotal(i) != null ? formatLkr(lineCustomerTotal(i)!) : "—"}
                  </td>
                )}
                <td className="px-3 py-2 text-xs text-slate-600">{warrantyLabel(i)}</td>
                <td className="px-3 py-2 text-right">
                  {canOperateJobs && (
                    <button
                      disabled={deletingItemId === i.id}
                      onClick={() => onDelete(i.id)}
                      aria-label={t("common.delete")}
                      className="rounded-md bg-rose-50 px-1.5 py-0.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <CloseIcon className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {canSeeFinancials && (
            <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900">
              <tr>
                <td className="px-3 py-2" colSpan={3}>{t("jobs.materials_totals")}</td>
                <td className="px-3 py-2 text-right font-mono">{formatLkr(totalInternalCost)}</td>
                <td />
                <td className="px-3 py-2 text-right font-mono">{formatLkr(totalCustomerValue)}</td>
                <td colSpan={2} className="px-3 py-2 text-right font-mono text-emerald-700">
                  {t("jobs.parts_gross_profit")}: {formatLkr(totalCustomerValue - totalInternalCost)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** Job detail as a work order: financials, parts/labour, equipment, status history —
 * now a Drawer instead of a fixed-overlay dialog. Equipment section (Phase 5) is new:
 * a direct-cloud read/write against ac_jobs.asset_id, bypassing the local-first ACJob
 * type which doesn't carry that column yet — see ac-assets-client.ts. */
type JobDetailTab = "overview" | "parts" | "labor" | "economics" | "invoice";

/** Job Detail as progressive disclosure (HVAC platform Phase 9) — was one
 * long scroll of every section at once; now tabbed so Parts/Labor entry
 * (the frequent, quick actions) don't compete for space with Job
 * Economics or Invoice & Payment (checked rarely, in one sitting). */
function JobSheetDrawer({ issued, job, locale, business, items, history, products, suppliers, technicians, orgId, canSeeFinancials, canOperateJobs, canManageJobs, canWrite, onAddItem, onDeleteItem, onEdit, onDelete, onClose }: { issued?:ReturnType<ReturnType<typeof useLedger>["register"]["get"]>; job: ACJob; locale: Locale; business: BusinessInfo; items: JobItem[]; history: JobStatusEntry[]; products: Product[]; suppliers: Supplier[]; technicians: Technician[]; orgId: string | null; canSeeFinancials: boolean; canOperateJobs: boolean; canManageJobs: boolean; canWrite: boolean; onAddItem: (input: JobItemInput) => Promise<{ ok: boolean; error?: string }>; onDeleteItem: (id: string) => Promise<{ ok: boolean; error?: string }>; onEdit: () => void; onDelete: () => void; onClose: () => void }) {
  const { t } = useLocale();
  const { toast } = useToast();
  const [messageOpen, setMessageOpen] = useState(false);
  const [tab, setTab] = useState<JobDetailTab>("overview");
  const [savingItem, setSavingItem] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  // job-parts-materials phase: which of the 3 primary + 1 secondary "Add
  // part" dialogs is open, if any — replaces the old single dropdown-
  // driven form (see AddJobItemDialog above).
  const [addDialogMode, setAddDialogMode] = useState<AddPartMode | null>(null);
  // Part 16 — Purchased-for-Job filter on the Materials table.
  const [partsFilter, setPartsFilter] = useState<"all" | "stock" | "purchased" | "manual">("all");

  const partItems = items.filter((i) => i.itemType === "part");
  const filteredPartItems = partItems.filter((i) => {
    if (partsFilter === "all") return true;
    if (partsFilter === "purchased") return i.source === "purchased" || i.purchasedForJob;
    if (partsFilter === "stock") return i.source === "stock" && !i.purchasedForJob;
    return i.source === "manual";
  });
  const laborItems = items.filter((i) => i.itemType === "labour" || i.itemType === "service" || i.itemType === "transport" || i.itemType === "other");

  // Job-linked Expenses (Phase 7) — fetched here now so Job Economics is
  // complete in this view, closing the gap Phases 7/8 explicitly deferred
  // to "Phase 9's Job Detail redesign potentially changing that."
  const [jobExpenses, setJobExpenses] = useState<JobLinkedExpense[] | null>(null);
  useEffect(() => {
    if (!orgId || !canSeeFinancials) {
      setJobExpenses([]);
      return;
    }
    let cancelled = false;
    void fetchOrgExpenses(orgId).then((result) => {
      if (cancelled) return;
      const linked = result.data
        .filter((e) => e.jobId === job.id)
        .map((e) => ({ category: e.category, amount: e.amount }));
      setJobExpenses(linked);
    });
    return () => {
      cancelled = true;
    };
  }, [orgId, canSeeFinancials, job.id]);

  const [asset, setAsset] = useState<AcAsset | null | undefined>(undefined);
  const [customerAssets, setCustomerAssets] = useState<AcAsset[] | null>(null);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setAsset(undefined);
    void fetchJobAssetId(job.id).then(async (result) => {
      if (cancelled) return;
      if (!result.data) { setAsset(null); return; }
      const assetResult = await fetchAsset(result.data);
      if (!cancelled) setAsset(assetResult.data);
    });
    return () => {
      cancelled = true;
    };
  }, [job.id]);

  const loadCustomerAssets = () => {
    if (!job.customerId) return;
    void fetchCustomerAssets(job.customerId).then((result) => setCustomerAssets(result.data));
  };

  const handleLinkAsset = async (assetId: string | null) => {
    if (linking) return;
    setLinking(true);
    const result = await linkJobAsset(job.id, assetId);
    setLinking(false);
    if (result.error) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    if (!assetId) { setAsset(null); setCustomerAssets(null); return; }
    const assetResult = await fetchAsset(assetId);
    setAsset(assetResult.data);
    setCustomerAssets(null);
  };

  const itemTypeLabels: Record<JobItemType, string> = {
    part: t("jobs.item.part"),
    labour: t("jobs.item.labour"),
    service: t("jobs.item.service"),
    transport: t("jobs.item.transport"),
    other: t("jobs.item.other"),
  };

  const sourceLabels: Record<JobItemSource, string> = {
    stock: t("jobs.source.stock"),
    purchased: t("jobs.source.purchased"),
    manual: t("jobs.source.manual"),
    customer_supplied: t("jobs.source.customer_supplied"),
  };

  // Shared with /job-costing (HVAC platform Phase 8 — one authoritative
  // formula, not a second one duplicated here). Now fed a real
  // linkedExpenseTotal (fetched above), so this drawer's numbers match
  // /job-costing's exactly.
  const profit = computeJobProfitability(job, items, jobExpenses ?? []);
  // Raw sum for the "Linked expenses" info line below — deliberately not
  // the same figure profit.otherCost uses: this is "how much you've
  // logged against this job," profit.otherCost is "how much counts
  // toward cost without double-counting subcontractCost." Both are
  // correct; they answer different questions.
  const jobExpenseTotal = (jobExpenses ?? []).reduce((s, e) => s + e.amount, 0);
  const sortedHistory = [...history].sort((a, b) => (a.date < b.date ? 1 : -1));

  // job-parts-materials phase, docs/JOB_PARTS_ARCHITECTURE.md §2.5 — same
  // itemized-vs-flat rule as the printable invoice (job-invoice.ts),
  // reused rather than re-derived: Quote is an estimate, this is what's
  // actually billed once parts/labor are itemized on the invoice. `items`
  // (JobItem[]) structurally satisfies InvoiceLineItem[] — it carries
  // every field that projection needs and then some, so no re-mapping is
  // needed for this internal, canSeeFinancials-gated view (unlike the
  // customer-facing invoice page, which narrows on purpose).
  const invoiceableJobItems = items.filter((i) => i.invoiceable && i.customerPrice != null);
  const hasItemizedInvoice = invoiceableJobItems.length > 0;
  const invoiceActual = issued?.issue.amount??(hasItemizedInvoice ? invoiceableLinesTotal(items) : job.quotedAmount);
  // Balance is against what's actually billed, not the original quote —
  // the real, small correction the architecture doc calls out (§2.5).
  const balance = issued?.due??(invoiceActual - job.depositAmount);

  // job-parts-materials phase — Part 5's "External Purchase, Expense
  // only" bridge (docs/JOB_PARTS_ARCHITECTURE.md §2.2): after the
  // job_items line itself saves (the actual Material-cost record), also
  // create a linked Expense purely so the purchase shows up in shop-wide
  // expense totals/VAT input figures. computeJobProfitability excludes
  // this category from its own sum unconditionally (see job-
  // profitability.ts), so this can never double-count against the line
  // that was just saved. Payment method defaults to "cash" — no
  // dedicated field on this form (the spec calls it optional/"if
  // useful"); the owner can correct it on /expenses afterward if it
  // wasn't actually cash.
  const handleAddItem = async (input: JobItemInput, outcome: ExternalPurchaseOutcome) => {
    if (!canWrite || savingItem) return;
    setSavingItem(true);
    const finalInput: JobItemInput = { ...input, jobId: job.id };
    const result = await onAddItem(finalInput);
    if (!result.ok) {
      setSavingItem(false);
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    if (finalInput.source === "purchased" && outcome === "expense" && orgId && canSeeFinancials) {
      const amount = finalInput.qty * (finalInput.unitPrice || 0);
      if (amount > 0) {
        const expenseResult = await createExpense(orgId, {
          category: "parts_purchase",
          amount,
          expenseDate: finalInput.purchaseDate || new Date().toISOString().slice(0, 10),
          paymentMethod: "cash",
          vendor: finalInput.supplierId ? suppliers.find((s) => s.id === finalInput.supplierId)?.name : undefined,
          notes: finalInput.purchaseRef ? `${job.jobNo} — ${finalInput.purchaseRef}` : job.jobNo,
          jobId: job.id,
        });
        if (expenseResult.error) {
          toast({ tone: "error", title: t("jobs.expense_link_failed"), description: expenseResult.error });
        }
      }
    }
    setSavingItem(false);
    setAddDialogMode(null);
  };

  const menuItems: ActionMenuItem[] = [
    ...(job.phone ? [{ label: t("msg.send_message"), onSelect: () => setMessageOpen(true) }] : []),
    ...(canOperateJobs ? [{ label: t("common.edit"), onSelect: onEdit, disabled: !canWrite }] : []),
    ...(canManageJobs
      ? [{ label: t("common.delete"), onSelect: onDelete, tone: "danger" as const, disabled: !canWrite }]
      : []),
  ];

  return (
    <Drawer
      open
      onClose={onClose}
      title={job.customerName}
      description={`${job.jobNo} · ${jobTypeLabel(job.jobType ?? "installation", locale)} · ${job.address}`}
      size="xl"
      statusBadge={
        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${jobStatusClass(job.status)}`}>
          {jobStatusLabel(job.status, locale)}
          {job.amcContract && " · AMC"}
        </span>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {canSeeFinancials&&<Link
          href={`/jobs/${job.id}/invoice`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          {t("jinv.view_invoice")}
        </Link>}
        {job.phone && <CallLink phone={job.phone} label={t("common.call")} />}
        <NavigateLink address={job.address} label={t("common.navigate")} />
        {menuItems.length > 0 && (
          <div className="ml-auto">
            <ActionMenu items={menuItems} label={t("jobs.more_actions")} />
          </div>
        )}
      </div>

      {job.phone && (
        <MessageSendButton
          renderTrigger={false}
          open={messageOpen}
          onOpenChange={setMessageOpen}
          phone={job.phone}
          recipientName={job.customerName}
          context={{ type: "ac_job", job, business }}
          defaultTemplate={defaultTemplateForJob(job.status)}
          contextId={job.id}
        />
      )}

      {canSeeFinancials && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Metric label={t("jobs.quote_label")} value={formatLkr(job.quotedAmount)} />
          <Metric label={t("jobs.collected_label")} value={formatLkr(issued?.received??job.depositAmount)} />
          <Metric label={t("jobs.cost_label")} value={formatLkr(profit.totalCost)} />
          {/* Round 5 finding, same root cause as Job Costing's misleading
              100%: a job with no costs recorded yet has grossProfit equal
              to its full quoted amount by construction, not because it
              genuinely cost nothing -- show "—" here too until
              hasCostData is true (see job-profitability.ts). */}
          <Metric label={t("jobs.net_profit")} value={profit.hasCostData ? formatLkr(profit.grossProfit) : "—"} />
          <Metric label={t("jobs.balance_label")} value={formatLkr(balance)} />
        </div>
      )}

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as JobDetailTab)}
        tabs={[
          { value: "overview", label: t("jobs.tab_overview") },
          { value: "parts", label: t("jobs.tab_parts") },
          { value: "labor", label: t("jobs.tab_labor") },
          ...(canSeeFinancials ? [{ value: "economics", label: t("jobs.tab_economics") }] : []),
          ...(canSeeFinancials?[{value:"invoice",label:t("jobs.tab_invoice")}]:[]),
        ]}
      />

      {tab === "overview" && (
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
      {/* Left column: who/where/when + the complaint/diagnosis narrative. */}
      <div className="space-y-5">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.section_customer_site")}</p>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("jobs.customer_name")}</dt><dd className="text-right font-medium text-slate-900">{job.customerName}</dd></div>
            {job.phone && <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("common.phone")}</dt><dd className="text-right font-medium text-slate-900">{job.phone}</dd></div>}
            <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-500">{t("jobs.site_address")}</dt><dd className="text-right font-medium text-slate-900">{job.address}</dd></div>
            {job.assignedTechnician && <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("jobs.assignee")}</dt><dd className="text-right font-medium text-slate-900">{job.assignedTechnician}</dd></div>}
            {job.scheduledDate && <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("common.date")}</dt><dd className="text-right font-medium text-slate-900">{job.scheduledDate} {job.scheduledTime}</dd></div>}
            {job.serviceDueDate && <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("jobs.service_due_label")}</dt><dd className="text-right font-medium text-slate-900">{job.serviceDueDate}</dd></div>}
          </dl>
        </div>

        {(job.complaint || job.diagnosis) && (
          <div className="space-y-3">
            {job.complaint && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.complaint")}</p>
                <p className="mt-1 text-sm text-slate-800">{job.complaint}</p>
              </div>
            )}
            {job.diagnosis && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.diagnosis")}</p>
                <p className="mt-1 text-sm text-slate-800">{job.diagnosis}</p>
              </div>
            )}
          </div>
        )}
        {job.notes && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.job_notes")}</p>
            <p className="mt-1 text-sm text-slate-800">{job.notes}</p>
          </div>
        )}
      </div>

      {/* Right column: equipment, attachments (disclosed as unavailable —
          no photo/document architecture exists anywhere in this codebase
          yet, confirmed in the Phase 1 audit), status history. */}
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("assets.title")}</p>
          {asset === undefined ? (
            <ProLoadingState label={t("common.loading")} />
          ) : asset ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-2">
                <AssetIcon className="h-4 w-4 text-slate-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">{[asset.brand, asset.model].filter(Boolean).join(" ") || t("assets.untitled")}</p>
                  <p className="text-xs text-slate-500">{asset.serialNo ?? "—"}</p>
                </div>
              </div>
              {canOperateJobs && (
                <button type="button" onClick={() => void handleLinkAsset(null)} disabled={linking} className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50">
                  {t("common.cancel")}
                </button>
              )}
            </div>
          ) : (
            <div>
              {customerAssets === null ? (
                canOperateJobs && job.customerId ? (
                  <button type="button" onClick={loadCustomerAssets} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    {t("assets.add")}
                  </button>
                ) : (
                  <p className="text-sm text-slate-400">{t("assets.no_assets")}</p>
                )
              ) : customerAssets.length === 0 ? (
                <p className="text-sm text-slate-400">{t("assets.no_assets")}</p>
              ) : (
                <div className="space-y-1.5">
                  {customerAssets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      disabled={linking}
                      onClick={() => void handleLinkAsset(a.id)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-teal-300 hover:bg-teal-50 disabled:opacity-50"
                    >
                      <span className="font-medium text-slate-900">{[a.brand, a.model].filter(Boolean).join(" ") || t("assets.untitled")}</span>
                      <span className="text-xs text-slate-500">{a.serialNo ?? "—"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.attachments")}</p>
          <p className="text-sm text-slate-400">{t("jobs.attachments_unavailable")}</p>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.status_history")}</p>
          {sortedHistory.length === 0 ? (
            <p className="text-sm text-slate-400">—</p>
          ) : (
            <ol className="space-y-1.5">
              {sortedHistory.map((h) => (
                <li key={h.id} className="flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-mono text-xs text-slate-500">{h.date.slice(0, 10)}</span>
                  <span className="font-medium text-slate-900">{h.oldStatus ? `${jobStatusLabel(h.oldStatus as ACJobStatus, locale)} → ` : ""}{jobStatusLabel(h.newStatus as ACJobStatus, locale)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      </div>
      )}

      {(tab === "parts" || tab === "labor") && (
      <div className="mt-4 space-y-3">
        {canOperateJobs && (
          <div className="flex flex-wrap gap-2">
            {tab === "parts" ? (
              <>
                <Button variant="primary" size="sm" onClick={() => setAddDialogMode("stock")} disabled={!canWrite}>
                  {t("jobs.add_part_menu.from_stock")}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setAddDialogMode("manual")} disabled={!canWrite}>
                  {t("jobs.add_part_menu.manual")}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setAddDialogMode("purchased")} disabled={!canWrite}>
                  {t("jobs.add_part_menu.external_purchase")}
                </Button>
              </>
            ) : (
              <Button variant="primary" size="sm" onClick={() => setAddDialogMode("charge")} disabled={!canWrite}>
                {t("jobs.add_part_menu.charge")}
              </Button>
            )}
          </div>
        )}

        {tab === "parts" && partItems.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(["all", "stock", "purchased", "manual"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setPartsFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  partsFilter === f ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"
                }`}
              >
                {t(`jobs.parts_filter.${f}`)}
              </button>
            ))}
          </div>
        )}

        <MaterialsTable
          items={tab === "parts" ? filteredPartItems : laborItems}
          itemTypeLabels={itemTypeLabels}
          sourceLabels={sourceLabels}
          technicians={technicians}
          canSeeFinancials={canSeeFinancials}
          canOperateJobs={canOperateJobs}
          deletingItemId={deletingItemId}
          onDelete={async (id) => {
            if (deletingItemId) return;
            setDeletingItemId(id);
            const result = await onDeleteItem(id);
            setDeletingItemId(null);
            if (!result.ok) toast({ tone: "error", title: t("common.save_failed"), description: result.error });
          }}
        />
      </div>
      )}

      {addDialogMode && (
        <AddJobItemDialog
          key={addDialogMode}
          mode={addDialogMode}
          open
          onClose={() => setAddDialogMode(null)}
          products={products}
          suppliers={suppliers}
          technicians={technicians}
          canSeeFinancials={canSeeFinancials}
          canWrite={canWrite}
          saving={savingItem}
          onSubmit={handleAddItem}
        />
      )}

      {tab === "economics" && canSeeFinancials && (
      <div className="mt-4 space-y-4">
        <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label={t("jobs.quote_label")} value={formatLkr(job.quotedAmount)} />
            <Metric label={t("jobs.economics_invoice_actual")} value={formatLkr(invoiceActual)} />
            <Metric label={t("jobs.collected_label")} value={formatLkr(issued?.received??job.depositAmount)} />
            <Metric label={t("jobs.balance_label")} value={formatLkr(balance)} />
          </div>
          {!hasItemizedInvoice && (
            <p className="mt-1.5 text-xs text-slate-400">{t("jobs.economics_projected_badge")}</p>
          )}
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-3 py-2 text-slate-600">{t("jobs.economics_material")}</td>
                <td className="px-3 py-2 text-right font-mono">{formatLkr(profit.materialCost)}</td>
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-600">{t("jobs.economics_labor")}</td>
                <td className="px-3 py-2 text-right font-mono">{formatLkr(profit.laborCost)}</td>
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-600">{t("jobs.economics_other")}</td>
                <td className="px-3 py-2 text-right font-mono">{formatLkr(profit.otherCost)}</td>
              </tr>
              <tr className="bg-slate-50">
                <td className="px-3 py-2 font-semibold text-slate-900">{t("jobs.economics_total_cost")}</td>
                <td className="px-3 py-2 text-right font-mono font-semibold">{formatLkr(profit.totalCost)}</td>
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-600">{t("jobs.economics_revenue")}</td>
                <td className="px-3 py-2 text-right font-mono">{formatLkr(profit.revenue)}</td>
              </tr>
              <tr className="bg-slate-50">
                <td className="px-3 py-2 font-semibold text-slate-900">{t("jobs.economics_gross_profit")}</td>
                {/* Same fix as the Margin row below (and the Net Profit
                    quick-metric above): a job with no cost data has
                    grossProfit === its full quoted amount by construction,
                    not a real profit -- match Margin's existing "—" until
                    hasCostData is true instead of showing that number
                    bolded in profit-green. */}
                <td className={`px-3 py-2 text-right font-mono font-semibold ${!profit.hasCostData ? "text-slate-400" : profit.grossProfit < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                  {profit.hasCostData ? formatLkr(profit.grossProfit) : "—"}
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-600">{t("jobs.economics_margin")}</td>
                <td className="px-3 py-2 text-right font-mono">{profit.grossMarginPct !== null ? `${profit.grossMarginPct.toFixed(1)}%` : "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {jobExpenseTotal > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("jobs.linked_expenses")}</p>
            <p className="text-sm text-slate-600">{formatLkr(jobExpenseTotal)}</p>
          </div>
        )}
      </div>
      )}

      {canSeeFinancials && tab === "invoice" && (
      <div className="mt-4 space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label={t("jobs.quote_label")} value={formatLkr(job.quotedAmount)} />
          <Metric label={t("jobs.deposit_label")} value={formatLkr(job.depositAmount)} />
          <Metric label={t("common.balance")} value={formatLkr(balance)} />
        </div>
        {canSeeFinancials&&<Link
          href={`/jobs/${job.id}/invoice`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          {t("jinv.view_invoice")}
        </Link>}
      </div>
      )}
    </Drawer>
  );
}
