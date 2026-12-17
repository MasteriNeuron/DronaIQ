import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, Empty, PageHeader, inputCls } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { CATEGORIES, CATEGORY_LABEL, STATUS_LABEL, createSchoolSupport, statusTone } from "@/lib/modules/school-support/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTicketAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Help from DronaIQ · School admin", robots: { index: false, follow: false } };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The school's helpdesk with the DronaIQ team: raise a ticket, follow the conversation. */
export default async function SupportPage() {
  const ctx = await requireAdmin("/admin/support", "support.use");
  const tickets = await createSchoolSupport(createAdminClient()).listForSchool(ctx.tenantId);
  const waiting = tickets.filter((t) => t.status === "waiting_on_school").length;
  return (
    <>
      <PageHeader title="Help from DronaIQ" subtitle={`${ctx.tenantName} · raise a ticket and the DronaIQ team replies here`} />
      {waiting ? <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">{waiting} ticket{waiting === 1 ? " is" : "s are"} waiting for your reply.</p> : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card title="Raise a ticket">
          <ActionForm action={createTicketAction} submitLabel="Send to DronaIQ" className="space-y-3">
            <label className="block text-sm font-medium text-adm-ink">What is it about?
              <select name="category" required defaultValue="" className={`${inputCls} mt-1`}>
                <option value="" disabled>Choose</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-adm-ink">Subject<input name="subject" required minLength={3} maxLength={160} className={`${inputCls} mt-1`} placeholder="Fee receipts show the wrong session" /></label>
            <label className="block text-sm font-medium text-adm-ink">Details
              <textarea name="body" required minLength={10} maxLength={5000} rows={6} className={`${inputCls} mt-1`} placeholder="What happened, on which page, and what you expected. Do not write passwords here." />
            </label>
            <fieldset className="text-sm"><legend className="mb-1 font-medium text-adm-ink">How urgent?</legend>
              <div className="flex flex-wrap gap-3">
                {([["low", "Can wait"], ["normal", "Normal"], ["high", "Soon"], ["urgent", "Blocking the school"]] as const).map(([v, l]) => (
                  <label key={v} className="inline-flex items-center gap-2"><input type="radio" name="priority" value={v} defaultChecked={v === "normal"} />{l}</label>
                ))}
              </div>
            </fieldset>
          </ActionForm>
        </Card>
        <Card title={`Your tickets (${tickets.length})`}>
          {tickets.length === 0 ? <Empty>No tickets yet. When something goes wrong, raise one here and the DronaIQ team replies on this page.</Empty> : (
            <ul className="divide-y divide-adm-line">
              {tickets.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/support/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 hover:bg-adm-canvas">
                    <span className="font-mono text-xs font-semibold text-adm-mute">{t.number}</span>
                    <span className="min-w-0 flex-1 font-medium text-adm-ink">{t.subject}</span>
                    <Badge tone={statusTone(t.status)}>{STATUS_LABEL[t.status]}</Badge>
                    <span className="w-full text-xs text-adm-mute sm:w-auto">{when(t.last_activity_at)}{t.last_side === "dronaiq" ? " · reply from DronaIQ" : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
