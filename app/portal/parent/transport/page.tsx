import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { ParentTransportTracker } from "@/components/transport-ui/ParentTransportTracker";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "School Transport | DronaIQ",
  description: "View your linked children's transport assignments and boarding updates.",
  robots: { index: false, follow: false },
};

export default async function ParentTransportPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/transport");
  if (session.role !== "parent" || !sessionCan(session, "transport:parent_read")) {
    return (
      <AccessDeniedState
        mode="forbidden"
        forbiddenTitle="Parent account required"
        forbiddenDescription="Transport details are available only to a parent linked to a child at this school."
        fallbackHref="/dashboard"
      />
    );
  }
  return <ParentTransportTracker tenantId={session.tenantId} schoolName={session.schoolName} />;
}
