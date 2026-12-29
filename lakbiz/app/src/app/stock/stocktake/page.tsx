"use client";

import { AppShell } from "@/components/shell/app-shell";
import { StocktakeWorkspace } from "@/components/stock/stocktake-workspace";
import { ProLoadingState, ProMain } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useAppStore } from "@/lib/store/use-app-store";

export default function StocktakePage() {
  const { ready } = useAppStore();
  const { t } = useLocale();

  return (
    <AppShell>
      <ProMain>
        {!ready ? <ProLoadingState label={t("common.loading")} /> : <StocktakeWorkspace />}
      </ProMain>
    </AppShell>
  );
}
