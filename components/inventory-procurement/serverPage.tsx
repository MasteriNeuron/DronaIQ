import { notFound, redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { ModuleScreen } from "./ModuleScreen";
import { AREA_BASE, AREA_TITLE, SLUGS, type Area } from "./nav";
import type { Caps } from "./types";

/**
 * Shared server entry for the three areas. The buttons shown follow the same permissions the API enforces,
 * and the database enforces the two-person rules again, so hiding a button here is a courtesy, not the control.
 */
export async function renderArea(area: Area, section: string[] | undefined) {
  const slug = (section ?? []).join("/");
  if ((section?.length ?? 0) > 1 || !SLUGS(area).includes(slug)) notFound();
  const session = await getServerPortalSession();
  const path = slug ? `${AREA_BASE[area]}/${slug}` : AREA_BASE[area];
  if (!session) redirect(`/login?next=${path}`);
  const can = (p: Parameters<typeof sessionCan>[1]) => sessionCan(session, p);
  const indent = can("procurement:indent_create"), poApprove = can("procurement:po_approve"), invoiceMatch = can("procurement:invoice_match"), grn = can("procurement:grn_record");
  const caps: Caps = {
    userId: session.userId, role: session.role,
    invRead: can("campus_ops:read"), invWrite: can("campus_ops:write"), invApprove: can("campus_ops:approve"),
    indent, poApprove, poCreate: indent || poApprove || invoiceMatch, grn, invoiceMatch, payRelease: can("procurement:payment_release"),
    office: ["super_admin", "principal", "accountant", "admin_staff"].includes(session.role),
  };
  const allowed = caps.invRead || indent || poApprove || invoiceMatch || grn;
  return (
    <PrincipalPageShell session={session} title={AREA_TITLE[area]} allowed={allowed} deniedTitle="School office access required"
      deniedMessage="Inventory, procurement and assets need a Principal, Super Admin, Accountant, Admin Staff or Store account for this school.">
      <ModuleScreen area={area} slug={slug} caps={caps} />
    </PrincipalPageShell>
  );
}
