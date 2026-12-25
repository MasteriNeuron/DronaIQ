import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, PageHeader, inputCls } from "@/components/admin/ui";
import { hqRoleOf, requirePlatformAdmin } from "@/lib/hq/server";
import { HQ_MATRIX, HQ_ROLES, HQ_ROLE_LABEL, hqCan, isHqRole } from "@/lib/authz/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { setHqRoleAction } from "./actions";

export const metadata: Metadata = { title: "DronaIQ team · HQ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** DronaIQ's own staff and what each HQ role may do. HQ roles are separate from every school role. */
export default async function HqTeam() {
  const me = await requirePlatformAdmin();
  const myRole = await hqRoleOf(me.id);
  const { data } = await createAdminClient().from("platform_admins").select("*").order("email");
  const team = (data ?? []).map((r) => ({ userId: String(r.user_id), email: String(r.email), role: isHqRole(r.role) ? r.role : r.role !== null && r.role !== undefined ? "unrecognised" : r.is_super === true ? "owner" : "platform_admin" }));
  const canManage = hqCan(myRole, "hq:admins.manage");
  return (
    <>
      <PageHeader title="DronaIQ team" subtitle={`You are ${myRole === "unrecognised" ? "without a recognised role" : HQ_ROLE_LABEL[myRole]}`} />
      <Card title={`Team (${team.length})`}>
        <ul className="divide-y divide-adm-line">
          {team.map((t) => (
            <li key={t.userId} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 break-words">{t.email}</span>
              {canManage && t.userId !== me.id ? (
                <ActionForm action={setHqRoleAction} submitLabel="Save" resetOnSuccess={false} className="flex items-center gap-2" buttonClassName="inline-flex items-center rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm">
                  <input type="hidden" name="userId" value={t.userId} />
                  <label className="sr-only" htmlFor={`r-${t.userId}`}>Role for {t.email}</label>
                  <select id={`r-${t.userId}`} name="role" defaultValue={t.role === "unrecognised" ? "" : t.role} className={inputCls}>{t.role === "unrecognised" ? <option value="" disabled>Unrecognised: choose a role</option> : null}{HQ_ROLES.map((r) => <option key={r} value={r}>{HQ_ROLE_LABEL[r]}</option>)}</select>
                </ActionForm>
              ) : <Badge tone={t.role === "owner" ? "navy" : "neutral"}>{t.role === "unrecognised" ? "Unrecognised" : HQ_ROLE_LABEL[t.role as keyof typeof HQ_ROLE_LABEL]}</Badge>}
            </li>
          ))}
        </ul>
        {!canManage ? <p className="mt-3 text-xs text-adm-mute">Only the owner changes HQ roles.</p> : null}
      </Card>
      <Card title="What each HQ role may do">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {HQ_ROLES.map((r) => <li key={r}><span className="font-medium">{HQ_ROLE_LABEL[r]}:</span> <span className="text-adm-mute">{HQ_MATRIX[r].map((p) => p.replace("hq:", "")).join(", ")}</span></li>)}
        </ul>
        <p className="mt-3 text-xs text-adm-mute">No HQ role can act inside a school by itself. Support reads a school only in a time-boxed session with a reason; writing there needs a second HQ person&apos;s approval.</p>
      </Card>
    </>
  );
}
