import type { Metadata } from "next";
import { getAdminData } from "@/core/wiring";
import { LeadBoard, type LeadCard } from "@/components/admin/LeadBoard";
import { Empty, Locked, PageHeader, Card } from "@/components/admin/ui";
import { followUpLink } from "@/lib/admin/whatsappLink";
import { can } from "@/lib/admin/roles";
import { minutesSince } from "@/lib/admin/time";
import { requireAdmin } from "@/lib/admin/server";
import type { LeadStage } from "@/modules/admission-crm/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admissions CRM", robots: { index: false, follow: false } };
const ago = (iso: string) => { const d = Math.floor((minutesSince(iso) ?? 0) / 1440); return d <= 0 ? "today" : d === 1 ? "1 day ago" : `${d} days ago`; };

export default async function AdmissionsPage() {
  const ctx = await requireAdmin("/admin/admissions", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const leads = await getAdminData(ctx.tenantId).leads();
  const open = leads.filter((l) => l.stage !== "lost");
  const cards: LeadCard[] = open.map((l) => ({
    id: l.id, child: l.child_name, parent: l.parent_name, cls: l.class_applying, stage: l.stage, ageLabel: ago(l.created_at),
    visit: l.visit_at ? new Date(l.visit_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : null,
    wa: followUpLink({ phone: l.phone, parent: l.parent_name, child: l.child_name, cls: l.class_applying, school: ctx.tenantName, stage: l.stage as LeadStage }),
  }));
  return (
    <>
      <PageHeader title="Admissions" subtitle="Enquiries from your website land here automatically. Stages only move forward." />
      {cards.length === 0 ? <Card><Empty>No open enquiries yet. They appear the moment a parent submits the enquiry form on your school website.</Empty></Card>
        : <LeadBoard leads={cards} canWrite={can(ctx.role, "crm.write")} classes={[...new Set(open.map((l) => l.class_applying))].sort()} />}
      {leads.length - open.length > 0 ? <p className="mt-3 text-xs text-adm-mute">{leads.length - open.length} lost enquir{leads.length - open.length === 1 ? "y" : "ies"} hidden.</p> : null}
    </>
  );
}
