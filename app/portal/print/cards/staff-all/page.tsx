import type { Metadata } from "next";
import { IdCardBatch, MissingNotice, PrintToolbar } from "@/components/cards";
import { loadIdCards } from "@/lib/modules/credentials/cards";
import { requireCardOffice } from "@/lib/modules/credentials/printAccess";
import raw from "@/components/cards/cards.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff ID cards | DronaIQ", robots: { index: false, follow: false } };
const styles = raw as Record<string, string>;

export default async function StaffBatchPage() {
  const { db, tenant, origin, photo } = await requireCardOffice("/portal/print/cards/staff-all");
  const sheet = await loadIdCards(db, tenant, { kind: "all-staff" }, origin, photo);
  return (
    <div className={styles.screenBg}>
      <PrintToolbar title={`Staff ID cards (${sheet.cards.length})`} hint="A4, 9 cards per page with crop marks. For double-sided printing, flip on the long edge." />
      <MissingNotice missing={sheet.missing} what="card" />
      {sheet.cards.length ? <IdCardBatch cards={sheet.cards} /> : <p className={styles.notice}>No staff card has been issued yet.</p>}
    </div>
  );
}
