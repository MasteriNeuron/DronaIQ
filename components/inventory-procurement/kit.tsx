"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, Search, X } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { StatusBadge } from "@/components/portal/StatusBadge";
import { friendlyError, labelFor, matchesQuery, paginate, toneFor, type Paged } from "@/lib/modules/inventory-procurement/ui-logic";

/** A readable message for anything a call can throw. The server never sends database text, so this is built from the status and code. */
export const errorText = (e: unknown, fallback?: string): string =>
  e instanceof PortalApiError ? friendlyError({ status: e.status, code: e.code, message: e.message }, fallback) : e instanceof DOMException && e.name === "AbortError" ? "" : friendlyError({ code: "network_error" }, fallback);

export interface Resource<T> { data: T | null; error: string; loading: boolean; reload: () => void }
/**
 * Loads on mount and whenever `deps` (primitives) change; cancels the previous request. `reload()` refetches after a change and keeps the old data on screen meanwhile.
 * State is only set from the request's own callbacks, and "loading" is derived: the answer is for another key until it arrives.
 */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly (string | number | boolean | null | undefined)[]): Resource<T> {
  const [tick, setTick] = useState(0);
  const key = `${tick}|${deps.map(String).join("|")}`;
  const [res, setRes] = useState<{ key: string; data: T | null; error: string }>({ key: "", data: null, error: "" });
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });
  useEffect(() => {
    const ac = new AbortController();
    loadRef.current(ac.signal).then(
      (data) => { if (!ac.signal.aborted) setRes({ key, data, error: "" }); },
      (e) => { if (!ac.signal.aborted) setRes((s) => ({ key, data: s.data, error: errorText(e, "Could not load this.") })); },
    );
    return () => ac.abort();
  }, [key]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: res.data, error: res.key === key ? res.error : "", loading: res.key !== key, reload };
}

/** Runs one write at a time and keeps its pending and error state, so a button can show "Saving" and a double click does nothing. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busyRef.current) return undefined;
    busyRef.current = true; setBusy(true); setError("");
    try { return await fn(); } catch (e) { setError(errorText(e)); return undefined; } finally { busyRef.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, clear: () => setError(""), setError };
}

const BTN = {
  primary: "bg-[#167C80] text-white hover:bg-[#126669] focus-visible:outline-[#167C80]",
  secondary: "border border-[#E2E8F0] bg-white text-[#14283F] hover:border-[#167C80] hover:text-[#167C80]",
  danger: "bg-[#DC2626] text-white hover:bg-[#b91c1c] focus-visible:outline-[#DC2626]",
  ghost: "text-[#167C80] hover:bg-teal-50",
} as const;
export function Btn({ variant = "primary", busy, small, className = "", children, disabled, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BTN; busy?: boolean; small?: boolean }) {
  return (
    <button type={type} disabled={disabled || busy} className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 ${small ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm"} ${BTN[variant]} ${className}`} {...rest}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}{children}
    </button>
  );
}

export function Banner({ tone = "info", children, onClose }: { tone?: "info" | "success" | "error" | "warning"; children: ReactNode; onClose?: () => void }) {
  const t = { info: "border-teal-200 bg-teal-50 text-[#0f5f62]", success: "border-emerald-200 bg-emerald-50 text-[#15803D]", error: "border-red-200 bg-red-50 text-[#b91c1c]", warning: "border-amber-200 bg-amber-50 text-[#92600A]" }[tone];
  const Icon = tone === "success" ? CheckCircle2 : tone === "info" ? Info : AlertTriangle;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${t}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {onClose ? <button type="button" onClick={onClose} aria-label="Dismiss" className="rounded p-0.5 hover:bg-black/5"><X className="h-4 w-4" /></button> : null}
    </div>
  );
}

/** A short "done" message that clears itself. */
export function useNotice() {
  const [msg, setMsg] = useState("");
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 6000); return () => clearTimeout(t); }, [msg]);
  return { msg, say: setMsg, node: msg ? <Banner tone="success" onClose={() => setMsg("")}>{msg}</Banner> : null };
}

