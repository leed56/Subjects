import type { ReactNode } from "react";

/**
 * Shared compact heading for operational Grocery routes. It deliberately
 * carries context and actions without becoming a large decorative hero, so
 * the catalogue, supplier register and accounting work remain above the fold.
 */
export function GroceryWorkspaceHeader({
  eyebrow,
  title,
  description,
  actions,
  detail,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <section className="relative mb-4 rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm sm:px-5">
      <div className="relative flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-teal-700">{eyebrow}</p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-600">{description}</p>
          {detail && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">{detail}</div>}
        </div>
        {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 lg:shrink-0">{actions}</div>}
      </div>
    </section>
  );
}
