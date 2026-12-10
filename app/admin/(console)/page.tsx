import { canonicalOrigin } from "@/lib/seo/site";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminData } from "@/core/wiring";
import { Badge, Card, Empty, Notice, PageHeader, Stat } from "@/components/admin/ui";
import { formatRupees, istToday } from "@/lib/admin/format";
import { requireAdmin } from "@/lib/admin/server";
import { can } from "@/lib/admin/roles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "School Command Centre", robots: { index: false, follow: false } };
const BUCKETS: [string, string][] = [["not_due", "Not yet due"], ["d1_7", "1–7 days"], ["d8_30", "8–30 days"], ["d31_60", "31–60 days"], ["d60_plus", "60+ days"]];
const STAGES: [string, string][] = [["new_enquiry", "New"], ["whatsapp_qualified", "Qualified"], ["campus_visit", "Visit"], ["documents", "Documents"], ["enrolled", "Enrolled"]];

export default async function CommandCentre({ searchParams }: { searchParams: Promise<{ denied?: string; welcome?: string }> }) {
  const ctx = await requireAdmin("/admin");
  const sp = await searchParams;
  const denied = sp.denied;
  const live = canonicalOrigin({ slug: ctx.tenantSlug, customDomain: null }, process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
  const data = getAdminData(ctx.tenantId);
  const today = istToday();
  const wantsPulse = can(ctx.role, "pulse.view");
  const [pulse, attendance] = await Promise.all([wantsPulse ? data.pulse(today) : Promise.resolve(null), data.attendance()]);

  return (
    <>
      <PageHeader title="Command Centre" subtitle={`${ctx.tenantName} · exceptions first, as of ${today}`} />
      {sp.welcome === "1" ? (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-adm-gold bg-amber-50 px-4 py-3 text-sm text-adm-navy">
          <span className="font-medium">Your school website is live and your 14-day free trial has started.</span>
          <a href={live} rel="noopener" className="ml-auto rounded-lg bg-adm-navy px-4 py-2 font-medium text-white">View Your Live Website</a>
        </div>
      ) : null}
      {denied ? <Notice tone="warn">Your role does not include that area.</Notice> : null}

      {!wantsPulse ? (
        <AttendanceCard rows={attendance} />
      ) : !pulse ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Principal Pulse"><Empty>Principal Pulse is available in the Marketplace. It turns fees, attendance, documents and admissions into a five-line daily digest.</Empty></Card>
          <AttendanceCard rows={attendance} />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-6">
          <Card title="Today's Pulse digest" className="lg:col-span-6" action={<Badge tone="gold">Live preview</Badge>}>
            <ol className="space-y-1.5 text-sm" data-testid="pulse-digest">
              {pulse.lines.map((l, i) => <li key={i} className="flex gap-2"><span className="mt-0.5 text-adm-gold" aria-hidden>●</span><span>{l}</span></li>)}
            </ol>
            <p className="mt-3 text-xs text-adm-mute">This is exactly what is sent to the principal each morning on WhatsApp.</p>
          </Card>

          <Card title="Fees today" className="lg:col-span-3">
            {(() => {
              const f = pulse.snapshot.fees, collected = Number(f.collected_paise), target = f.target_paise == null ? null : Number(f.target_paise);
              const pct = target && target > 0 ? Math.min(100, Math.round((collected * 100) / target)) : null;
              return (
                <>
                  <Stat label="Collected" value={formatRupees(collected)} hint={target ? `of ${formatRupees(target)} target` : "No daily target set"} />
                  {pct !== null ? <progress className="mt-3 block h-2 w-full overflow-hidden rounded-full accent-adm-gold [&::-moz-progress-bar]:bg-adm-gold [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:bg-adm-gold" value={pct} max={100} aria-label="Collection vs target" /> : null}
                  <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
                    {BUCKETS.map(([k, label]) => { const b = f.aging?.[k]; return (
                      <li key={k} className="flex items-baseline justify-between gap-2 border-b border-adm-line pb-1"><span className="text-adm-mute">{label}</span><span className={`tabular-nums ${k.startsWith("d3") || k === "d60_plus" ? "font-semibold text-red-700" : ""}`}>{b ? formatRupees(b.balance_paise) : "–"}</span></li>
                    ); })}
                  </ul>
                  {can(ctx.role, "fees.view") ? <Link href="/dashboard/fees?filter=overdue" className="mt-3 inline-block text-sm font-medium text-adm-navy underline decoration-adm-gold underline-offset-4">Review overdue invoices</Link> : null}
                </>
              );
            })()}
          </Card>

          <AttendanceCard rows={attendance} className="lg:col-span-3" />

          <Card title="Documents & compliance" className="lg:col-span-3" tone={pulse.snapshot.documents.expired > 0 || pulse.snapshot.documents.open_breaches > 0 ? "alert" : "default"}>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Expired" value={Number(pulse.snapshot.documents.expired)} tone={Number(pulse.snapshot.documents.expired) > 0 ? "bad" : "ok"} />
              <Stat label="Expiring ≤60d" value={Number(pulse.snapshot.documents.expiring)} tone={Number(pulse.snapshot.documents.expiring) > 0 ? "warn" : "ok"} />
              <Stat label="Open breaches" value={Number(pulse.snapshot.documents.open_breaches)} tone={Number(pulse.snapshot.documents.open_breaches) > 0 ? "bad" : "ok"} />
            </div>
            {pulse.snapshot.documents.next?.length ? (
              <ul className="mt-3 space-y-1 text-sm">{pulse.snapshot.documents.next.map((d, i) => <li key={i} className="flex justify-between gap-2"><span>{d.label}</span><Badge tone={d.days_left < 0 ? "bad" : d.days_left <= 7 ? "bad" : d.days_left <= 30 ? "warn" : "gold"}>{d.days_left < 0 ? `expired ${-d.days_left}d ago` : `${d.days_left}d left`}</Badge></li>)}</ul>
            ) : null}
            {pulse.transport && pulse.transport.noncompliant > 0 ? <p className="mt-3 text-sm text-amber-800">{pulse.transport.noncompliant} of {pulse.transport.total} school bus{pulse.transport.total === 1 ? "" : "es"} not fully compliant. <Link className="underline" href="/dashboard/integrations#transport">Open transport file</Link></p> : null}
          </Card>

          <Card title="Admission pipeline" className="lg:col-span-3">
            <div className="mb-3 text-sm text-adm-mute"><b className="text-adm-ink">{Number(pulse.snapshot.admissions.new_today)}</b> new enquir{Number(pulse.snapshot.admissions.new_today) === 1 ? "y" : "ies"} today</div>
            <div className="grid grid-cols-5 gap-2 text-center">
              {STAGES.map(([k, label]) => <div key={k} className="rounded-lg bg-adm-canvas px-1 py-2"><div className="text-lg font-semibold tabular-nums text-adm-navy">{Number(pulse.snapshot.admissions.funnel?.[k] ?? 0)}</div><div className="text-[11px] text-adm-mute">{label}</div></div>)}
            </div>
            {can(ctx.role, "crm.view") ? <Link href="/dashboard/admissions" className="mt-3 inline-block text-sm font-medium text-adm-navy underline decoration-adm-gold underline-offset-4">Open pipeline</Link> : null}
          </Card>
        </div>
      )}
    </>
  );
}

function AttendanceCard({ rows, className = "" }: { rows: { student_id: string; full_name: string; class_label: string; section: string | null; absent_days: number }[]; className?: string }) {
  return (
    <Card title="Attendance exceptions" className={className} tone={rows.length > 0 ? "alert" : "default"}>
      {rows.length === 0 ? <Empty>No student has been absent 3+ days in the last week.</Empty> : (
        <ul className="divide-y divide-adm-line text-sm">
          {rows.slice(0, 8).map((r) => <li key={r.student_id} className="flex items-center justify-between gap-2 py-2"><span>{r.full_name} <span className="text-adm-mute">· {r.class_label}{r.section ? `-${r.section}` : ""}</span></span><Badge tone="warn">{r.absent_days} days absent</Badge></li>)}
        </ul>
      )}
      {rows.length > 8 ? <p className="mt-2 text-xs text-adm-mute">+ {rows.length - 8} more</p> : null}
    </Card>
  );
}
