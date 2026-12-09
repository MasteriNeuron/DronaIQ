import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AlumniDesk } from "@/components/alumni/AlumniDesk";

export const metadata: Metadata = { title: "Alumni desk fixture", robots: { index: false, follow: false } };

/** The alumni office screen without a sign-in, for browser tests. A 404 unless DQ_UI_FIXTURES=1. */
export default async function Page() {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  return <AlumniDesk />;
}
