import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { TransferCertificateTemplate } from "@/components/print";
import { loadPrintDocument } from "@/lib/print/load";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Print certificates | DronaIQ", robots: { index: false, follow: false } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Print-ready sheet for several issued certificates, one per A4 page. Each one goes through the same loader and permission check as a single
 * print: a certificate that is missing, revoked, not issued or another school's is simply left out, and if none remain the page is a 404.
 */
export default async function BulkPrintPage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const { ids } = await searchParams;
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/portal/principal/documents/print?ids=${ids ?? ""}`)}`);
  if (!sessionCan(session, "documents:admin")) notFound();
  const list = [...new Set((ids ?? "").split(",").map((s) => s.trim()).filter((s) => UUID.test(s)))].slice(0, 100);
  const docs = (await Promise.all(list.map((id) => loadPrintDocument("transfer-certificate", id, session)))).filter((d) => d?.type === "transfer-certificate");
  if (docs.length === 0) notFound();
  return (
    <div>
      {docs.map((d, i) => d && d.type === "transfer-certificate" ? <div key={i} className="print:break-after-page"><TransferCertificateTemplate data={d.data} /></div> : null)}
    </div>
  );
}
