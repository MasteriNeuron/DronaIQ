import { schoolSiteLabel } from "@/lib/seo/site";
import type { Metadata } from "next";
import { Badge, Card, PageHeader, inputCls, btnGhost } from "@/components/admin/ui";
import { HqSchoolControls } from "@/components/admin/HqSchoolControls";
import { requireHqPermission } from "@/lib/hq/server";
import { hqCan } from "@/lib/authz/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlanId, PLANS } from "@/lib/plans/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Schools · Founder HQ", robots: { index: false, follow: false } };
interface Row { id: string; slug: string; name: string; city: string | null; state: string | null; board: string; status: string; students: number; trial_ends: string | null; plugins: string[]; wa_balance: number; plan: string | null }
const TONE = { trial: "gold", active: "ok", suspended: "bad" } as const;

export default async function HqSchools({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { role } = await requireHqPermission("hq:schools.read");
  const mayOffboard = hqCan(role, "hq:schools.suspend");
  const q = ((await searchParams).q ?? "").slice(0, 60);
  const { data } = await createAdminClient().rpc("hq_schools", { p_search: q || null });
  const rows = (Array.isArray(data) ? data : []) as Row[];
  return (
    <>
      <PageHeader title="Schools" subtitle={`${rows.length} shown`}>
        <form className="flex gap-2" role="search"><input name="q" defaultValue={q} placeholder="Search name or subdomain" aria-label="Search schools" className={`${inputCls} !w-64`} /><button className={btnGhost}>Search</button></form>
      </PageHeader>
      <ul className="space-y-3">
        {rows.length === 0 ? <li><Card><p className="text-sm text-adm-mute">No schools match.</p></Card></li> : null}
        {rows.map((s) => (
          <li key={s.id}>
            <Card>
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                  <span className="font-medium text-adm-navy">{s.name}</span>
                  <span className="text-xs text-adm-mute">{schoolSiteLabel({ slug: s.slug, customDomain: null })} · {[s.city, s.state].filter(Boolean).join(", ")} · {s.board}</span>
                  <span className="ml-auto flex items-center gap-2"><span className="text-xs text-adm-mute">{s.students} students · WA {s.wa_balance}</span><Badge tone={TONE[s.status as keyof typeof TONE] ?? "neutral"}>{s.status}</Badge></span>
                </summary>
                <p className="mt-2 text-xs text-adm-mute">{s.trial_ends ? `Entitlements run until ${s.trial_ends.slice(0, 10)}. ` : ""}Plan: {s.plan && isPlanId(s.plan) ? PLANS[s.plan].name : "none recorded"}. Enabled: {s.plugins.join(", ") || "none"}</p>
                <p className="mt-2"><a href={`/hq/schools/${s.id}/website`} className="text-sm font-semibold text-adm-navy underline underline-offset-4">Website content: sections and photos</a></p>
                {mayOffboard ? <p className="mt-1"><a href={`/hq/schools/${s.id}/offboarding`} className="text-sm font-semibold text-adm-navy underline underline-offset-4">Offboarding: archive, legal hold, export</a></p> : null}
                <div className="mt-3"><HqSchoolControls id={s.id} status={s.status} plugins={s.plugins} plan={s.plan} board={s.board} /></div>
              </details>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
