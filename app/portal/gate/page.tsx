import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { GateScanner } from "@/components/gate/GateScanner";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gate scan | DronaIQ", robots: { index: false, follow: false } };

/** Full-screen gate screen for whoever holds credentials:scan (office, principal, teachers on gate duty). Everyone else gets a 404. */
export default async function GatePage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/gate")}`);
  if (!sessionCan(session, "credentials:scan")) notFound();
  return <GateScanner schoolName={session.schoolName} />;
}
