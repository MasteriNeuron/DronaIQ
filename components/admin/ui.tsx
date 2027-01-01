import type { ReactNode } from "react";
import Link from "next/link";
import { MARKETPLACE_COPY } from "@/lib/admin/roles";
import type { PluginKey } from "@/lib/plugins/keys";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-adm-navy sm:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-adm-mute">{subtitle}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, action, children, tone = "default", className = "" }: { title?: string; action?: ReactNode; children: ReactNode; tone?: "default" | "alert"; className?: string }) {
  return (
    <section className={`rounded-xl border bg-white p-4 shadow-sm sm:p-5 ${tone === "alert" ? "border-amber-300" : "border-adm-line"} ${className}`}>
      {title || action ? (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="font-sans text-sm font-semibold uppercase tracking-wide text-adm-mute">{title}</h2> : <span />}
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-emerald-700" : "text-adm-navy";
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-adm-mute">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-adm-mute">{hint}</div> : null}
    </div>
  );
}

const BADGE = { neutral: "bg-slate-100 text-slate-700", ok: "bg-emerald-100 text-emerald-800", warn: "bg-amber-100 text-amber-900", bad: "bg-red-100 text-red-800", gold: "bg-amber-100 text-amber-900", navy: "bg-adm-navy text-white" } as const;
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: keyof typeof BADGE }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[tone]}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-adm-line bg-adm-canvas px-4 py-6 text-center text-sm text-adm-mute">{children}</p>;
}

/** A horizontally scrollable table that stays readable on a phone. */
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="min-w-full text-left text-sm">
        <thead className="border-b border-adm-line text-xs uppercase tracking-wide text-adm-mute">
          <tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 py-2 font-medium sm:px-3">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-adm-line">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className = "" }: { children: ReactNode; className?: string }) => <td className={`px-4 py-2.5 align-top sm:px-3 ${className}`}>{children}</td>;

/** Shown instead of a module whose plugin is not enabled: a clean upsell, never an error. */
export function Locked({ plugin }: { plugin: PluginKey }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-adm-line bg-white p-8 text-center shadow-sm" data-testid={`locked-${plugin}`}>
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-xl text-adm-gold" aria-hidden>🔒</div>
      <h2 className="text-xl font-semibold text-adm-navy">{MARKETPLACE_COPY[plugin]}</h2>
      <p className="mt-2 text-sm text-adm-mute">This module is not in your school&apos;s plan yet. Upgrade the plan or add it on from Plan &amp; Billing.</p>
      <Link href="/dashboard/billing" className="mt-5 inline-block rounded-lg bg-adm-navy px-4 py-2 text-sm font-medium text-white hover:bg-adm-navy-2">See plan &amp; add-ons</Link>
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" }) {
  return <div role="status" className={`mb-4 rounded-lg border px-4 py-3 text-sm ${tone === "warn" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900"}`}>{children}</div>;
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium text-adm-ink">{label}</span>{children}{hint ? <span className="mt-1 block text-xs text-adm-mute">{hint}</span> : null}</label>
);
export const inputCls = "w-full rounded-lg border border-adm-line bg-white px-3 py-2 text-sm text-adm-ink shadow-sm focus:border-adm-gold focus:outline-none focus:ring-2 focus:ring-adm-gold/40";
export const btnPrimary = "inline-flex items-center justify-center rounded-lg bg-adm-navy px-4 py-2 text-sm font-medium text-white hover:bg-adm-navy-2 disabled:opacity-60";
export const btnGold = "inline-flex items-center justify-center rounded-lg bg-adm-gold px-4 py-2 text-sm font-semibold text-adm-navy hover:brightness-95 disabled:opacity-60";
export const btnGhost = "inline-flex items-center justify-center rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm font-medium text-adm-ink hover:bg-adm-canvas disabled:opacity-60";
