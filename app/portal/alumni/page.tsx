import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AlumniDesk } from "@/components/alumni/AlumniDesk";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Alumni | DronaIQ", robots: { index: false, follow: false } };

/** Office screen to confirm alumni sign-ups. Only for alumni:manage; everyone else gets a 404. */
export default async function AlumniPortalPage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/alumni")}`);
  if (!sessionCan(session, "alumni:manage")) notFound();
  return <AlumniDesk />;
}
