import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PassSheet } from "@/components/reception/PassSheet";
import type { PassData } from "@/components/reception/types";
import { ApiError } from "@/lib/api/errors";
import { receptionFor } from "@/lib/modules/reception/http";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Visitor badge | DronaIQ", robots: { index: false, follow: false } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The printable badge. The same campus and role checks as the API apply, because it reads through the same service. */
export default async function VisitorPassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/portal/print/visitor-pass/${id}`)}`);
  if (!sessionCan(session, "campus_ops:gate")) notFound();
  let data: PassData;
  try {
    data = (await receptionFor().visits.pass({ tenantId: session.tenantId, userId: session.userId, role: session.role }, id)) as unknown as PassData;
  } catch (e) {
    if (e instanceof ApiError) notFound();
    throw e;
  }
  return <PassSheet data={data} schoolName={session.schoolName} />;
}
