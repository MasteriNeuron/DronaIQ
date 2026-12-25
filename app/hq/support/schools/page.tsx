import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader, btnGhost } from "@/components/admin/ui";
import { requireHqPermission } from "@/lib/hq/server";
import { CATEGORY_LABEL, STATUSES, STATUS_LABEL, createSchoolSupport, statusTone, type Status } from "@/lib/modules/school-support/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "School tickets · Founder HQ", robots: { index: false, follow: false } };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const prio = (p: string) => (p === "urgent" ? "bad" : p === "high" ? "warn" : "neutral") as "bad" | "warn" | "neutral";

/** Tickets raised by schools from their console ("Help from DronaIQ"), latest activity first. */
export default async function HqSchoolTickets({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireHqPermission("hq:support.read");
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as Status) : undefined;
  const tickets = await createSchoolSupport(createAdminClient()).listAll(status);
  return (
    <>
      <PageHeader title="School tickets" subtitle="Raised by schools from their staff console. Visitor tickets from Eklavya are under Support." >
        <Link href="/hq/support" className="text-sm font-semibold text-adm-navy underline underline-offset-4">Eklavya tickets</Link>
      </PageHeader>
      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/hq/support/schools" className={`${btnGhost} ${!status ? "border-adm-navy" : ""}`}>All</Link>
        {STATUSES.map((s) => <Link key={s} href={`/hq/support/schools?status=${s}`} className={`${btnGhost} ${status === s ? "border-adm-navy" : ""}`}>{STATUS_LABEL[s]}</Link>)}
      </nav>
      <Card>
        {tickets.length === 0 ? <Empty>No school tickets{status ? ` with this status` : ""}.</Empty> : (
          <ul className="divide-y divide-adm-line">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/hq/support/schools/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 hover:bg-adm-canvas">
                  <span className="font-mono text-xs font-semibold text-adm-mute">{t.number}</span>
                  <span className="font-medium text-adm-navy">{t.school}</span>
                  <span className="min-w-0 flex-1 text-adm-ink">{t.subject}</span>
                  <Badge tone={prio(t.priority)}>{t.priority}</Badge>
                  <Badge tone={statusTone(t.status)}>{STATUS_LABEL[t.status]}</Badge>
                  <span className="w-full text-xs text-adm-mute sm:w-auto">{CATEGORY_LABEL[t.category as keyof typeof CATEGORY_LABEL] ?? t.category} · {when(t.last_activity_at)}{t.last_side === "school" ? " · school wrote last" : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
