"use client";

import type { ReactNode } from "react";

/** Small building blocks for the Aira admin console, in the portal's own look (white glass cards, indigo actions). */
export function Card({ title, sub, action, children, className = "" }: { title?: string; sub?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-[#E6E8F2] bg-white/85 p-5 shadow-sm backdrop-blur-xl ${className}`}>
      {title ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#202B45]">{title}</h2>
            {sub ? <p className="mt-0.5 text-sm text-[#68738A]">{sub}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string | null }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#202B45]">
      <span>{label}</span>
      {children}
      {hint ? <span className="text-xs font-normal text-[#68738A]">{hint}</span> : null}
      {error ? <span className="text-xs font-semibold text-[#B42318]" role="alert">{error}</span> : null}
    </label>
  );
}

export const inputCls = "w-full rounded-xl border border-[#D9DDEA] bg-white px-3 py-2.5 text-sm font-normal text-[#202B45] placeholder:text-[#98A0B3] focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20 disabled:bg-[#F5F6FA]";

export function Button({ children, onClick, variant = "primary", type = "button", disabled, small }: { children: ReactNode; onClick?: () => void; variant?: "primary" | "ghost" | "danger" | "soft"; type?: "button" | "submit"; disabled?: boolean; small?: boolean }) {
  const v = {
    primary: "bg-[#4958C8] text-white hover:bg-[#3D4BB5] shadow-sm",
    ghost: "border border-[#D9DDEA] bg-white text-[#202B45] hover:border-[#4958C8] hover:text-[#4958C8]",
    danger: "border border-[#F4C7C3] bg-white text-[#B42318] hover:bg-[#FEF3F2]",
    soft: "bg-[#EDEBFF] text-[#3D4BB5] hover:bg-[#E2DFFF]",
  }[variant];
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl ${small ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"} font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8] disabled:cursor-not-allowed disabled:opacity-60 ${v}`}>
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#E6E8F2] bg-white px-4 py-3">
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-[#202B45]">{label}</span>
        {hint ? <span className="text-xs text-[#68738A]">{hint}</span> : null}
      </span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-[#D9DDEA] transition-colors peer-checked:bg-[#4958C8] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#4958C8] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-xl border border-[#E6E8F2] bg-[#F5F6FA] p-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${value === v ? "bg-white text-[#3D4BB5] shadow-sm" : "text-[#68738A] hover:text-[#202B45]"}`}>{l}</button>
      ))}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "amber" | "red" | "indigo" }) {
  const t = { neutral: "bg-[#F2F4F7] text-[#475467]", green: "bg-[#ECFDF3] text-[#067647]", amber: "bg-[#FFFAEB] text-[#B54708]", red: "bg-[#FEF3F2] text-[#B42318]", indigo: "bg-[#EDEBFF] text-[#3D4BB5]" }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-[#D9DDEA] bg-[#FAFBFD] px-4 py-6 text-center text-sm text-[#68738A]">{children}</p>;
}
