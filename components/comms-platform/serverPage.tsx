import { notFound, redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { ModuleScreen } from "./ModuleScreen";
import { BASE, SLUGS } from "./nav";
import type { Caps } from "./types";

/**
 * Server entry. The buttons shown follow the same permissions the API enforces, and the database enforces the
 * two-person rules again, so hiding a button here is a courtesy, not the control.
 */
export async function renderMessageCentre(section: string[] | undefined) {
  const slug = (section ?? []).join("/");
  if ((section?.length ?? 0) > 1 || !SLUGS.includes(slug)) notFound();
  const session = await getServerPortalSession();
  const path = slug ? `${BASE}/${slug}` : BASE;
  if (!session) redirect(`/login?next=${path}`);
  const can = (p: Parameters<typeof sessionCan>[1]) => sessionCan(session, p);
  const caps: Caps = { userId: session.userId, role: session.role, manage: can("comms:manage"), emergency: can("comms:emergency"), emergencyApprove: can("comms:emergency_approve"), notificationsRead: can("notifications:read") };
  const allowed = caps.manage || caps.emergency;
  return (
    <PrincipalPageShell session={session} title="Message centre" allowed={allowed} deniedTitle="School office access required"
      deniedMessage="The message centre needs a Principal, Super Admin or Admin Staff account for this school.">
      <ModuleScreen slug={slug} caps={caps} />
    </PrincipalPageShell>
  );
}
