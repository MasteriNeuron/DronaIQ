"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { EVENTS } from "@/lib/site/school/aarohan";
import { PhotoView } from "./PhotoView";

const MONTHS = ["2026-12", "2027-01", "2027-02", "2027-03"] as const;
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Month grid with event markers, plus the event list. Selecting a date or an event shows its details. All dates are fictional. */
export function EventCalendar({ photos }: { photos: Record<string, string | null> }) {
  const [mi, setMi] = useState(0);
  const month = MONTHS[mi]!;
  const [sel, setSel] = useState<string>(EVENTS[0]!.date);
  const cells = useMemo(() => {
    const first = new Date(`${month}-01T00:00:00Z`);
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, d) => `${month}-${String(d + 1).padStart(2, "0")}`)] as (string | null)[];
  }, [month]);
  const byDate = new Map(EVENTS.map((e) => [e.date, e]));
  const active = byDate.get(sel);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
      <div className="site-card p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => { setMi(Math.max(0, mi - 1)); }} disabled={mi === 0} aria-label="Previous month" className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-accent disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
          <p className="font-bold text-primary">{monthLabel(month)}</p>
          <button type="button" onClick={() => { setMi(Math.min(MONTHS.length - 1, mi + 1)); }} disabled={mi === MONTHS.length - 1} aria-label="Next month" className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-accent disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted">{DOW.map((d) => <span key={d} className="py-1">{d}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((c, k) => c ? (
            byDate.has(c) ? (
              <button key={c} type="button" onClick={() => setSel(c)} aria-label={`${byDate.get(c)!.title}, ${dayLabel(c)}`} aria-pressed={sel === c} className={`relative aspect-square rounded-xl text-sm font-bold transition-colors ${sel === c ? "bg-primary text-on-primary" : "bg-accent/20 text-primary hover:bg-accent/40"}`}>{Number(c.slice(8))}<span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent" /></button>
            ) : (<span key={c} className="grid aspect-square place-items-center rounded-xl text-sm text-fg/70">{Number(c.slice(8))}</span>)
          ) : (<span key={`e${k}`} />))}
        </div>
        {active ? (
          <div className="mt-5 flex gap-4 rounded-2xl bg-tint p-4">
            {photos[active.date] ? <PhotoView src={photos[active.date]!} label={active.title} scene={active.scene} tone={active.tone} className="h-24 w-32 shrink-0 rounded-xl" tag={false} sizes="8rem" /> : null}
            <div><p className="text-xs font-semibold uppercase tracking-wide text-accent">{dayLabel(active.date)}{active.festival ? " · Festival" : ""}</p><p className="mt-0.5 font-bold text-primary">{active.title}</p><p className="mt-1 text-sm text-muted">{active.text}</p></div>
          </div>
        ) : null}
      </div>
      <div>
        <ul className="space-y-3">
          {EVENTS.map((e) => {
            const on = sel === e.date;
            return (
              <li key={e.date}>
                <button type="button" onClick={() => { setSel(e.date); setMi(MONTHS.indexOf(e.date.slice(0, 7) as (typeof MONTHS)[number])); }} aria-pressed={on} className={`site-card flex w-full items-center gap-4 p-3 text-left ${on ? "!border-accent" : ""}`}>
                  <span className={`grid h-16 w-16 shrink-0 place-items-center rounded-xl text-center leading-none ${on ? "bg-primary text-on-primary" : "bg-tint text-primary"}`}><span><span className="block text-2xl font-extrabold">{Number(e.date.slice(8))}</span><span className="mt-1 block text-[11px] font-semibold uppercase">{new Date(`${e.date}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</span></span></span>
                  <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-bold text-primary">{e.title}{e.festival ? <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold uppercase text-on-secondary">Festival</span> : null}</span><span className="block text-sm text-muted">{e.text}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted">All dates are fictional demo entries.</p>
          <Link href="/downloads/drona-academic-calendar-sample.pdf" className="site-btn"><CalendarDays className="h-4 w-4" />View School Calendar</Link>
        </div>
      </div>
    </div>
  );
}
