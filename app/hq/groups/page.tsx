import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, Empty, PageHeader, inputCls } from "@/components/admin/ui";
import { requireHqPermission } from "@/lib/hq/server";
import { GROUP_ROLES } from "@/lib/authz/org";
import { createGroupService } from "@/lib/modules/groups/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { addGroupMemberAction, addGroupSchoolAction, createGroupAction, endGroupMemberAction } from "./actions";

export const metadata: Metadata = { title: "Groups and trusts · HQ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const btn = "inline-flex items-center rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium hover:bg-adm-canvas";
const label = (r: string) => r.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Trusts that run several schools: their schools and the group people who oversee them (read-only in each school). */
export default async function HqGroups() {
  await requireHqPermission("hq:groups.manage");
  const groups = await createGroupService(createAdminClient()).list();
  return (
    <>
      <PageHeader title="Groups and trusts" subtitle="Schools run by one trust, and who oversees them" />
      {groups === null ? <Card><p className="text-sm text-adm-mute">Groups arrive with the next database update (migration 061).</p></Card> : (
        <>
          <Card title="New group">
            <ActionForm action={createGroupAction} submitLabel="Create" className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-1 text-xs text-adm-mute">Name<input name="name" required maxLength={160} className={inputCls} /></label>
            </ActionForm>
          </Card>
          {groups.length === 0 ? <Empty>No groups yet.</Empty> : null}
          {groups.map((g) => (
            <Card key={g.id} title={g.name} action={<Badge>{g.status}</Badge>}>
              <p className="text-sm"><span className="text-adm-mute">Schools:</span> {g.schools.length ? g.schools.map((s) => s.name).join(", ") : "none yet"}</p>
              <ActionForm action={addGroupSchoolAction} submitLabel="Add school" className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="group" value={g.id} />
                <label className="grid gap-1 text-xs text-adm-mute">School address name<input name="slug" required placeholder="demo-cbse" className={inputCls} /></label>
              </ActionForm>
              <ul className="mt-4 divide-y divide-adm-line">
                {g.members.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">{m.email}</span><Badge>{label(m.role)}</Badge>
                    <ActionForm action={endGroupMemberAction} submitLabel="End" className="flex" buttonClassName={btn}><input type="hidden" name="id" value={m.id} /></ActionForm>
                  </li>
                ))}
              </ul>
              <ActionForm action={addGroupMemberAction} submitLabel="Add person" className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="group" value={g.id} />
                <label className="grid gap-1 text-xs text-adm-mute">Email of their DronaIQ account<input type="email" name="email" required className={inputCls} /></label>
                <label className="grid gap-1 text-xs text-adm-mute">Role<select name="role" className={inputCls}>{GROUP_ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select></label>
              </ActionForm>
              <p className="mt-2 text-xs text-adm-mute">Group people see their schools read-only (results, attendance, finance summaries). Changing anything in a school still needs that school&apos;s own account.</p>
            </Card>
          ))}
        </>
      )}
    </>
  );
}
