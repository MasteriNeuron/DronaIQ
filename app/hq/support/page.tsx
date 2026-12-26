import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader, Table, Td, inputCls, btnGhost } from "@/components/admin/ui";
import { ActionForm } from "@/components/admin/ActionForm";
import { requireHqPermission } from "@/lib/hq/server";
import { CATEGORY_LABEL, TICKET_STATUSES, isTicketStatus } from "@/lib/eklavya/config";
import { getStore } from "@/lib/eklavya/store";
import { setTicketStatusAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Support · Founder HQ", robots: { index: false, follow: false } };

const tone = (p: string) => (p === "urgent" ? "bad" : p === "high" ? "warn" : "neutral") as "bad" | "warn" | "neutral";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Tickets raised through Eklavya (DronaIQ's support assistant), newest first. */
export default async function HqSupport({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireHqPermission("hq:support.read");
  const sp = await searchParams;
  const status = isTicketStatus(sp.status) ? sp.status : undefined;
  const store = getStore();
  const tickets = store ? await store.listTickets(100, status).catch(() => []) : [];
  return (
    <>
      <PageHeader title="Support tickets" subtitle="Raised by visitors and schools through Eklavya. New tickets and live-chat requests also alert you on Telegram.">
        <Link href="/hq/support/schools" className="text-sm font-semibold text-adm-navy underline underline-offset-4">School tickets (from the staff console)</Link>
      </PageHeader>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/hq/support" className={`${btnGhost} ${!status ? "border-adm-navy" : ""}`}>All</Link>
        {TICKET_STATUSES.map((s) => <Link key={s} href={`/hq/support?status=${encodeURIComponent(s)}`} className={`${btnGhost} ${status === s ? "border-adm-navy" : ""}`}>{s}</Link>)}
      </nav>
      <Card>
        {tickets.length === 0 ? <Empty>No tickets{status ? ` with status ${status}` : ""} yet.</Empty> : (
          <Table head={["Ticket", "From", "About", "Subject", "Status"]}>
            {tickets.map((t) => (
              <tr key={t.id}>
                <Td><span className="font-mono text-xs font-semibold">{t.number}</span><div className="text-xs text-adm-mute">{when(t.createdAt)}</div><Badge tone={tone(t.priority)}>{t.priority}</Badge></Td>
                <Td><div className="font-medium">{t.name}</div>{t.school ? <div className="text-xs text-adm-mute">{t.school}</div> : null}<a className="text-xs text-blue-800 underline" href={`mailto:${t.email}?subject=${encodeURIComponent(`Re: ${t.number} ${t.subject}`)}`}>{t.email}</a><div className="text-xs text-adm-mute">{t.phone}</div></Td>
                <Td>{CATEGORY_LABEL[t.category] ?? t.category}</Td>
                <Td><div className="font-medium">{t.subject}</div><details className="mt-1 text-xs text-adm-mute"><summary className="cursor-pointer">Details and chat</summary><p className="mt-1 whitespace-pre-wrap text-adm-ink">{t.description}</p><ol className="mt-2 space-y-1">{t.transcript.slice(-8).map((m, i) => <li key={i}><strong>{m.role === "user" ? "Visitor" : "Eklavya"}:</strong> {m.text}</li>)}</ol></details></Td>
                <Td>
                  <ActionForm action={setTicketStatusAction} submitLabel="Save" resetOnSuccess={false} className="flex flex-col gap-2" buttonClassName={btnGhost}>
                    <input type="hidden" name="id" value={t.id} />
                    <label className="sr-only" htmlFor={`st-${t.id}`}>Status</label>
                    <select id={`st-${t.id}`} name="status" defaultValue={t.status} className={inputCls}>{TICKET_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                  </ActionForm>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
