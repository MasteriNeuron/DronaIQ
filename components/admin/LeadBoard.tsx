"use client";
import { useActionState, useDeferredValue, useMemo, useState, useTransition } from "react";
import { moveLeadAction } from "@/app/admin/(console)/actions";
import { Badge, inputCls } from "./ui";
import type { FormState } from "./ActionForm";
import { classText } from "@/lib/text/classLabel";

export interface LeadCard { id: string; child: string; parent: string; cls: string; stage: string; ageLabel: string; wa: string | null; visit: string | null }
const COLUMNS: [string, string][] = [["new_enquiry", "New Enquiry"], ["whatsapp_qualified", "WhatsApp Qualified"], ["campus_visit", "Campus Visit"], ["documents", "Documents"], ["enrolled", "Enrolled"]];
const NEXT: Record<string, string | undefined> = { new_enquiry: "whatsapp_qualified", whatsapp_qualified: "campus_visit", campus_visit: "documents", documents: "enrolled" };
const LABEL = Object.fromEntries(COLUMNS) as Record<string, string>;

function Move({ id, to, label, tone }: { id: string; to: string; label: string; tone: "primary" | "quiet" }) {
  const [state, run] = useActionState<FormState, FormData>(moveLeadAction, {});
  return (
    <form action={run} className="inline">
      <input type="hidden" name="leadId" value={id} /><input type="hidden" name="to" value={to} />
      <button type="submit" className={tone === "primary" ? "rounded-md bg-adm-navy px-2.5 py-1 text-xs font-medium text-white hover:bg-adm-navy-2" : "rounded-md px-2 py-1 text-xs text-adm-mute hover:bg-slate-100"}>{label}</button>
      {state.ok === false ? <span role="alert" className="ml-1 text-xs text-red-700">{state.message}</span> : null}
    </form>
  );
}

export function LeadBoard({ leads, canWrite, classes }: { leads: LeadCard[]; canWrite: boolean; classes: string[] }) {
  const [q, setQ] = useState(""); const [cls, setCls] = useState("");
  const [pending, start] = useTransition();
  const deferred = useDeferredValue(q);
  const shown = useMemo(() => leads.filter((l) => (!cls || l.cls === cls) && (!deferred || `${l.child} ${l.parent}`.toLowerCase().includes(deferred.toLowerCase()))), [leads, cls, deferred]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <input aria-label="Search enquiries" placeholder="Search child or parent" className={`${inputCls} max-w-xs`} onChange={(e) => { const v = e.target.value; start(() => setQ(v)); }} />
        <select aria-label="Filter by class" className={`${inputCls} max-w-[10rem]`} onChange={(e) => { const v = e.target.value; start(() => setCls(v)); }}>
          <option value="">All classes</option>{classes.map((c) => <option key={c} value={c}>{classText(c)}</option>)}
        </select>
        {pending ? <span className="self-center text-xs text-adm-mute">Filtering…</span> : null}
      </div>
      <div className={`flex snap-x gap-3 overflow-x-auto pb-3 lg:grid lg:grid-cols-5 lg:overflow-visible ${pending ? "opacity-70" : ""}`}>
        {COLUMNS.map(([stage, title]) => {
          const col = shown.filter((l) => l.stage === stage);
          return (
            <section key={stage} aria-label={title} className="w-72 shrink-0 snap-start rounded-xl bg-slate-100/70 p-2 lg:w-auto">
              <h3 className="flex items-center justify-between px-2 py-1.5 font-sans text-xs font-semibold uppercase tracking-wide text-adm-mute"><span>{title}</span><Badge tone={col.length ? "navy" : "neutral"}>{col.length}</Badge></h3>
              <ul className="space-y-2">
                {col.map((l) => (
                  <li key={l.id} className="rounded-lg border border-adm-line bg-white p-3 text-sm shadow-sm">
                    <div className="font-medium text-adm-ink">{l.child} <span className="font-normal text-adm-mute">· {classText(l.cls)}</span></div>
                    <div className="text-xs text-adm-mute">{l.parent} · {l.ageLabel}</div>
                    {l.visit ? <div className="mt-1 text-xs text-adm-navy">Visit: {l.visit}</div> : null}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {l.wa ? <a href={l.wa} target="_blank" rel="noopener noreferrer" className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700">WhatsApp</a> : <span className="text-xs text-adm-mute">No valid mobile</span>}
                      {canWrite && NEXT[stage] ? <Move id={l.id} to={NEXT[stage]!} label={`→ ${LABEL[NEXT[stage]!]}`} tone="primary" /> : null}
                      {canWrite && stage !== "enrolled" ? <Move id={l.id} to="lost" label="Lost" tone="quiet" /> : null}
                    </div>
                  </li>
                ))}
                {col.length === 0 ? <li className="px-2 py-4 text-center text-xs text-adm-mute">Nothing here</li> : null}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
