import type { Metadata } from "next";
import { renderLibrary } from "@/components/library/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Library | DronaIQ", description: "Catalogue, circulation, fines and acquisitions.", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  return renderLibrary((await params).section);
}
