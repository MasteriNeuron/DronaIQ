import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, PageHeader, inputCls } from "@/components/admin/ui";
import { requireHqPermission } from "@/lib/hq/server";
import { CATEGORY_LABEL, STATUSES, STATUS_LABEL, createSchoolSupport, statusTone } from "@/lib/modules/school-support/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { hqReplyAction, hqStatusAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "School ticket · Founder HQ", robots: { index: false, follow: false } };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** One school ticket in Founder HQ: the conversation, a reply (with the status it leaves the ticket in), or a status change. */
export default async function HqSchoolTicket({ params }: { params: Promise<{ id: string }> }) {
  await requireHqPermission("hq:support.read");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = createAdminClient();
  const thread = await createSchoolSupport(db).threadForHq(id);
  if (!thread) notFound();
  const { ticket: t, messages } = thread;
  const { data: school } = await db.from("tenants").select("name, slug").eq("id", t.tenant_id).maybeSingle();
  return (
    <>
      <PageHeader title={t.subject} subtitle={`${t.number} · ${school?.name ?? "School"} · ${CATEGORY_LABEL[t.category as keyof typeof CATEGORY_LABEL] ?? t.category} · ${t.priority}`}>
        <Link href="/hq/support/schools" className="text-sm font-semibold text-adm-navy underline underline-offset-4">All school tickets</Link>
      </PageHeader>
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Badge tone={statusTone(t.status)}>{STATUS_LABEL[t.status]}</Badge>
          <ActionForm action={hqStatusAction} submitLabel="Set" resetOnSuccess={false} className="flex items-center gap-2">
            <input type="hidden" name="id" value={t.id} />
            <select name="status" defaultValue={t.status} aria-label="Status" className={`${inputCls} py-1.5`}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          </ActionForm>
        </div>
        <ol className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`max-w-[46rem] rounded-2xl border px-4 py-3 ${m.side === "dronaiq" ? "ml-auto border-adm-navy/20 bg-blue-50/60" : "border-adm-line bg-white"}`}>
              <p className="mb-1 text-xs font-semibold text-adm-mute">{m.side === "dronaiq" ? "DronaIQ team" : school?.name ?? "School"} · {when(m.created_at)}</p>
              <p className="whitespace-pre-wrap break-words text-sm text-adm-ink">{m.body}</p>
            </li>
          ))}
        </ol>
      </Card>
      <Card title="Reply to the school">
        <ActionForm action={hqReplyAction} submitLabel="Send reply" className="space-y-3">
          <input type="hidden" name="id" value={t.id} />
          <label className="sr-only" htmlFor="body">Reply</label>
          <textarea id="body" name="body" required maxLength={5000} rows={5} className={inputCls} />
          <label className="block text-sm font-medium text-adm-ink">Then mark it
            <select name="status" defaultValue="waiting_on_school" className={`${inputCls} mt-1 max-w-xs`}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          </label>
        </ActionForm>
      </Card>
    </>
  );
}
