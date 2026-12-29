/**
 * Shared navigation model for the authenticated shop shell.
 * Desktop and mobile consume the same structure so routes, role gates and
 * sector-specific workspaces cannot drift apart.
 */
import type { OrgRole, FeatureKey } from "@/lib/subscription/types";
import type { SectorId } from "@/lib/types";

export type NavItem = {
  href: string;
  /** Normal translated label. Optional when a sector-specific direct label is supplied. */
  labelKey?: string;
  /** Direct labels are useful for new vertical workspaces without forcing a giant translation-file edit. */
  labelEn?: string;
  labelSi?: string;
  labelTa?: string;
  /** Feature gate key, if this route is plan/addon-gated (see ROUTE_FEATURES). */
  feature?: FeatureKey;
  /** Show this navigation item only for these provisioned business sectors. */
  sectorOnly?: SectorId[];
  /** Additional presentation gate for operational workspaces with stricter roles than their parent route. */
  roleOnly?: OrgRole[];
};

export type NavSection = {
  /** Null for the standalone Dashboard entry, which renders without a group heading. */
  labelKey: string | null;
  items: NavItem[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    labelKey: null,
    items: [
      { href: "/dashboard", labelKey: "nav.dashboard" },
      {
        href: "/assistant",
        labelEn: "Business Assistant",
        labelSi: "ව්‍යාපාරික සහායක",
        labelTa: "வணிக உதவியாளர்",
      },
      {
        href: "/pulse",
        labelEn: "Business Pulse",
        labelSi: "ව්‍යාපාර ස්පන්දනය",
        labelTa: "வணிக துடிப்பு",
        sectorOnly: ["textile", "pharmacy"],
        roleOnly: ["owner"],
      },
    ],
  },
  {
    labelKey: "nav.section.sales",
    items: [
      { href: "/sales", labelKey: "nav.sales" },
      {
        href: "/restaurant",
        labelEn: "Restaurant & KDS",
        labelSi: "අවන්හල් සහ KDS",
        labelTa: "உணவகம் & KDS",
        sectorOnly: ["restaurant"],
      },
      {
        href: "/quotations",
        labelEn: "Quotations & orders",
        labelSi: "මිල ගණන් සහ ඇණවුම්",
        labelTa: "விலைப்புள்ளிகள் & ஆர்டர்கள்",
      },
      {
        href: "/instalments",
        labelEn: "Instalments & COD",
        labelSi: "වාරික සහ COD",
        labelTa: "தவணைகள் & COD",
      },
      { href: "/bills", labelKey: "nav.bills" },
      { href: "/customers", labelKey: "nav.customers", feature: "customers" },
      {
        href: "/people",
        labelEn: "Loyalty, HR & Commissions",
        labelSi: "පක්ෂපාතිත්වය, HR සහ කොමිස්",
        labelTa: "விசுவாசம், HR & கமிஷன்",
        roleOnly: ["owner", "manager"],
      },
    ],
  },
  {
    labelKey: "nav.section.inventory",
    items: [
      { href: "/stock", labelKey: "nav.stock" },
      {
        href: "/stock/barcodes",
        labelEn: "Barcodes & labels",
        labelSi: "බාර්කෝඩ් සහ ලේබල්",
        labelTa: "பார்கோடுகள் & லேபிள்கள்",
      },
      {
        href: "/stock/stocktake",
        labelEn: "Stocktake",
        labelSi: "තොග ගණනය",
        labelTa: "சரக்கு கணக்கெடுப்பு",
      },
      {
        href: "/stock/transfers",
        labelEn: "Warehouses & transfers",
        labelSi: "ගබඩා සහ මාරු කිරීම්",
        labelTa: "கிடங்குகள் & மாற்றங்கள்",
        roleOnly: ["owner", "manager", "data_entry"],
      },
      {
        href: "/manufacturing",
        labelEn: "Manufacturing & BOM",
        labelSi: "නිෂ්පාදන සහ BOM",
        labelTa: "உற்பத்தி & BOM",
        roleOnly: ["owner", "manager"],
      },
      {
        href: "/stock/rolls",
        labelEn: "Fabric rolls",
        labelSi: "රෙදි roll තොගය",
        sectorOnly: ["textile"],
      },
      {
        href: "/stock/cutting",
        labelEn: "Cutting & reservations",
        labelSi: "කැපීම් සහ වෙන්කිරීම්",
        sectorOnly: ["textile"],
      },
      {
        href: "/stock/dispatch",
        labelEn: "Warehouse & dispatch",
        labelSi: "ගබඩා සහ බෙදාහැරීම්",
        sectorOnly: ["textile"],
      },
      {
        href: "/stock/advanced",
        labelEn: "Inventory control",
        labelSi: "උසස් තොග පාලනය",
        sectorOnly: ["pharmacy", "electronics", "mobile_shop", "footwear"],
      },
      {
        href: "/stock/advanced/queue",
        labelEn: "Receiving queue",
        labelSi: "ලැබුණු තොග පෝලිම",
        sectorOnly: ["pharmacy", "electronics", "mobile_shop", "footwear"],
      },
      {
        href: "/stock/advanced/returns",
        labelEn: "Return inspection",
        labelSi: "ආපසු භාණ්ඩ පරීක්ෂාව",
        sectorOnly: ["pharmacy", "electronics", "mobile_shop", "footwear"],
        roleOnly: ["owner", "manager"],
      },
      { href: "/suppliers", labelKey: "nav.suppliers", feature: "suppliers" },
      {
        href: "/suppliers/procurement",
        labelEn: "Procurement & wholesale",
        labelSi: "මිලදී ගැනීම් සහ තොග",
        labelTa: "கொள்முதல் & மொத்த விற்பனை",
        feature: "suppliers",
        roleOnly: ["owner", "manager"],
      },
      {
        href: "/suppliers/shipments",
        labelEn: "Import shipments",
        labelSi: "ආනයන නැව්ගත කිරීම්",
        labelTa: "இறக்குமதி சரக்குகள்",
        feature: "suppliers",
        roleOnly: ["owner", "manager"],
      },
      { href: "/vehicles", labelKey: "nav.vehicles", feature: "vehicles" },
    ],
  },
  {
    labelKey: "nav.section.service",
    items: [
      { href: "/jobs", labelKey: "nav.jobs", feature: "ac_jobs" },
      { href: "/schedule", labelKey: "schedule.title", feature: "ac_jobs" },
      { href: "/assets", labelKey: "assets.title", feature: "ac_jobs" },
      { href: "/workforce", labelKey: "nav.workforce", feature: "ac_jobs" },
      { href: "/teams", labelKey: "nav.field_teams", feature: "ac_jobs" },
    ],
  },
  {
    labelKey: "nav.section.finance",
    items: [
      { href: "/banking", labelKey: "nav.banking", feature: "banking" },
      {
        href: "/banking/reconciliation",
        labelEn: "Bank reconciliation",
        labelSi: "බැංකු සැසඳුම",
        labelTa: "வங்கி சரிசெய்தல்",
        feature: "banking",
        roleOnly: ["owner", "manager"],
      },
      {
        href: "/accounting",
        labelEn: "General ledger",
        labelSi: "සාමාන්‍ය ලෙජරය",
        labelTa: "பொதுப் பேரேடு",
        feature: "banking",
        roleOnly: ["owner"],
      },
      {
        href: "/banking/pos-routing",
        labelEn: "POS payment routing",
        labelSi: "POS ගෙවීම් මාර්ගය",
        feature: "banking",
        roleOnly: ["owner"],
      },
      { href: "/vat", labelKey: "nav.vat" },
      { href: "/expenses", labelKey: "expenses.title" },
      {
        href: "/returns",
        labelEn: "Returns control",
        labelSi: "ආපසු භාණ්ඩ පාලනය",
        roleOnly: ["owner"],
      },
      { href: "/job-costing", labelKey: "costing.title", feature: "ac_jobs" },
      { href: "/reports", labelKey: "reports.title" },
      {
        href: "/textile/trade-control",
        labelEn: "Textile trade control",
        labelSi: "රෙදි වෙළඳ පාලනය",
        sectorOnly: ["textile"],
        roleOnly: ["owner", "manager"],
      },
      {
        href: "/textile/owner-intelligence",
        labelEn: "Textile owner intelligence",
        labelSi: "රෙදි හිමිකරු විශ්ලේෂණ",
        sectorOnly: ["textile"],
        roleOnly: ["owner"],
      },
    ],
  },
];

/** Management group items live under /settings/*, each individually permission-checked. */
export const MANAGEMENT_ITEMS: NavItem[] = [
  { href: "/settings/team", labelKey: "nav.team" },
  { href: "/settings/plans", labelKey: "nav.plans" },
  { href: "/settings/notifications", labelKey: "nav.notifications" },
  { href: "/settings/shop", labelKey: "nav.settings_shop" },
  {
    href: "/settings/branches",
    labelEn: "Branches & outlets",
    labelSi: "ශාඛා කළමනාකරණය",
    labelTa: "கிளைகள் மேலாண்மை",
    roleOnly: ["owner", "manager"],
  },
];
