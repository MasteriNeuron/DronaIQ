import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { GateScanner } from "@/components/gate/GateScanner";

export const metadata: Metadata = { title: "Gate fixture", robots: { index: false, follow: false } };

/** The gate screen without a sign-in, for browser tests. A 404 unless DQ_UI_FIXTURES=1. The scan API is faked by the test. */
export default async function Page() {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  return <GateScanner schoolName="Nalanda Public School" />;
}
