import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ParentWardSummary } from "@/components/parent-fees/types";
import { call, type Rpc } from "@/lib/db/rpc";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { ParentFeesClient } from "./ParentFeesClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fees & Payments | DronaIQ", description: "Itemized fee dues, secure online payment and receipts.", robots: { index: false, follow: false } };

type Child = { id: string; full_name?: string; admission_no?: string; class_label?: string };

/** A parent's own children only: the list comes from the verified guardian links, never from the URL. */
export default async function ParentFeesPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/fees");
  if (session.role !== "parent" || !sessionCan(session, "payments:pay_own_children")) {
    return <AccessDeniedState mode="forbidden" forbiddenTitle="Parent account required" forbiddenDescription="Fee payments in this workspace are for parents and guardians linked to a child at the school." fallbackHref="/dashboard" />;
  }
  const db = createAdminClient();
  const kids = await call<Child[]>(db as unknown as Rpc, "sis_children_for_user", { p_tenant_id: session.tenantId, p_user_id: session.userId });
  const wards: ParentWardSummary[] = kids.map((k) => ({ studentId: k.id, studentName: k.full_name ?? "Student", admissionNo: k.admission_no ?? null, className: k.class_label ?? null }));
  const sess = (await db.from("academic_sessions").select("name").eq("tenant_id", session.tenantId).eq("is_active", true).maybeSingle()).data as { name?: string } | null;
  return <ParentFeesClient schoolName={session.schoolName} email={session.email} role={session.role} academicSession={sess?.name ?? null} wards={wards} />;
}
