"use client";

import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDownIcon, MoreIcon, SearchIcon, FilterIcon } from "@/components/ui/icons";

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
  metrics?: ReactNode;
};

export function PageHeader({ title, description, actions, metrics }: PageHeaderProps) {
  return (
    <div className="mb-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-950 sm:text-3xl">{title}</h1>
          {description && <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2.5">{actions}</div>}
      </div>
      {metrics && <div className="mt-5">{metrics}</div>}
    </div>
  );
}

export function SectionHeader({
  title,
  action,
  uppercase = true,
}: {
  title: string;
  action?: ReactNode;
  uppercase?: boolean;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2
        className={
          uppercase
            ? "text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400"
            : "text-base font-semibold tracking-tight text-slate-800"
        }
      >
        {title}
      </h2>
      {action}
    </div>
  );
}

export function FormSection({
  id,
  title,
  hint,
  collapsible = false,
  defaultOpen = true,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const showBody = !collapsible || open;

  return (
    <section id={id} className="border-t border-slate-100 pt-5 first:border-t-0 first:pt-0">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-200"
        >
          <span>
            <span className="block text-sm font-semibold text-slate-900">{title}</span>
            {hint && <span className="mt-1 block text-xs leading-5 text-slate-500">{hint}</span>}
          </span>
          <ChevronDownIcon
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      ) : (
        <div className="mb-1">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {hint && <p className="mt-1 text-xs leading-5 text-slate-500">{hint}</p>}
        </div>
      )}
      {showBody && <div className="mt-4 space-y-4">{children}</div>}
    </section>
  );
}

type MetricCardProps = {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  tone?: "default" | "positive" | "warning" | "danger";
  className?: string;
};

const METRIC_TONE: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  default: "text-slate-950",
  positive: "text-emerald-700",
  warning: "text-amber-700",
  danger: "text-rose-700",
};

