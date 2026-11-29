"use client";
import { useMemo, useState } from "react";
import {
  DEFAULT_STUDENTS, EXTENSIONS, GST_NOTICE, INCLUDED_IN_BASE, MAX_STUDENTS, METERED_NOTICE, MIN_STUDENTS, pricingLabel,
  SWITCH_CREDIT_MAX_MONTHS, SWITCH_CREDIT_NOTICE,
} from "@/lib/pricing/config";
import { clampStudents, extensionPaise, formatPaise, quote, quoteWhatsAppMessage } from "@/lib/pricing/engine";
import { waLink } from "@/lib/marketing/site";

export function PricingCalculator() {
  const [students, setStudents] = useState(DEFAULT_STUDENTS);
  const [picked, setPicked] = useState<string[]>([]);
  const [credit, setCredit] = useState(0);
  const q = useMemo(() => quote({ students, extensions: picked, creditMonths: credit }), [students, picked, credit]);
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <div className="surface-paper p-5">
          <label htmlFor="students" className="drona-navy block font-semibold">Number of students</label>
          <div className="mt-3 flex items-center gap-4">
            <input id="students" type="range" min={MIN_STUDENTS} max={MAX_STUDENTS} step={50} value={students} onChange={(e) => setStudents(clampStudents(Number(e.target.value)))} className="mk-range w-full" />
            <input aria-label="Students (number)" type="number" min={MIN_STUDENTS} max={MAX_STUDENTS} value={students} onChange={(e) => setStudents(clampStudents(Number(e.target.value)))} className="border-line w-24 rounded-lg border px-2 py-1 text-right" />
          </div>
        </div>

        <fieldset className="surface-paper p-5">
          <legend className="drona-navy px-1 font-semibold">Add extensions</legend>
          <ul className="mt-2 space-y-2">
            {EXTENSIONS.map((e) => (
              <li key={e.key}>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-black/5">
                  <input type="checkbox" checked={picked.includes(e.key)} onChange={() => toggle(e.key)} className="mk-range mt-1 size-4" />
                  <span className="flex-1"><span className="font-medium">{e.label}</span><span className="text-muted block text-sm">{e.description}</span></span>
                  <span className="text-right text-sm font-semibold">{e.pricing.kind === "metered" ? "Metered" : `+ ${formatPaise(extensionPaise(e, q.students))}/mo`}<span className="text-muted block text-xs font-normal">{pricingLabel(e.pricing, q.students)}</span></span>
                </label>
              </li>))}
          </ul>
          <p className="text-muted mt-3 rounded-lg bg-black/5 p-3 text-sm">{METERED_NOTICE}</p>
        </fieldset>

        <div className="surface-spotlight p-5">
          <h3 className="drona-navy font-semibold">Switch without double paying</h3>
          <p className="text-muted mt-1 text-sm">{SWITCH_CREDIT_NOTICE}</p>
          <label htmlFor="credit" className="mt-3 block text-sm font-medium">Months prepaid with your current vendor: {credit}</label>
          <input id="credit" type="range" min={0} max={SWITCH_CREDIT_MAX_MONTHS} value={credit} onChange={(e) => setCredit(Number(e.target.value))} className="mk-range w-full" />
        </div>
      </div>

      <aside className="mk-dark-2 h-fit rounded-2xl p-5 lg:sticky lg:top-24 lg:col-span-2" aria-live="polite">
        <h3 className="font-semibold text-white">Your monthly estimate</h3>
        <dl className="mt-3 space-y-2 text-sm">
          {q.lines.map((l) => (<div key={l.key} className="flex justify-between gap-3"><dt className="mk-on-dark-muted">{l.label}</dt><dd>{formatPaise(l.paise)}</dd></div>))}
          <div className="flex justify-between gap-3 border-t border-white/15 pt-2"><dt className="mk-on-dark-muted">Subtotal</dt><dd>{formatPaise(q.subtotalPaise)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="mk-on-dark-muted">+ 18% GST</dt><dd>{formatPaise(q.gstPaise)}</dd></div>
          <div className="flex justify-between gap-3 text-lg font-semibold"><dt>Total / month</dt><dd className="drona-gold">{formatPaise(q.totalPaise)}</dd></div>
        </dl>
        {q.creditMonths > 0 && (
          <p className="mt-3 rounded-lg bg-white/10 p-3 text-sm">Switch credit: up to {formatPaise(q.creditValuePaise)} for {q.creditMonths} prepaid month(s), subject to invoice verification.</p>
        )}
        <p className="mk-on-dark-muted mt-3 text-xs">{GST_NOTICE}</p>
        <a href={waLink(quoteWhatsAppMessage(q))} className="mk-gold-btn dq-press mt-4 block rounded-lg px-4 py-3 text-center font-semibold">Get started on WhatsApp</a>
        <ul className="mk-on-dark-muted mt-4 list-disc space-y-1 pl-5 text-xs">{INCLUDED_IN_BASE.map((i) => <li key={i}>{i}</li>)}</ul>
      </aside>
    </div>
  );
}
