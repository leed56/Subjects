"use client";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { ProButton,ProEmptyState,ProLoadingState,ProMain } from "@/components/ui/pro-shell";
import { JobBilling } from "@/components/hvac/billing";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useAppStore } from "@/lib/store/use-app-store";

export default function JobInvoicePage(){
  const {id}=useParams();
  const {data,ready}=useAppStore();
  const {t}=useLocale();
  const job=data?.acJobs.find(j=>j.id===id);
  return <AppShell><ProMain>
    {!ready||!data?<ProLoadingState label={t("common.loading")}/>:job?<JobBilling data={data} job={job}/>:<ProEmptyState title={t("jinv.not_found")} description={t("jobs.all")} action={<ProButton href="/jobs">{t("jobs.all")}</ProButton>}/>}
  </ProMain></AppShell>;
}
