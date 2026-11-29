"use client";
import { useMemo, useState } from "react";
import { Bell, CalendarDays, ChevronDown, FileText, Download, Pin, Search, Sparkles } from "lucide-react";
import { NOTICES, NOTICE_CATEGORIES, type Notice } from "@/lib/site/school/aarohan";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

function Badge({ c }: { c: string }) { return <span className="site-notice-badge" data-category={c}>{c}</span>; }

function Actions({ n, open, toggle }: { n: Notice; open: boolean; toggle: () => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`notice-body-${n.id}`} aria-label={`${open ? "Hide" : "Read"} details: ${n.title}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:text-accent">{open ? "Hide details" : "Read details"}<ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /></button>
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
        <div role="group" aria-label="Filter notices by category" className="flex flex-wrap gap-2">
          {["All", ...NOTICE_CATEGORIES].map((c) => (
            <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${cat === c ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-accent"}`}>{c}</button>
          ))}
        </div>
        <label className="relative block w-full lg:w-72"><span className="sr-only">Search notices</span><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notices" className="w-full rounded-full border border-line bg-surface py-2.5 pl-10 pr-4 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40" /></label>
      </div>

      {pinned.length > 0 ? (
        <ul className="site-notice-featured mt-8">
          {pinned.map((n, index) => (
            <li key={n.id} data-featured={index === 0}>
              <div className="site-notice-featured__meta"><Badge c={n.category} /><span className="inline-flex items-center gap-1 text-xs font-semibold text-accent"><Pin className="h-3.5 w-3.5" aria-hidden="true" />Pinned notice</span>{n.isNew ? <span className="site-notice-new">NEW</span> : null}</div>
              <h3>{n.title}</h3>
              <p className="site-notice-date"><CalendarDays aria-hidden="true" />{fmt(n.date)}</p>
              <p id={`notice-body-${n.id}`} className="site-notice-featured__body" hidden={open !== n.id}>{n.body}</p>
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
                <div className="flex flex-wrap items-center gap-2"><Badge c={n.category} />{n.isNew ? <span className="site-notice-new">NEW</span> : null}<span className="text-xs text-muted">{fmt(n.date)}</span></div>
                <p className="mt-1 font-semibold text-primary">{n.title}</p>
              </div>
              <button type="button" onClick={() => setOpen(open === n.id ? null : n.id)} aria-expanded={open === n.id} aria-controls={`notice-body-${n.id}`} aria-label={`${open === n.id ? "Hide" : "Read"} details: ${n.title}`} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-accent">{open === n.id ? "Hide details" : "Read details"}<ChevronDown className={`h-4 w-4 transition-transform ${open === n.id ? "rotate-180" : ""}`} /></button>
            </div>
            <div id={`notice-body-${n.id}`} className="site-notice-row-detail mt-3 pl-0 sm:pl-16" hidden={open !== n.id}><p className="text-[15px] leading-relaxed">{n.body}</p>
              {n.pdf ? <a href={n.pdf} download className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm font-medium hover:border-accent"><Download className="h-3.5 w-3.5" />Download PDF <span className="text-xs text-muted">(sample)</span></a> : null}</div>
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
