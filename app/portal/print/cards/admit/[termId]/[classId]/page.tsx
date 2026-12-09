import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdmitCard, MissingNotice, PrintToolbar } from "@/components/cards";
import { loadAdmitCards } from "@/lib/modules/credentials/cards";
import { isUuid, requireCardOffice } from "@/lib/modules/credentials/printAccess";
import raw from "@/components/cards/cards.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admit cards | DronaIQ", robots: { index: false, follow: false } };
const styles = raw as Record<string, string>;

/** Admit cards for one exam term and class (?section=<id> for one section, ?student=<id> for one student). Uses DronaIQ's own exam module. */
export default async function AdmitCardsPage({ params, searchParams }: { params: Promise<{ termId: string; classId: string }>; searchParams: Promise<{ section?: string; student?: string }> }) {
  const { termId, classId } = await params;
  const { section, student } = await searchParams;
  if (!isUuid(termId) || !isUuid(classId) || (section !== undefined && !isUuid(section)) || (student !== undefined && !isUuid(student))) notFound();
  const qs = [section ? `section=${section}` : "", student ? `student=${student}` : ""].filter(Boolean).join("&");
  const { db, tenant, origin, photo } = await requireCardOffice(`/portal/print/cards/admit/${termId}/${classId}${qs ? `?${qs}` : ""}`);
  const sheet = await loadAdmitCards(db, tenant, { examTermId: termId, classId, sectionId: section ?? null, studentId: student ?? null }, origin, photo);
  if (!sheet) notFound();
  return (
    <div className={styles.screenBg}>
      <PrintToolbar title={`Admit cards (${sheet.cards.length})`} hint="A5, one per page. Print on A4 and cut, or on A5 stock." />
      <MissingNotice missing={sheet.missing} what="admit card" />
      <main className={styles.admitList}>
        {sheet.cards.map((c) => <AdmitCard key={c.admissionNo} data={c} />)}
      </main>
    </div>
  );
}
