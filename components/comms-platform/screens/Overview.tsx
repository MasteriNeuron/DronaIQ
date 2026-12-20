"use client";

import { api } from "../api";
import { Banner, Panel, EmptyNote, useResource, when } from "../kit";
import { labelFor, pct, reasonText } from "@/lib/modules/comms/platform/ui-logic";
import { formatRupees } from "@/lib/modules/comms/platform/render";
import type { Analytics } from "../types";

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#64748B]">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-[#14283F]">{value}</p>{hint ? <p className="mt-0.5 text-xs text-[#64748B]">{hint}</p> : null}</div>
);

export function OverviewScreen() {
  const r = useResource((signal) => api.analytics({}, { signal }), []);
  const a: Analytics | null = r.data;
  const channels = a ? Object.entries(a.by_channel) : [];
  const tot = channels.reduce((s, [, m]) => ({ total: s.total + m.total, delivered: s.delivered + m.delivered, failed: s.failed + m.failed + m.dead_letter, suppressed: s.suppressed + m.suppressed, queued: s.queued + m.queued }), { total: 0, delivered: 0, failed: 0, suppressed: 0, queued: 0 });
  return (
    <>
      {r.error ? <Banner tone="error">{r.error} <button type="button" className="underline" onClick={r.reload}>Try again</button></Banner> : null}
      {a && a.critical_undelivered.count > 0 ? <Banner tone="error">{a.critical_undelivered.count} critical message(s) have gone unconfirmed for more than 15 minutes. The oldest has waited {a.critical_undelivered.oldest_minutes} minutes. Open Delivery history and filter by Critical.</Banner> : null}
      {a?.confirmation_stale ? <Banner tone="warning">Messages are leaving the school but no provider has confirmed delivery for over 24 hours. Delivery numbers below may be understated.</Banner> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-busy={r.loading}>
        <Stat label="Messages (30 days)" value={String(tot.total)} />
        <Stat label="Delivered" value={String(tot.delivered)} hint={a ? `Confirmed ${when(a.latest_provider_confirmation_at)}` : undefined} />
        <Stat label="Waiting" value={String(tot.queued)} hint="Queued or scheduled" />
        <Stat label="Failed" value={String(tot.failed)} hint="Retries used up, or refused by the provider" />
        <Stat label="Held back" value={String(tot.suppressed)} hint="Consent, quiet hours, limits" />
      </div>
      <Panel title="By channel" description="Delivery counts, success rate and what each channel cost. Push is accepted by the browser's service and cannot be confirmed as delivered.">
        {channels.length === 0 ? <EmptyNote>No messages in the last 30 days.</EmptyNote> : (
          <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="sr-only">Messages by channel</caption>
            <thead className="border-b border-[#E2E8F0] text-xs uppercase tracking-wide text-[#64748B]"><tr>{["Channel", "Total", "Waiting", "Sent", "Delivered", "Read", "Failed", "Held back", "Success", "Cost"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-[#EEF2F6] tabular-nums">{channels.map(([ch, m]) => (
              <tr key={ch}><th scope="row" className="px-3 py-2 font-medium text-[#14283F]">{labelFor(ch)}</th><td className="px-3 py-2">{m.total}</td><td className="px-3 py-2">{m.queued}</td><td className="px-3 py-2">{m.sent_unconfirmed}</td><td className="px-3 py-2">{m.delivered}</td><td className="px-3 py-2">{m.read}</td>
                <td className="px-3 py-2">{m.failed + m.dead_letter}</td><td className="px-3 py-2">{m.suppressed}</td><td className="px-3 py-2">{m.success_rate === null ? "—" : pct(m.success_rate, 1)}</td><td className="px-3 py-2">{formatRupees(m.cost_paise)}</td></tr>
            ))}</tbody></table></div>
        )}
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Why messages failed" description="The provider's reason, most common first.">
          {a && a.failure_reasons.length > 0 ? <ul className="divide-y divide-[#EEF2F6] text-sm">{a.failure_reasons.map((f) => <li key={f.error} className="flex justify-between py-2"><span>{labelFor(f.error)}</span><span className="tabular-nums">{f.count}</span></li>)}</ul> : <EmptyNote>No failures.</EmptyNote>}
        </Panel>
        <Panel title="Why messages were held back" description="Held back on purpose: the person's consent, quiet hours, or a limit.">
          {a && a.suppression_reasons.length > 0 ? <ul className="divide-y divide-[#EEF2F6] text-sm">{a.suppression_reasons.map((f) => <li key={f.reason} className="flex justify-between gap-3 py-2"><span>{reasonText(f.reason)}</span><span className="tabular-nums">{f.count}</span></li>)}</ul> : <EmptyNote>Nothing held back.</EmptyNote>}
        </Panel>
      </div>
      <Panel title="Guardians" description="How many guardian messages arrived and were opened.">
        {a ? <p className="text-sm text-[#14283F]">{a.guardian_engagement.delivered} delivered, {a.guardian_engagement.read} read ({pct(a.guardian_engagement.read, a.guardian_engagement.delivered)}). Critical: {a.guardian_engagement.critical_delivered} delivered, {a.guardian_engagement.critical_acknowledged} acknowledged.</p> : <EmptyNote>Loading…</EmptyNote>}
      </Panel>
    </>
  );
}
