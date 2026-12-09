import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ComplaintsDesk } from "@/components/desk/ComplaintsDesk";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback and complaints | DronaIQ", robots: { index: false, follow: false } };

/** Office desk. Only for desk:manage; everyone else gets a 404. What each person may read is decided by the API. */
export default async function DeskPage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/desk")}`);
  if (!sessionCan(session, "desk:manage")) notFound();
  return <ComplaintsDesk />;
}
