import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IdCardBatch, MissingNotice, PrintToolbar } from "@/components/cards";
import { loadIdCards } from "@/lib/modules/credentials/cards";
import { isUuid, requireCardOffice } from "@/lib/modules/credentials/printAccess";
import raw from "@/components/cards/cards.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Class ID cards | DronaIQ", robots: { index: false, follow: false } };
const styles = raw as Record<string, string>;

/** A whole class, or one section with ?section=<id>. */
export default async function ClassBatchPage({ params, searchParams }: { params: Promise<{ classId: string }>; searchParams: Promise<{ section?: string }> }) {
  const { classId } = await params;
  const { section } = await searchParams;
  if (!isUuid(classId) || (section !== undefined && !isUuid(section))) notFound();
  const { db, tenant, origin, photo } = await requireCardOffice(`/portal/print/cards/class/${classId}${section ? `?section=${section}` : ""}`);
  const sheet = await loadIdCards(db, tenant, { kind: "section", classId, sectionId: section ?? null }, origin, photo);
  if (!sheet.cards.length && !sheet.missing.length) notFound();
  return (
    <div className={styles.screenBg}>
      <PrintToolbar title={`Student ID cards (${sheet.cards.length})`} hint="A4, 9 cards per page with crop marks. For double-sided printing, flip on the long edge." />
      <MissingNotice missing={sheet.missing} what="card" />
      {sheet.cards.length ? <IdCardBatch cards={sheet.cards} /> : null}
    </div>
  );
}
