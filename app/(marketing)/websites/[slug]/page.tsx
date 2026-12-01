import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WEBSITES, editorialBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => WEBSITES.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(WEBSITES, (await params).slug);
  return p
    ? buildMarketingMetadata({
        path: `/websites/${p.slug}`,
        title: p.name,
        description: p.tagline,
        image: p.slug === "cbse-disclosure-websites" ? "governance" : "default",
      })
    : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(WEBSITES, (await params).slug);
  if (!p) notFound();
  return (
    <>
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: p.name, path: `/websites/${p.slug}` },
        ])}
      />
      <EditorialPage kind="websites" page={p} />
    </>
  );
}
