import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RESOURCES, editorialBySlug } from "@/lib/marketing/catalog";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => RESOURCES.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(RESOURCES, (await params).slug);
  return p ? { title: p.name, description: p.tagline, alternates: { canonical: `/resources/${p.slug}` } } : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(RESOURCES, (await params).slug);
  if (!p) notFound();
  return <EditorialPage kind="resources" page={p} />;
}