export function MetricCard({ label, value, hint, icon, tone = "default", className = "" }: MetricCardProps) {
  return (
    <div className={`min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.04)] sm:p-5 sm:shadow-[0_8px_30px_rgba(15,23,42,0.045)] ${className}`}>
      <div className="flex items-start justify-between gap-2 sm:items-center sm:gap-3">
        <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-400 sm:text-[11px]">{label}</p>
        {icon && (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-400 ring-1 ring-inset ring-slate-100 sm:h-9 sm:w-9 sm:rounded-xl">
            {icon}
          </span>
        )}
      </div>
      <p className={`mt-2 break-words text-xl font-bold leading-tight tracking-[-0.025em] sm:mt-2.5 sm:text-2xl ${METRIC_TONE[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] leading-4 text-slate-500 sm:mt-1.5 sm:text-xs sm:leading-5">{hint}</p>}
    </div>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className = "",
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-6 ${className}`}>
      {(title || eyebrow || action) && (
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-700">{eyebrow}</p>}
            {title && <h2 className="mt-0.5 text-base font-semibold tracking-tight text-slate-950">{title}</h2>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type AlertRowTone = "warning" | "danger" | "info" | "positive";

const ALERT_ROW_TONE: Record<AlertRowTone, string> = {
  warning: "border-amber-200/80 bg-amber-50/80 text-amber-900",
  danger: "border-rose-200/80 bg-rose-50/80 text-rose-900",
  info: "border-sky-200/80 bg-sky-50/80 text-sky-900",
  positive: "border-emerald-200/80 bg-emerald-50/80 text-emerald-900",
};

export function AlertRow({
  tone = "warning",
  icon,
  children,
  action,
}: {
  tone?: AlertRowTone;
  icon?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`flex min-h-11 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${ALERT_ROW_TONE[tone]}`}>
      <span className="flex min-w-0 items-center gap-2.5">
        {icon && <span className="shrink-0">{icon}</span>}
        <span className="min-w-0 truncate font-medium">{children}</span>
      </span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  size = "standard",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  size?: "compact" | "standard";
}) {
  const padding = size === "compact" ? "px-5 py-7" : "px-6 py-11";
  const iconBox = size === "compact" ? "h-10 w-10" : "h-12 w-12";
  return (
    <div className={`rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 text-center ${padding}`}>
      {icon && (
        <div className={`mx-auto mb-3 flex items-center justify-center rounded-xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200/70 ${iconBox}`}>
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-slate-950">{title}</p>
      {description && <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

type StatusTone = "neutral" | "positive" | "warning" | "danger" | "info";

const STATUS_TONE: Record<StatusTone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  positive: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  warning: "bg-amber-50 text-amber-700 ring-amber-100",
  danger: "bg-rose-50 text-rose-700 ring-rose-100",
  info: "bg-sky-50 text-sky-700 ring-sky-100",
};

export function StatusBadge({ tone = "neutral", children }: { tone?: StatusTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${STATUS_TONE[tone]}`}>
      {children}
    </span>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-11 w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.03)] placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-4 focus:ring-teal-100/70"
      />
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_6px_24px_rgba(15,23,42,0.035)]">
      <FilterIcon className="ml-1 h-4 w-4 shrink-0 text-slate-400" />
      <div className="flex flex-1 flex-wrap items-center gap-2.5">{children}</div>
    </div>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={`min-h-11 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              active
                ? "bg-white text-slate-950 shadow-sm ring-1 ring-slate-200/70"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "text";
type ButtonSize = "sm" | "md";

const BUTTON_VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "bg-teal-600 text-white shadow-sm shadow-teal-950/15 hover:bg-teal-700 hover:shadow-md hover:shadow-teal-950/15",
  secondary: "border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-950",
  destructive: "border border-rose-100 bg-rose-50 text-rose-700 hover:bg-rose-100",
  text: "text-teal-700 hover:text-teal-800 hover:underline underline-offset-4",
};

const BUTTON_SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 py-1.5 text-xs",
  md: "min-h-11 px-4.5 py-2.5 text-sm",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  loading = false,
  disabled = false,
  className = "",
  children,
  type = "button",
  ...rest
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
  children?: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  const shape = variant === "text" ? "" : "rounded-xl font-semibold";
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${shape} ${
        variant === "text" ? "text-sm font-medium" : BUTTON_SIZE_CLASS[size]
      } ${BUTTON_VARIANT_CLASS[variant]} ${className}`}
      {...rest}
    >
      {icon}
      {loading ? "…" : children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  className = "",
  disabled,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {icon}
    </button>
  );
}

export type ActionMenuItem = {
  label: string;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
};

const ACTION_MENU_WIDTH = 192;
const ACTION_MENU_GAP = 8;
const ACTION_MENU_MARGIN = 8;

/** Portals keep row menus above scrollable tables and drawers.
 * Position against the visible viewport, opening upward when space below
 * the trigger is insufficient. Long menus scroll within the available space.
 */
export function ActionMenu({ items, label = "Actions" }: { items: ActionMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!button || !menu) return;

    const viewport = window.visualViewport;
    const updatePosition = () => {
      const rect = button.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportBottom = viewportTop + viewportHeight;
      const viewportRight = viewportLeft + viewportWidth;

      if (rect.bottom <= viewportTop || rect.top >= viewportBottom ||
          rect.right <= viewportLeft || rect.left >= viewportRight) {
        setOpen(false);
        return;
      }

      const topLimit = viewportTop + ACTION_MENU_MARGIN;
      const bottomLimit = viewportBottom - ACTION_MENU_MARGIN;
      const leftLimit = viewportLeft + ACTION_MENU_MARGIN;
      const rightLimit = viewportRight - ACTION_MENU_MARGIN;
      const width = Math.min(ACTION_MENU_WIDTH, Math.max(0, rightLimit - leftLimit));

      // Measure at the actual width, including wrapped labels and the
      // full scrollable content if a previous placement was height-limited.
      menu.style.width = width + "px";
      const naturalHeight = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
      const below = Math.max(0, bottomLimit - rect.bottom - ACTION_MENU_GAP);
      const above = Math.max(0, rect.top - ACTION_MENU_GAP - topLimit);
      const opensAbove = naturalHeight > below && above > below;
      const space = opensAbove ? above : below;
      const availableHeight = space >= 44 ? space : Math.max(0, bottomLimit - topLimit);
      const height = Math.min(naturalHeight, availableHeight);
      const preferredTop = opensAbove ? rect.top - ACTION_MENU_GAP - height : rect.bottom + ACTION_MENU_GAP;

      menu.style.maxHeight = height + "px";
      menu.style.top = Math.max(topLimit, Math.min(preferredTop, bottomLimit - height)) + "px";
      menu.style.left = Math.max(leftLimit, Math.min(rect.right - width, rightLimit - width)) + "px";
      menu.style.visibility = "visible";
    };
    updatePosition();

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (button.contains(target) || menu.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        button.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    // Capture scroll events from table and drawer scroll containers as well.
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    viewport?.addEventListener("resize", updatePosition);
    viewport?.addEventListener("scroll", updatePosition);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
      viewport?.removeEventListener("resize", updatePosition);
      viewport?.removeEventListener("scroll", updatePosition);
    };
  }, [open, items]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-950"
      >
        <MoreIcon className="h-4.5 w-4.5" />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ top: 0, left: 0, width: ACTION_MENU_WIDTH, visibility: "hidden" }}
              className="fixed z-[110] overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1.5 shadow-[0_18px_50px_rgba(15,23,42,0.14)]"
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={`block min-h-11 w-full break-words px-3.5 py-2.5 text-left text-sm transition disabled:opacity-40 ${
                    item.tone === "danger"
                      ? "text-rose-600 hover:bg-rose-50"
                      : "text-slate-700 hover:bg-slate-50 hover:text-slate-950"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/** Shared page-count control — "1-50 of 1,230 · 50 per page" with
 * First/Prev/Page N of M/Next/Last. Originally built once for Stock
 * Control (as a page-local component); Bills reuses it verbatim rather
 * than growing its own copy, so any future page that also needs
 * pagination has one implementation to reach for instead of a third
 * hand-rolled version. */
export function Pagination({
  page,
  totalPages,
  start,
  end,
  total,
  pageSize,
  itemLabel = "items",
  onPageChange,
}: {
  page: number;
  totalPages: number;
  start: number;
  end: number;
  total: number;
  pageSize: number;
  itemLabel?: string;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm text-slate-600 shadow-[0_6px_20px_rgba(15,23,42,0.035)]">
      <p>
        <span className="font-semibold text-slate-900">{start}–{end}</span> of {total.toLocaleString()} {itemLabel}
        <span className="ml-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">· {pageSize} per page</span>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(1)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-teal-200 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35">First</button>
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))} className="flex h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:border-teal-200 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35">←</button>
        <span className="min-w-[92px] text-center text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Page {page} / {totalPages}</span>
        <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPageChange(Math.min(totalPages, page + 1))} className="flex h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:border-teal-200 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35">→</button>
        <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(totalPages)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-teal-200 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-35">Last</button>
      </div>
    </div>
  );
}
