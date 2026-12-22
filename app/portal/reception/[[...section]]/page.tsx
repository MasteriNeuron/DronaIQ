import type { Metadata } from "next";
import { renderReception } from "@/components/reception/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reception | DronaIQ", robots: { index: false, follow: false } };

export default async function Page({ params, searchParams }: { params: Promise<{ section?: string[] }>; searchParams: Promise<{ kind?: string }> }) {
  return renderReception((await params).section, (await searchParams).kind);
}
