import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createGroupService } from "@/lib/modules/groups/service";
import { GROUP_MATRIX } from "@/lib/authz/org";
import { Badge, Card, Empty } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Group overview", robots: { index: false, follow: false } };

/**
 * A trust's people see every school of their group, read-only. The numbers are live counts from each school's records.
 * Someone without an active role in this group gets a 404 (never a hint the group exists).
 */
export default async function GroupPortal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug)) notFound();
  const user = await getAuthenticatedUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/portal/group/${slug}`)}`);
  const db = createAdminClient();
  const g = await createGroupService(db).forUser(user.id, slug).catch(() => null);
  if (!g) notFound();
  const overview = g.roles.some((r) => GROUP_MATRIX[r].includes("mis:read"));
  const counts = overview ? await Promise.all(g.schools.map(async (s) => {
    const [st, sf] = await Promise.all([
      db.from("students").select("id", { count: "exact", head: true }).eq("tenant_id", s.id).eq("status", "active"),
      db.from("staff_profiles").select("id", { count: "exact", head: true }).eq("tenant_id", s.id).eq("status", "active"),
    ]);
    return { id: s.id, students: st.count ?? null, staff: sf.count ?? null };
  })) : [];
  const countOf = new Map(counts.map((c) => [c.id, c]));
  return (
    <div className="min-h-dvh bg-adm-canvas text-adm-ink">
      <header className="bg-adm-navy text-white">
        <div className="mx-auto max-w-5xl px-4 py-5">
          <p className="text-xs text-white/70">Group overview · read-only</p>
          <h1 className="font-display text-xl font-semibold">{g.group.name}</h1>
          <p className="mt-1 flex flex-wrap gap-1.5">{g.roles.map((r) => <span key={r} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs">{r.replace(/_/g, " ")}</span>)}</p>
        </div>
      </header>
      <main id="main" className="mx-auto grid max-w-5xl gap-4 px-4 py-6">
        {g.schools.length === 0 ? <Empty>No schools are in this group yet.</Empty> : (
          <Card title={`Schools (${g.schools.length})`}>
            <ul className="divide-y divide-adm-line">
              {g.schools.map((s) => {
                const c = countOf.get(s.id);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <span className="min-w-0 flex-1 font-medium">{s.name}</span>
                    {s.status === "suspended" ? <Badge tone="bad">suspended</Badge> : null}
                    {c ? <span className="text-adm-mute">{c.students ?? "–"} students · {c.staff ?? "–"} staff</span> : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        <p className="text-xs text-adm-mute">You can see these schools but not change them. To act inside a school, its principal gives you an account there.</p>
      </main>
    </div>
  );
}
