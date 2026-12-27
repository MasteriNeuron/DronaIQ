import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/admin/ui";
import { OffboardingPanel } from "@/components/hq/OffboardingPanel";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Offboarding · Founder HQ", robots: { index: false, follow: false } };

/** M35: archive a school, hold it, export it and reinstate it. There is no erase button: nothing here deletes data. */
export default async function SchoolOffboarding({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireHqPermission("hq:schools.suspend");
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const db = createAdminClient();
  const [{ data: tenant }, offboarding, holds, requests, people] = await Promise.all([
    db.from("tenants").select("id, slug, name, status").eq("id", id.data).maybeSingle(),
    db.from("school_offboarding").select("state, reason, evidence, started_at").eq("tenant_id", id.data).is("closed_at", null).maybeSingle(),
    db.from("school_offboarding_holds").select("id, reason, reference, placed_by, placed_at").eq("tenant_id", id.data).is("released_at", null).order("placed_at"),
    db.from("school_offboarding_approvals").select("id, action, reason, requested_by, requested_at, decision, decided_by, used_at").eq("tenant_id", id.data).order("requested_at", { ascending: false }).limit(30),
    db.from("platform_admins").select("user_id, email"),
  ]);
  if (!tenant) notFound();
  // A read that failed must not look like "no legal hold" or "not offboarded".
  if (offboarding.error || holds.error || requests.error) throw new Error("offboarding records could not be read");
  const who = new Map((people.data ?? []).map((p) => [p.user_id, p.email]));
  const name = (u: string | null) => (u ? (who.get(u) ?? "former HQ member") : "");

  return (
    <>
      <PageHeader title={`Offboarding: ${tenant.name}`} subtitle="Archive first. Access is switched off and every record is kept. Export, reinstatement and erasure requests need a second HQ person." />
      <OffboardingPanel
        tenantId={tenant.id} slug={tenant.slug} status={tenant.status} offboarding={offboarding.data}
        holds={(holds.data ?? []).map((h) => ({ id: h.id, reason: h.reason, reference: h.reference, by: name(h.placed_by), mine: h.placed_by === me.id }))}
        requests={(requests.data ?? []).map((r) => ({ id: r.id, action: r.action, reason: r.reason, by: name(r.requested_by), mine: r.requested_by === me.id, decision: r.decision, decidedBy: name(r.decided_by), used: !!r.used_at }))}
      />
    </>
  );
}