export const inputCls = "w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#14283F] shadow-xs placeholder:text-[#94A3B8] focus:border-[#167C80] focus:outline-2 focus:outline-offset-0 focus:outline-[#167C80]/30 disabled:bg-slate-50 disabled:text-slate-500";

export function Field({ label, hint, error, required, children }: { label: string; hint?: string; error?: string; required?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[#334155]">{label}{required ? <span className="text-[#DC2626]" aria-hidden="true"> *</span> : null}</label>
      {children(id)}
      {error ? <p className="mt-1 text-xs text-[#DC2626]">{error}</p> : hint ? <p className="mt-1 text-xs text-[#64748B]">{hint}</p> : null}
    </div>
  );
}
export function TextField({ label, value, onChange, hint, error, required, placeholder, type = "text", maxLength, disabled, inputMode }: { label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string; required?: boolean; placeholder?: string; type?: string; maxLength?: number; disabled?: boolean; inputMode?: "text" | "decimal" | "numeric" }) {
  return <Field label={label} hint={hint} error={error} required={required}>{(id) => <input id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type={type} maxLength={maxLength} disabled={disabled} inputMode={inputMode} required={required} />}</Field>;
}
export function TextAreaField({ label, value, onChange, hint, error, required, rows = 3, maxLength, placeholder }: { label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string; required?: boolean; rows?: number; maxLength?: number; placeholder?: string }) {
  return <Field label={label} hint={hint} error={error} required={required}>{(id) => <textarea id={id} className={inputCls} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} placeholder={placeholder} required={required} />}</Field>;
}
export function SelectField({ label, value, onChange, options, hint, error, required, placeholder, disabled }: { label: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<{ value: string; label: string }>; hint?: string; error?: string; required?: boolean; placeholder?: string; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint} error={error} required={required}>
      {(id) => (
        <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

/** Open dialogs, innermost last: only the top one answers Escape and the Tab trap, so a dialog opened from a dialog behaves. */
const MODAL_STACK: symbol[] = [];
export function Modal({ title, onClose, children, footer, size = "md", description }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl"; description?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [me] = useState(() => Symbol("modal"));
  useEffect(() => { MODAL_STACK.push(me); return () => { const i = MODAL_STACK.indexOf(me); if (i >= 0) MODAL_STACK.splice(i, 1); }; }, [me]);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input,select,textarea,button:not([data-close])");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (MODAL_STACK[MODAL_STACK.length - 1] !== me) return;
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab" && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])")];
        if (f.length === 0) return;
        const a = f[0]!, z = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [onClose, me]);
  const w = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#14283F]/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`flex max-h-[92dvh] w-full ${w} flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl`}>
        <header className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="min-w-0"><h2 id={titleId} className="text-base font-semibold text-[#14283F]">{title}</h2>{description ? <p className="mt-0.5 text-xs text-[#64748B]">{description}</p> : null}</div>
          <button type="button" data-close onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] bg-slate-50/70 px-5 py-3">{footer}</footer> : null}
      </div>
    </div>
  );
}

