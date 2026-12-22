import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, PageHeader, btnGhost, inputCls } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { CATEGORY_LABEL, STATUS_LABEL, createSchoolSupport, statusTone } from "@/lib/modules/school-support/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { closeTicketAction, replyAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ticket · Help from DronaIQ", robots: { index: false, follow: false } };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** One ticket: the conversation with the DronaIQ team, and a reply box. Only tickets of the signed-in school. */
export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireAdmin("/admin/support", "support.use");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const thread = await createSchoolSupport(createAdminClient()).threadForSchool(ctx.tenantId, id);
  if (!thread) notFound();
  const { ticket: t, messages } = thread;
  return (
    <>
      <PageHeader title={t.subject} subtitle={`${t.number} · ${CATEGORY_LABEL[t.category as keyof typeof CATEGORY_LABEL] ?? t.category}`}>
        <Link href="/admin/support" className="text-sm font-semibold text-adm-navy underline underline-offset-4">All tickets</Link>
      </PageHeader>
      <Card>
        <div className="mb-4 flex items-center gap-2"><Badge tone={statusTone(t.status)}>{STATUS_LABEL[t.status]}</Badge></div>
        <ol className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`max-w-[46rem] rounded-2xl border px-4 py-3 ${m.side === "dronaiq" ? "border-adm-navy/20 bg-blue-50/60" : "ml-auto border-adm-line bg-white"}`}>
              <p className="mb-1 text-xs font-semibold text-adm-mute">{m.side === "dronaiq" ? "DronaIQ team" : m.author_id === ctx.userId ? "You" : "Your school"} · {when(m.created_at)}</p>
              <p className="whitespace-pre-wrap break-words text-sm text-adm-ink">{m.body}</p>
            </li>
          ))}
        </ol>
      </Card>
      {t.status === "closed" ? <Card><p className="text-sm text-adm-mute">This ticket is closed. Raise a new one if you need more help.</p></Card> : (
        <Card title="Reply">
          <ActionForm action={replyAction} submitLabel="Send reply" className="space-y-3">
            <input type="hidden" name="id" value={t.id} />
            <label className="sr-only" htmlFor="reply">Your reply</label>
            <textarea id="reply" name="body" required maxLength={5000} rows={4} className={inputCls} placeholder="Write your reply. Do not write passwords here." />
          </ActionForm>
          <div className="mt-3 border-t border-adm-line pt-3">
            <ActionForm action={closeTicketAction} submitLabel="Close this ticket" resetOnSuccess={false} buttonClassName={btnGhost}><input type="hidden" name="id" value={t.id} /></ActionForm>
          </div>
        </Card>
      )}
    </>
  );
}
