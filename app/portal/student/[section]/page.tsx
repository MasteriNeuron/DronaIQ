import type { Metadata } from "next";
import { renderFamily } from "@/components/family/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Student portal | DronaIQ", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ section: string }> }) {
  return renderFamily("student", (await params).section);
}
