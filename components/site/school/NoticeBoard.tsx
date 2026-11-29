"use client";
import { useMemo, useState } from "react";
import { Bell, CalendarDays, ChevronDown, FileText, Download, Pin, Search, Sparkles } from "lucide-react";
import { NOTICES, NOTICE_CATEGORIES, type Notice } from "@/lib/site/school/aarohan";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const CAT_TONE: Record<string, string> = {
  Admissions: "bg-accent text-on-accent", Parents: "bg-secondary text-on-secondary", Events: "bg-primary text-on-primary", Important: "bg-red-600 text-white",
  Academics: "bg-sky-600 text-white", Holiday: "bg-amber-500 text-black", Circular: "bg-primary/80 text-on-primary",
};

function Badge({ c }: { c: string }) { return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${CAT_TONE[c] ?? "bg-primary text-on-primary"}`}>{c}</span>; }

function Actions({ n, open, toggle }: { n: Notice; open: boolean; toggle: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" onClick={toggle} aria-expanded={open} className="inline-flex items-center gap-1 font-semibold text-primary hover:text-accent">Read More<ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /></button>
      {n.pdf ? <a href={n.pdf} download className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 font-medium hover:border-accent"><Download className="h-3.5 w-3.5" />Download PDF <span className="text-xs text-muted">(sample)</span></a> : null}
    </div>
  );
}

/** Searchable, filterable notice board. Pinned notices become feature cards; the rest are compact rows. All entries are demo content. */
export function NoticeBoard() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return NOTICES.filter((n) => (all || !n.archived) && (cat === "All" || n.category === cat) && (!t || `${n.title} ${n.body} ${n.category}`.toLowerCase().includes(t)))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.date.localeCompare(a.date));
  }, [q, cat, all]);
  const pinned = list.filter((n) => n.pinned);
  const rows = list.filter((n) => !n.pinned);
  return (
    <div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter notices by category" className="flex flex-wrap gap-2">
          {["All", ...NOTICE_CATEGORIES].map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${cat === c ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-accent"}`}>{c}</button>
          ))}
        </div>
        <label className="relative block w-full lg:w-72"><span className="sr-only">Search notices</span><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notices" className="w-full rounded-full border border-line bg-surface py-2.5 pl-10 pr-4 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40" /></label>
      </div>

      {pinned.length > 0 ? (
        <ul className="mt-8 grid gap-5 md:grid-cols-2">
          {pinned.map((n) => (
            <li key={n.id} className="site-note relative p-6">
              <span className="site-pin" aria-hidden />
              <div className="flex flex-wrap items-center gap-2"><Badge c={n.category} /><span className="inline-flex items-center gap-1 text-xs font-semibold text-accent"><Pin className="h-3.5 w-3.5" />Important notice</span>{n.isNew ? <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span> : null}</div>
              <h3 className="mt-3 text-xl font-bold leading-snug text-primary">{n.title}</h3>
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-muted"><CalendarDays className="h-4 w-4" />{fmt(n.date)}</p>
              <p className="mt-3 text-[15px] leading-relaxed">{n.body}</p>
              {open === n.id ? <p className="mt-3 rounded-lg bg-tint p-3 text-sm text-muted">Demo notice. In a live school this opens the full circular and attachments.</p> : null}
              <Actions n={n} open={open === n.id} toggle={() => setOpen(open === n.id ? null : n.id)} />
            </li>
          ))}
        </ul>
      ) : null}

      <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {rows.length === 0 && pinned.length === 0 ? <li className="p-6 text-center text-muted">No notices match your search.</li> : null}
        {rows.map((n) => (
          <li key={n.id} className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-tint text-primary"><FileText className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1 basis-60">
                <div className="flex flex-wrap items-center gap-2"><Badge c={n.category} />{n.isNew ? <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span> : null}<span className="text-xs text-muted">{fmt(n.date)}</span></div>
                <p className="mt-1 font-semibold text-primary">{n.title}</p>
              </div>
              <button type="button" onClick={() => setOpen(open === n.id ? null : n.id)} aria-expanded={open === n.id} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-accent">Read More<ChevronDown className={`h-4 w-4 transition-transform ${open === n.id ? "rotate-180" : ""}`} /></button>
            </div>
            {open === n.id ? (
              <div className="mt-3 pl-0 sm:pl-16"><p className="text-[15px] leading-relaxed">{n.body}</p>
                {n.pdf ? <a href={n.pdf} download className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm font-medium hover:border-accent"><Download className="h-3.5 w-3.5" />Download PDF <span className="text-xs text-muted">(sample)</span></a> : null}</div>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="inline-flex items-center gap-2 text-xs text-muted"><Sparkles className="h-4 w-4 text-accent" />All notices on this page are fictional demo content.</p>
        <button type="button" onClick={() => setAll((v) => !v)} className="site-btn"><Bell className="h-4 w-4" />{all ? "Show Latest Only" : "View All Notices"}</button>
      </div>
    </div>
  );
}
