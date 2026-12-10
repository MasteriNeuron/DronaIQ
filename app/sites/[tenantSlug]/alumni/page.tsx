import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSiteContext, siteMount } from "@/lib/site/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";
import { AlumniJoinForm } from "@/components/alumni/AlumniJoinForm";
import { AlumniDirectory } from "@/components/alumni/AlumniDirectory";
import raw from "@/components/alumni/alumni.module.css";

export const dynamic = "force-dynamic";
const s = raw as Record<string, string>;

export async function generateMetadata({ params }: { params: Promise<{ tenantSlug: string }> }): Promise<Metadata> {
  const { tenantSlug } = await params;
  const site = await requireSiteContext(tenantSlug);
  return { title: `Alumni · ${site.tenant.name}`, description: `Old students of ${site.tenant.name}: join the alumni list and stay in touch.` };
}

/** Public alumni page: the join form and the list of verified alumni who agreed to be shown. */
export default async function AlumniPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const site = await requireSiteContext(tenantSlug);
  if (!site.isActive("website_core")) notFound();
  const rows = await createAlumniService(createAdminClient()).directory(site.tenant.id, { limit: 100 });
  const year = new Date().getUTCFullYear();
  return (
    <main className={s.wrap}>
      <h1 className={s.h1}>{site.tenant.name} Alumni</h1>
      <p className={s.hi}>पूर्व छात्र / Old students</p>
      <p className={s.lead}>Did you study here? Tell us where life took you. The school checks each entry before it is listed. / क्या आपने यहाँ पढ़ाई की है? अपनी जानकारी साझा करें।</p>
      <AlumniJoinForm firstYear={1950} lastYear={year} schoolName={site.tenant.name} school={(await siteMount(tenantSlug)) ? tenantSlug : undefined} />
      <section className={s.dir} aria-labelledby="alumni-list">
        <h2 id="alumni-list" className={s.dirH}>Our alumni / हमारे पूर्व छात्र</h2>
        <AlumniDirectory rows={rows} />
      </section>
    </main>
  );
}
