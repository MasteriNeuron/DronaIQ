import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, Empty, PageHeader, inputCls } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { SCHOOL_MANAGED_BASES } from "@/lib/admin/roleAssign";
import { designationsFor, roleDef } from "@/lib/auth/roleCatalog";
import { isRole, type Role } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { setDesignationAction } from "./actions";

export const metadata: Metadata = { title: "Roles and access · School admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const BASE_LABEL: Record<Role, string> = { super_admin: "School super admin", trustee: "Trustee", principal: "Leadership", admin_staff: "Office and operations staff", accountant: "Accounts", teacher: "Teachers", parent: "Parents and guardians", student: "Students" };
const ONE: Record<Role, string> = { super_admin: "School super admin", trustee: "Trustee", principal: "Principal", admin_staff: "Office staff", accountant: "Accountant", teacher: "Teacher", parent: "Parent", student: "Student" };
const ORDER: Role[] = ["super_admin", "trustee", "principal", "admin_staff", "accountant", "teacher", "parent", "student"];

interface Row { id: string; userId: string; role: Role; status: string; designation: string | null; name: string }

async function loadPeople(tenantId: string): Promise<Row[]> {
  const db = createAdminClient();
  const { data } = await db.from("tenant_memberships").select("id, user_id, role, status, designation").eq("tenant_id", tenantId).order("created_at").limit(1000);
  const rows = (data ?? []).filter((m) => isRole(String(m.role)));
  const ids = rows.map((m) => String(m.user_id));
  const { data: staff } = ids.length ? await db.from("staff_profiles").select("user_id, full_name").eq("tenant_id", tenantId).in("user_id", ids) : { data: [] };
  const names = new Map((staff ?? []).map((s) => [String(s.user_id), String(s.full_name)]));
  // email for people without a staff profile (parents, students, leadership), looked up a few at a time
  const missing = ids.filter((id) => !names.has(id)).slice(0, 300);
  for (let i = 0; i < missing.length; i += 10) {
    const got = await Promise.all(missing.slice(i, i + 10).map((id) => db.auth.admin.getUserById(id)));
    got.forEach((g, j) => { const e = g.data.user?.email; if (e) names.set(missing[i + j]!, e); });
  }
  return rows.map((m) => ({ id: String(m.id), userId: String(m.user_id), role: m.role as Role, status: String(m.status), designation: (m.designation as string | null) ?? null, name: names.get(String(m.user_id)) ?? "Unnamed account" }));
}

/** Who does what in this school: each person keeps their base role and may be given a narrower role from the catalogue. */
export default async function RolesPage() {
  const ctx = await requireAdmin("/admin/roles", "roles.manage");
  const people = await loadPeople(ctx.tenantId);
  const groups = ORDER.map((base) => ({ base, rows: people.filter((p) => p.role === base) })).filter((g) => g.rows.length);
  return (
    <>
      <PageHeader title="Roles and access" subtitle={`${ctx.tenantName} · what each person can see and do`} />
      <Card>
        <p className="text-sm text-adm-mute">Each person has a base role (teacher, office staff, parent…). Choose a more exact role, such as class teacher, librarian or exam controller, to give them only what that job needs. A role here can only <strong>narrow</strong> access, never add to it. Every change is recorded in the audit log, and applies from the person&apos;s next page.</p>
      </Card>
      {groups.length === 0 ? <Empty>No one has an account in your school yet. Invite staff from Students &amp; Staff.</Empty> : null}
      {groups.map((g) => {
        const options = designationsFor(g.base);
        const managed = SCHOOL_MANAGED_BASES.includes(g.base);
        return (
          <Card key={g.base} title={`${BASE_LABEL[g.base]} (${g.rows.length})`}>
            <ul className="divide-y divide-adm-line">
              {g.rows.map((p) => {
                const cur = roleDef(p.designation);
                const self = p.userId === ctx.userId;
                return (
                  <li key={p.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center sm:gap-4">
                    <div className="min-w-0">
                      <span className="break-words font-medium text-adm-ink">{p.name}</span>
                      {self ? <span className="ml-2"><Badge>You</Badge></span> : null}
                      {p.status !== "active" ? <span className="ml-2"><Badge tone="warn">{p.status}</Badge></span> : null}
                    </div>
                    <div className="text-sm">{cur ? <span className="text-adm-ink">{cur.label}</span> : <span className="text-adm-mute">{ONE[p.role]} (full access)</span>}</div>
                    <div>
                      {managed && !self && p.status === "active" ? (
                        <ActionForm action={setDesignationAction} submitLabel="Save" resetOnSuccess={false} className="flex flex-wrap items-center gap-2" buttonClassName="inline-flex items-center justify-center rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink hover:bg-adm-canvas">
                          <input type="hidden" name="membership" value={p.id} />
                          <label className="sr-only" htmlFor={`d-${p.id}`}>Role for {p.name}</label>
                          <select id={`d-${p.id}`} name="designation" defaultValue={p.designation ?? ""} className={`${inputCls} min-w-0 flex-1 sm:max-w-xs`}>
                            <option value="">{ONE[p.role]} (full access)</option>
                            {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                          </select>
                        </ActionForm>
                      ) : <span className="text-xs text-adm-mute">{self ? "Ask another principal to change your role." : managed ? "Can be changed once the account is active." : "Set up by DronaIQ."}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
      <Card title="What the roles mean">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {ORDER.filter((b) => SCHOOL_MANAGED_BASES.includes(b)).flatMap((b) => designationsFor(b)).filter((d) => d.note).map((d) => (
            <li key={d.key}><span className="font-medium text-adm-ink">{d.label}:</span> <span className="text-adm-mute">{d.note}</span></li>
          ))}
        </ul>
      </Card>
    </>
  );
}
