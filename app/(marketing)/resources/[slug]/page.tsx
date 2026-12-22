import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HOME_FAQS, MODULES, RESOURCES, editorialBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildFaqPageSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => RESOURCES.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(RESOURCES, (await params).slug);
  return p
    ? buildMarketingMetadata({
        path: `/resources/${p.slug}`,
        title: p.name,
        description: p.tagline,
        image: p.slug === "cbse-disclosure-guide" || p.slug === "dpdp-privacy-guide" ? "governance" : "default",
      })
    : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(RESOURCES, (await params).slug);
  if (!p) notFound();
  const path = `/resources/${p.slug}`;
  const faqs = [...HOME_FAQS, ...MODULES.filter((m) => m.status === "available").map((m) => m.faq)];
  const schemas: unknown[] = [
    buildBreadcrumbListSchema([
      { name: "Home", path: "/" },
      { name: p.name, path },
    ]),
    ...(p.embed === "faqs" ? [buildFaqPageSchema(path, faqs)] : p.faqs?.length ? [buildFaqPageSchema(path, p.faqs)] : []),
  ];
  return (
    <>
      <JsonLdScript data={schemas} />
      <EditorialPage kind="resources" page={p} />
    </>
  );
}
