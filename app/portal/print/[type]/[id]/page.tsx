import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FeeReceiptTemplate, ReportCardTemplate, StaffPayslipTemplate, TransferCertificateTemplate } from "@/components/print";
import { isPrintType, printHref } from "@/lib/print/documents";
import { loadPrintDocument } from "@/lib/print/load";
import { getServerPortalSession } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Print preview | DronaIQ", robots: { index: false, follow: false } };
type Props = { params: Promise<{ type: string; id: string }> };

/** Signed-in print preview. Unknown type, a document that is missing, not yours, not ready or in another school are all the same 404. */
export default async function PrintPreviewPage({ params }: Props) {
  const { type, id } = await params;
  if (!isPrintType(type)) notFound();
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(printHref(type, id))}`);
  const doc = await loadPrintDocument(type, id, session);
  if (!doc) notFound();
  switch (doc.type) {
    case "fee-receipt": return <FeeReceiptTemplate data={doc.data} />;
    case "report-card": return <ReportCardTemplate data={doc.data} />;
    case "transfer-certificate": return <TransferCertificateTemplate data={doc.data} />;
    case "payslip": return <StaffPayslipTemplate data={doc.data} />;
  }
}