export interface Column<T> { key: string; header: string; render: (row: T) => ReactNode; align?: "right"; className?: string; hideOnMobile?: boolean }
/** One table on wide screens, one card per row on a phone, from the same column list. */
export function DataTable<T>({ columns, rows, rowKey, loading, empty, onRowClick, caption }: { columns: ReadonlyArray<Column<T>>; rows: readonly T[]; rowKey: (r: T) => string; loading?: boolean; empty: ReactNode; onRowClick?: (r: T) => void; caption: string }) {
  if (loading && rows.length === 0) return <div className="space-y-2" aria-busy="true" aria-label="Loading">{[0, 1, 2, 3].map((i) => <div key={i} className="h-11 animate-pulse rounded-lg bg-slate-100" />)}</div>;
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className={loading ? "opacity-60 transition" : "transition"}>
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-[#E2E8F0] text-xs uppercase tracking-wide text-[#64748B]"><tr>{columns.map((c) => <th key={c.key} scope="col" className={`whitespace-nowrap px-3 py-2 font-semibold ${c.align === "right" ? "text-right" : ""}`}>{c.header}</th>)}</tr></thead>
          <tbody className="divide-y divide-[#EEF2F6]">
            {rows.map((r) => (
              <tr key={rowKey(r)} className={onRowClick ? "cursor-pointer hover:bg-slate-50 focus-within:bg-slate-50" : ""} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {columns.map((c, i) => <td key={c.key} className={`px-3 py-2.5 align-top ${c.align === "right" ? "text-right tabular-nums" : ""} ${c.className ?? ""}`}>{i === 0 && onRowClick ? <button type="button" onClick={(e) => { e.stopPropagation(); onRowClick(r); }} className="text-left font-medium text-[#14283F] underline-offset-2 hover:underline focus-visible:underline">{c.render(r)}</button> : c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2.5 md:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
            <dl className="space-y-1.5 text-sm">
              {columns.filter((c) => !c.hideOnMobile).map((c) => <div key={c.key} className="flex items-baseline justify-between gap-3"><dt className="shrink-0 text-xs text-[#64748B]">{c.header}</dt><dd className="min-w-0 text-right text-[#14283F]">{c.render(r)}</dd></div>)}
            </dl>
            {onRowClick ? <Btn variant="secondary" small className="mt-3 w-full" onClick={() => onRowClick(r)}>Open</Btn> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Pager({ p, onPage }: { p: Paged<unknown>; onPage: (n: number) => void }) {
  if (p.total <= p.to - p.from + 1 && p.pages <= 1) return p.total > 0 ? <p className="mt-3 text-xs text-[#64748B]">Showing all {p.total}</p> : null;
  return (
    <nav className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]" aria-label="Pages">
      <span>Showing {p.from}–{p.to} of {p.total}</span>
      <span className="flex items-center gap-1.5">
        <Btn variant="secondary" small onClick={() => onPage(p.page - 1)} disabled={p.page <= 1} aria-label="Previous page"><ChevronLeft className="h-3.5 w-3.5" />Prev</Btn>
        <span className="px-1">Page {p.page} of {p.pages}</span>
        <Btn variant="secondary" small onClick={() => onPage(p.page + 1)} disabled={p.page >= p.pages} aria-label="Next page">Next<ChevronRight className="h-3.5 w-3.5" /></Btn>
      </span>
    </nav>
  );
}

export function SearchBox({ value, onChange, placeholder = "Search" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
      <label htmlFor={id} className="sr-only">{placeholder}</label>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputCls} pl-8`} />
    </div>
  );
}

/** Search + paging over rows already loaded. Changing the search goes back to page 1. */
export function useTable<T extends Record<string, unknown>>(rows: readonly T[], fields: readonly string[], pageSize = 10, extra?: (r: T) => boolean) {
  const [query, setQueryRaw] = useState("");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => rows.filter((r) => (extra ? extra(r) : true) && matchesQuery(r, query, fields)), [rows, query, fields, extra]);
  const view = useMemo(() => paginate(filtered, page, pageSize), [filtered, page, pageSize]);
  return { query, setQuery: (v: string) => { setQueryRaw(v); setPage(1); }, page: view.page, setPage, view, filteredCount: filtered.length, resetPage: () => setPage(1) };
}

export function Status({ value, label }: { value: string | null | undefined; label?: string }) { return <StatusBadge variant={toneFor(value)}>{label ?? labelFor(value)}</StatusBadge>; }

export function ScreenHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h2 className="text-lg font-semibold text-[#14283F]">{title}</h2>{description ? <p className="mt-0.5 max-w-2xl text-sm text-[#64748B]">{description}</p> : null}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3.5 sm:px-5">
        <div className="min-w-0"><h3 className="text-sm font-semibold text-[#14283F]">{title}</h3>{description ? <p className="mt-0.5 text-xs text-[#64748B]">{description}</p> : null}</div>
        {action}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export const EmptyNote = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F5F7F8]/70 px-4 py-8 text-center text-sm text-[#64748B]">{children}</p>;

export const when = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
};
export const day = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(String(iso).length === 10 ? `${iso}T00:00:00+05:30` : iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
