import type { Metadata } from "next";
import { renderArea } from "@/components/inventory-procurement/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fixed assets | DronaIQ", description: "School stock, buying and fixed assets.", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  return renderArea("assets", (await params).section);
}
