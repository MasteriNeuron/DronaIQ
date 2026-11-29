import type { ReactNode } from "react";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalShell } from "@/components/portal/PortalShell";
import type { ServerPortalSession } from "@/lib/portal/serverSession";
import { PRINCIPAL_NAV } from "./principalNav";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

/**
 * The frame shared by the principal workspace's sub-pages. The caller has already resolved the session on the server;
 * `allowed` is the permission decision, and a "no" renders the access-denied state inside the same frame.
 */
export function PrincipalPageShell({ session, title, allowed, deniedTitle, deniedMessage, children }: {
  session: ServerPortalSession; title: string; allowed: boolean; deniedTitle: string; deniedMessage: string; children: ReactNode;
}) {
  return (
    <PortalShell
      roleLabel={session.role.replace(/_/g, " ")} workspaceTitle={title} schoolName={session.schoolName} userLabel={session.email} navGroups={PRINCIPAL_NAV} homeHref="/portal/principal"
      headerSlot={<WorkspaceSwitcher activeWorkspace="principal" role={session.role} schoolName={session.schoolName} />}
      drawerSlot={<WorkspaceSwitcher activeWorkspace="principal" role={session.role} schoolName={session.schoolName} variant="panel" />}
    >
      {allowed ? children : <AccessDeniedState mode="forbidden" forbiddenTitle={deniedTitle} forbiddenDescription={deniedMessage} fallbackHref="/dashboard" />}
    </PortalShell>
  );
}
