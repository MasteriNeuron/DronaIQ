import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AdmitCard, IdCardBatch, IdCardPair } from "@/components/cards";
import raw from "@/components/cards/cards.module.css";
import { SAMPLE_BRAND, sampleAdmitCard, sampleIdCard } from "@/components/cards/samples";

const styles = raw as Record<string, string>;
export const metadata: Metadata = { title: "Card fixtures", robots: { index: false, follow: false } };

/** Sample ID and admit cards for design review and screenshots. A 404 unless DQ_UI_FIXTURES=1. ?brand=green shows a second school's colours. */
export default async function Page({ searchParams }: { searchParams: Promise<{ brand?: string; seat?: string; batch?: string }> }) {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  const q = await searchParams;
  const brand = q.brand === "green" ? { ...SAMPLE_BRAND, schoolName: "Green Valley School", theme: "evergreen-heritage" as const } : SAMPLE_BRAND;
  const id = sampleIdCard(brand);
  if (q.batch) return <IdCardBatch cards={Array.from({ length: 11 }, (_, i) => ({ ...id, name: `Student ${i + 1}`, cardNo: `S${String(i + 1).padStart(7, "0")}X` }))} />;
  return (
    <main className={styles.devWrap}>
      <IdCardPair data={id} />
      <AdmitCard data={sampleAdmitCard(brand, q.seat !== "0")} />
    </main>
  );
}
