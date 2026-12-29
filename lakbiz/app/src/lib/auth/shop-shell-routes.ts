/** Only tenant-free, statically generated client shop shells. Never include API
 * routes, admin pages, invoice details or server-rendered private documents. */
const routes = new Set([
  "/dashboard", "/assistant", "/sales", "/restaurant", "/quotations", "/instalments", "/people", "/stock", "/bills", "/customers", "/suppliers", "/reports",
  "/jobs", "/schedule", "/workforce", "/assets", "/teams", "/job-costing", "/vehicles",
  "/expenses", "/vat", "/returns", "/banking", "/banking/reconciliation", "/accounting", "/suppliers/procurement", "/suppliers/shipments", "/pulse", "/textile/trade-control",
  "/textile/owner-intelligence", "/stock/barcodes", "/stock/stocktake", "/stock/transfers", "/stock/rolls", "/stock/cutting", "/stock/dispatch",
  "/stock/advanced", "/manufacturing", "/settings/shop", "/settings/branches", "/settings/sync", "/settings/plans",
  "/settings/notifications", "/settings/team",
]);
export function isStaticShopShell(path: string): boolean {
  const normalized = path.replace(/^\/lakbiz(?=\/|$)/, "").replace(/\/$/, "");
  return routes.has(normalized);
}
