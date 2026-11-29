import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WEBSITES, editorialBySlug } from "@/lib/marketing/catalog";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => WEBSITES.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(WEBSITES, (await params).slug);
  return p ? { title: p.name, description: p.tagline, alternates: { canonical: `/websites/${p.slug}` } } : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(WEBSITES, (await params).slug);
  if (!p) notFound();
  return <EditorialPage kind="websites" page={p} />;
}
