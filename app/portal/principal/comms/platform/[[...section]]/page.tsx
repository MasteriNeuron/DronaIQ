import type { Metadata } from "next";
import { renderMessageCentre } from "@/components/comms-platform/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Message centre | DronaIQ", description: "Delivery, templates, scheduled messages and emergency alerts.", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  return renderMessageCentre((await params).section);
}
