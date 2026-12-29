"use client";

import { InstalmentsCodWorkspace } from "@/components/sales/instalments-cod-workspace";
import { AppShell } from "@/components/shell/app-shell";
import { ProLoadingState, ProMain } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useAppStore } from "@/lib/store/use-app-store";

export default function InstalmentsPage() {
  const { ready } = useAppStore();
  const { t } = useLocale();

  return (
    <AppShell>
      <ProMain>
        {!ready ? <ProLoadingState label={t("common.loading")} /> : <InstalmentsCodWorkspace />}
      </ProMain>
    </AppShell>
  );
}
