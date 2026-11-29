import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PHILOSOPHY, editorialBySlug } from "@/lib/marketing/catalog";
import { EditorialPage } from "@/components/marketing/EditorialPage";

export const dynamicParams = false;
export const generateStaticParams = () => PHILOSOPHY.map((p) => ({ slug: p.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const p = editorialBySlug(PHILOSOPHY, (await params).slug);
  return p ? { title: p.name, description: p.tagline, alternates: { canonical: `/philosophy/${p.slug}` } } : {};
}

export default async function Page({ params }: P) {
  const p = editorialBySlug(PHILOSOPHY, (await params).slug);
  if (!p) notFound();
  return <EditorialPage kind="philosophy" page={p} />;
}
