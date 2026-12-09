import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ComplaintsDesk } from "@/components/desk/ComplaintsDesk";

export const metadata: Metadata = { title: "Complaints desk fixture", robots: { index: false, follow: false } };

/** The complaints desk without a sign-in, for browser tests. A 404 unless DQ_UI_FIXTURES=1. */
export default async function Page() {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  return <ComplaintsDesk />;
}
