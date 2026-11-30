import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { COMPANY, editorialBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildOrganizationSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => COMPANY.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(COMPANY, (await params).slug);
  return p
    ? buildMarketingMetadata({
        path: `/company/${p.slug}`,
        title: p.name,
        description: p.tagline,
        image: p.slug === "security" ? "governance" : "default",
      })
    : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(COMPANY, (await params).slug);
  if (!p) notFound();
  const path = `/company/${p.slug}`;
  const schemas: unknown[] = [
    buildBreadcrumbListSchema([
      { name: "Home", path: "/" },
      { name: p.name, path },
    ]),
    ...(p.slug === "about" ? [buildOrganizationSchema()] : []),
  ];
  return (
    <>
      <JsonLdScript data={schemas} />
      <EditorialPage kind="company" page={p} />
    </>
  );
}
