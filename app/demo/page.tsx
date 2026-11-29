import { SchoolSite, resolveSchoolTheme } from "@/components/site/school/SchoolSite";

export const dynamic = "force-dynamic";

/** Public sandbox on the platform host: a complete fictional school website (Drona Public School) in any of the five themes via ?theme=. */
export default async function DemoHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <SchoolSite theme={resolveSchoolTheme(sp.theme)} />;
}
