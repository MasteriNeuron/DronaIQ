"use client";

import { useEffect, useId, type ReactNode } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { Tone } from "./ui-logic";

const TONES: Record<Tone, string> = {
  ok: "bg-[#E2F8EF] text-[#0F746C]", warn: "bg-[#FEF3C7] text-[#92400E]", bad: "bg-[#FEE2E2] text-[#B91C1C]", neutral: "bg-[#EEF2F6] text-[#475569]",
};
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>{children}</span>
);

export function Card({ title, description, action, children, className = "" }: { title?: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border border-[#E1EAE6] bg-white p-5 shadow-xs ${className}`}>
      {title || action ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>{title ? <h2 className="text-sm font-bold text-[#202B45]">{title}</h2> : null}{description ? <p className="mt-0.5 text-xs text-[#64748B]">{description}</p> : null}</div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const BTN = "inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F746C] disabled:cursor-not-allowed disabled:opacity-50";
export function Button({ variant = "primary", busy, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger"; busy?: boolean }) {
  const v = variant === "primary" ? "bg-[#0F746C] text-white hover:bg-[#183A37]" : variant === "danger" ? "bg-[#B91C1C] text-white hover:bg-[#7F1D1D]" : "border border-[#CBD5E1] bg-white text-[#202B45] hover:bg-[#F1F5F9]";
  return <button type="button" {...rest} disabled={rest.disabled || busy} className={`${BTN} ${v} ${rest.className ?? ""}`}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}{children}</button>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId(), hid = `${id}-h`;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-[#202B45]">{label}</label>
      {children(id, hint || error ? hid : undefined)}
      {error ? <p id={hid} role="alert" className="text-xs text-[#B91C1C]">{error}</p> : hint ? <p id={hid} className="text-xs text-[#64748B]">{hint}</p> : null}
    </div>
  );
}
export const INPUT = "w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#202B45] outline-none focus:border-[#0F746C] focus:ring-2 focus:ring-[#0F746C]/20";

export const ErrorBanner = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1">{message}</span>
    {onRetry ? <Button variant="ghost" onClick={onRetry}>Try again</Button> : null}
  </div>
);

export const Empty = ({ title, message, action }: { title: string; message: string; action?: ReactNode }) => (
  <div className="rounded-2xl border border-dashed border-[#CBD5E1] px-6 py-10 text-center">
    <p className="text-sm font-bold text-[#202B45]">{title}</p><p className="mx-auto mt-1 max-w-md text-xs text-[#64748B]">{message}</p>{action ? <div className="mt-4">{action}</div> : null}
  </div>
);

export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <div aria-busy="true" aria-label="Loading" className="space-y-2">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-[#EEF2F6]" />)}</div>
);

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label={title} className="flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3"><h2 className="text-base font-bold text-[#202B45]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-[#64748B] hover:bg-[#F1F5F9]"><X className="h-4 w-4" /></button></div>
        {children}
      </aside>
    </div>
  );
}

export const Stat = ({ label, value, tone = "neutral" }: { label: string; value: ReactNode; tone?: Tone }) => (
  <div className="rounded-2xl border border-[#E1EAE6] bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">{label}</p>
    <p className={`mt-1 text-2xl font-bold ${tone === "bad" ? "text-[#B91C1C]" : tone === "warn" ? "text-[#92400E]" : "text-[#202B45]"}`}>{value}</p></div>
);
