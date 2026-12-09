import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IdCardPair, MissingNotice, PrintToolbar } from "@/components/cards";
import { loadIdCards } from "@/lib/modules/credentials/cards";
import { isUuid, requireCardOffice } from "@/lib/modules/credentials/printAccess";
import raw from "@/components/cards/cards.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff ID card | DronaIQ", robots: { index: false, follow: false } };
const styles = raw as Record<string, string>;

export default async function StaffCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { db, tenant, origin, photo } = await requireCardOffice(`/portal/print/cards/staff/${id}`);
  const sheet = await loadIdCards(db, tenant, { kind: "staff", id }, origin, photo);
  if (!sheet.cards.length && !sheet.missing.length) notFound();
  return (
    <div className={styles.screenBg}>
      <PrintToolbar title="Staff ID card" hint="Print on PVC or card stock, 54 × 85.6 mm." />
      <MissingNotice missing={sheet.missing} what="card" />
      <main className={styles.single}>
        {sheet.cards[0] ? <IdCardPair data={sheet.cards[0]} /> : null}
      </main>
    </div>
  );
}
