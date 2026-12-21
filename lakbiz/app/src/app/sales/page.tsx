"use client";

import { AtomicRetailSalesPageV2 } from "@/components/sales/atomic-retail-sales-page-v2";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { isAtomicRetailSector } from "@/lib/atomic-retail-pos";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAppStore } from "@/lib/store/use-app-store";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain } from "@/components/ui/pro-shell";
import { HvacBilling } from "@/components/hvac/billing";
import LegacySalesPage from "./legacy-sales-page";
import { TextileSalesPage } from "@/components/sales/textile-sales-page";

/**
 * Controlled POS cutover boundary.
 *
 * Pharmacy/Grocery and the advanced retail sectors use the database v3
 * finalizer so sale header, mixed tenders, aggregate stock and exact batch/
 * IMEI/variant allocation commit atomically. HVAC remains on the mature
 * legacy route because that application workflow can create an installation
 * job after an AC-unit sale.
 */
export default function SalesPage() {
  const { org, can, orgRole } = useSubscription();
  if (org.sector === "ac_hvac" && orgRole === "owner" && can("ac_jobs"))
    return (
      <Suspense>
        <HvacSales />
      </Suspense>
    );
  if (org.sector === "textile") return <TextileSalesPage />;
  return isAtomicRetailSector(org.sector) ? <AtomicRetailSalesPageV2 /> : <LegacySalesPage />;
}
function HvacSales() {
  const query = useSearchParams();
  const { data, ready } = useAppStore();
  if (query.get("parts") === "1") return <LegacySalesPage />;
  return (
    <AppShell>
      <ProMain>{ready && data && <HvacBilling data={data} />}</ProMain>
    </AppShell>
  );
}
