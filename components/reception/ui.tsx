"use client";

import { useMemo, type ReactNode } from "react";
import qrcode from "qrcode-generator";
import { AlertTriangle, Clock, LogIn, ShieldAlert } from "lucide-react";
import { KIND_LABEL, STATUS_LABEL, initials, onCampusFor, isOverstay } from "@/lib/modules/reception/ui-logic";
import type { Visit } from "./types";

/** Frosted panel used across the reception screens. Colours match the rest of the portal. */
export function Glass({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/70 bg-white/70 shadow-[0_8px_30px_rgba(20,40,63,0.07)] backdrop-blur-md ${className}`}>{children}</div>;
}

/** The page backdrop: a soft teal-to-sky wash behind the glass panels. */
export function Backdrop({ children }: { children: ReactNode }) {
  return <div className="relative -m-1 rounded-3xl bg-linear-to-br from-teal-50/80 via-white to-sky-50/70 p-3 sm:p-5"><div className="space-y-5">{children}</div></div>;
}

const TONE = {
  teal: "text-[#0f6b6f] bg-teal-50 ring-teal-200", amber: "text-amber-800 bg-amber-50 ring-amber-200", red: "text-red-700 bg-red-50 ring-red-200",
  slate: "text-slate-700 bg-slate-100 ring-slate-200", sky: "text-sky-800 bg-sky-50 ring-sky-200", green: "text-emerald-800 bg-emerald-50 ring-emerald-200",
} as const;
export type Tone = keyof typeof TONE;

export function Chip({ tone = "slate", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE[tone]}`}>{children}</span>;
}
const STATUS_TONE: Record<string, Tone> = { expected: "sky", pending_host_approval: "amber", pending_approval: "amber", checked_in: "green", approved: "teal", checked_out: "slate", exited: "slate", denied: "red", cancelled: "slate" };
export const StatusChip = ({ status }: { status: string }) => <Chip tone={STATUS_TONE[status] ?? "slate"}>{STATUS_LABEL[status] ?? status.replace(/_/g, " ")}</Chip>;

export function StatTile({ label, value, tone = "teal", hint, onClick, active }: { label: string; value: number | string; tone?: Tone; hint?: string; onClick?: () => void; active?: boolean }) {
  const body = (<><span className="text-xs font-medium uppercase tracking-wide text-[#64748B]">{label}</span><span className={`mt-1 block text-3xl font-semibold tabular-nums ${tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-[#14283F]"}`}>{value}</span>{hint ? <span className="mt-0.5 block text-xs text-[#64748B]">{hint}</span> : null}</>);
  const cls = `block w-full rounded-2xl border border-white/70 bg-white/75 p-4 text-left shadow-[0_8px_30px_rgba(20,40,63,0.06)] backdrop-blur-md ${active ? "ring-2 ring-[#167C80]" : ""}`;
  return onClick ? <button type="button" onClick={onClick} className={`${cls} transition hover:-translate-y-0.5 hover:border-[#167C80] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]`}>{body}</button> : <div className={cls}>{body}</div>;
}

export function Avatar({ name, tone = "teal" }: { name: string; tone?: Tone }) {
  return <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold ring-1 ring-inset ${TONE[tone]}`}>{initials(name) || "?"}</span>;
}

/** One visitor as a card row: who, what kind, who they are seeing, and the actions the screen passes in. */
export function VisitCard({ v, nowMs, actions, onOpen }: { v: Visit; nowMs: number; actions?: ReactNode; onOpen?: () => void }) {
  const over = v.status === "checked_in" && isOverstay(v.checked_in_at, nowMs);
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white/80 p-3">
      <Avatar name={v.visitor_name} tone={v.restricted ? "amber" : "teal"} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} disabled={!onOpen} className="max-w-full truncate text-left text-sm font-semibold text-[#14283F] enabled:hover:text-[#167C80] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]">{v.visitor_name}</button>
        <p className="truncate text-xs text-[#64748B]">{KIND_LABEL[v.visit_kind] ?? v.visit_kind}{v.company_name ? ` · ${v.company_name}` : ""}{v.host_name ? ` · meeting ${v.host_name}` : ""}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#64748B]">
          <StatusChip status={v.status} />
          {v.restricted ? <Chip tone="amber"><ShieldAlert className="h-3 w-3" aria-hidden="true" />Flagged</Chip> : null}
          {over ? <Chip tone="red"><AlertTriangle className="h-3 w-3" aria-hidden="true" />Over 4 h</Chip> : null}
          {v.status === "checked_in" ? <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{onCampusFor(v.checked_in_at, nowMs)}</span> : null}
          {v.expected_start ? <span className="inline-flex items-center gap-1"><LogIn className="h-3 w-3" aria-hidden="true" />{new Date(v.expected_start).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span> : null}
          <span className="font-mono">{v.pass_no}</span>
        </p>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </li>
  );
}

/** A QR drawn as SVG paths (no image, no script on the page it is printed from). */
export function QrMark({ data, label }: { data: string; label: string }) {
  const q = useMemo(() => {
    try {
      const qr = qrcode(0, "M"); qr.addData(data); qr.make();
      const n = qr.getModuleCount(); const parts: string[] = [];
      for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) parts.push(`M${c} ${r}h1v1h-1z`);
      return { n, d: parts.join("") };
    } catch { return null; }
  }, [data]);
  if (!q) return <p className="text-xs text-red-700">The code could not be drawn.</p>;
  return <svg role="img" aria-label={label} viewBox={`-1 -1 ${q.n + 2} ${q.n + 2}`} shapeRendering="crispEdges" className="h-full w-full"><rect x="-1" y="-1" width={q.n + 2} height={q.n + 2} fill="#fff" /><path d={q.d} fill="#14283F" /></svg>;
}

/** A small column chart. Heights come from SVG attributes, so no inline style is needed. */
export function Bars({ data, label, color = "#167C80" }: { data: { label: string; value: number }[]; label: string; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value)); const w = 100 / Math.max(1, data.length);
  if (data.length === 0) return <p className="py-8 text-center text-sm text-[#64748B]">No visits in this period.</p>;
  return (
    <figure>
      <svg role="img" aria-label={label} viewBox="0 0 100 44" preserveAspectRatio="none" className="h-40 w-full">
        {data.map((d, i) => { const h = (d.value / max) * 36; return <g key={`${d.label}-${i}`}><title>{`${d.label}: ${d.value}`}</title><rect x={i * w + w * 0.18} y={40 - h} width={w * 0.64} height={Math.max(h, 0.6)} rx="1" fill={color} opacity="0.9" /></g>; })}
        <line x1="0" y1="40" x2="100" y2="40" stroke="#CBD5E1" strokeWidth="0.4" />
      </svg>
      <figcaption className="mt-1 flex justify-between text-[10px] text-[#64748B]"><span>{data[0]!.label}</span><span>{data[data.length - 1]!.label}</span></figcaption>
    </figure>
  );
}
