"use client";

import { AppShell } from "@/components/shell/app-shell";
import { BarcodeLabelStudio } from "@/components/stock/barcode-label-studio";
import { ProLoadingState, ProMain } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useAppStore } from "@/lib/store/use-app-store";

export default function BarcodesPage() {
  const { ready } = useAppStore();
  const { t } = useLocale();

  return (
    <AppShell>
      <ProMain>
        {!ready ? <ProLoadingState label={t("common.loading")} /> : <BarcodeLabelStudio />}
      </ProMain>
    </AppShell>
  );
}
