import type { Metadata } from "next";
import { SchoolSite, resolveSchoolTheme } from "@/components/site/school/SchoolSite";
import { canonicalUrl } from "@/lib/seo/platform";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Live Demo School",
  description: "Explore the interactive Drona Public School sandbox across five DronaIQ website themes.",
  alternates: { canonical: canonicalUrl("/demo") },
  robots: { index: false, follow: true },
};

/** Public sandbox on the platform host: a complete fictional school website (Drona Public School) in any of the five themes via ?theme=. */
export default async function DemoHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <SchoolSite theme={resolveSchoolTheme(sp.theme)} />;
}
