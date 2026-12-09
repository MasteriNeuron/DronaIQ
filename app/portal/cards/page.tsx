import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CardsDesk, type DeskClass, type DeskTerm } from "@/components/cards/desk/CardsDesk";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { logoKeyFor } from "@/lib/modules/credentials/cards";
import { supabaseTenantStore } from "@/lib/tenant/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ID and admit cards | DronaIQ", robots: { index: false, follow: false } };

/** Office screen for issuing cards and adding photos. Only for credentials:manage; everyone else gets a 404. */
export default async function CardsPage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/cards")}`);
  if (!sessionCan(session, "credentials:manage")) notFound();
  const db = createAdminClient();
  const T = session.tenantId;
  const [cls, sec, terms] = await Promise.all([
    db.from("classes").select("id, name").eq("tenant_id", T).order("name"),
    db.from("sections").select("id, class_id, name").eq("tenant_id", T).order("name"),
    db.from("exam_terms").select("id, name").eq("tenant_id", T).order("starts_on", { ascending: false }).limit(20),
  ]);
  const classes: DeskClass[] = (cls.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, sections: (sec.data ?? []).filter((s) => s.class_id === c.id).map((s) => ({ id: s.id as string, name: s.name as string })) }));
  const termList: DeskTerm[] = (terms.data ?? []).map((t) => ({ id: t.id as string, name: t.name as string }));
  const tenant = await supabaseTenantStore.findTenantById(T);
  const hasLogo = !!tenant && !!logoKeyFor(T, tenant.brandConfig as Record<string, unknown>);
  return <CardsDesk classes={classes} terms={termList} hasLogo={hasLogo} />;
}
