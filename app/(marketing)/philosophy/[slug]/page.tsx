import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PHILOSOPHY, editorialBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => PHILOSOPHY.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(PHILOSOPHY, (await params).slug);
  return p
    ? buildMarketingMetadata({
        path: `/philosophy/${p.slug}`,
        title: p.name,
        description: p.tagline,
        image: "default",
      })
    : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(PHILOSOPHY, (await params).slug);
  if (!p) notFound();
  return (
    <>
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: p.name, path: `/philosophy/${p.slug}` },
        ])}
      />
      <EditorialPage kind="philosophy" page={p} />
    </>
  );
}
