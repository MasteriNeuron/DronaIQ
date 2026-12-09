import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IdCardPair, MissingNotice, PrintToolbar } from "@/components/cards";
import { loadIdCards } from "@/lib/modules/credentials/cards";
import { isUuid, requireCardOffice } from "@/lib/modules/credentials/printAccess";
import raw from "@/components/cards/cards.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Student ID card | DronaIQ", robots: { index: false, follow: false } };
const styles = raw as Record<string, string>;

export default async function StudentCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { db, tenant, origin, photo } = await requireCardOffice(`/portal/print/cards/student/${id}`);
  const sheet = await loadIdCards(db, tenant, { kind: "student", id }, origin, photo);
  if (!sheet.cards.length && !sheet.missing.length) notFound();
  return (
    <div className={styles.screenBg}>
      <PrintToolbar title="Student ID card" hint="Print on PVC or card stock, 54 × 85.6 mm. Fronts and backs print on separate pages." />
      <MissingNotice missing={sheet.missing} what="card" />
      <main className={styles.single}>
        {sheet.cards[0] ? <IdCardPair data={sheet.cards[0]} /> : null}
      </main>
    </div>
  );
}
