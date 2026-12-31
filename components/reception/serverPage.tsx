import { notFound, redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalShell } from "@/components/portal/PortalShell";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { TEACHER_NAV } from "@/components/portal-nav/teacherNav";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { ReceptionClient } from "./ReceptionClient";
import { canSee, isDeskRole, isReceptionSection } from "./sections";

const TITLE: Record<string, string> = {
  dashboard: "Reception desk", register: "Register a visitor", visitors: "Visitor history", appointments: "Appointments", approvals: "Approvals", pickup: "Student pickup",
  emergency: "Emergency list", analytics: "Visitor analytics", restrictions: "Restricted visitors", audit: "Reception audit", "my-visitors": "My visitors",
};

/** Reception pages. The role is checked here; campus, child, guardian and host are decided by the server on every API call. */
export async function renderReception(parts: string[] | undefined, kind?: string) {
  const section = parts && parts.length ? parts[0]! : "dashboard";
  if ((parts?.length ?? 0) > 1 || !isReceptionSection(section)) notFound();
  const session = await getServerPortalSession();
  const path = section === "dashboard" ? "/portal/reception" : `/portal/reception/${section}`;
  if (!session) redirect(`/login?next=${encodeURIComponent(path)}`);
  const desk = isDeskRole(session.role) && sessionCan(session, "campus_ops:gate");
  const host = !desk && sessionCan(session, "campus_ops:self_service");
  const allowed = (desk && canSee(session.role, section)) || (host && section === "my-visitors") || (host && section === "dashboard");
  const effective = host ? "my-visitors" : section;
  const nav = session.role === "teacher" ? TEACHER_NAV : PRINCIPAL_NAV;
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle={TITLE[effective] ?? "Reception"} schoolName={session.schoolName} userLabel={session.email} navGroups={nav} homeHref={session.role === "teacher" ? "/portal/teacher" : "/portal/principal"}>
      {allowed ? <ReceptionClient section={isReceptionSection(effective) ? effective : "dashboard"} role={session.role} initialKind={kind} />
        : <AccessDeniedState mode="forbidden" forbiddenTitle="Reception access needed" forbiddenDescription="This page is for the reception desk and the school office." fallbackHref="/dashboard" />}
    </PortalShell>
  );
}
