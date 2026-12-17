import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Badge, Card, Empty, PageHeader, inputCls } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { SCHOOL_MANAGED_BASES } from "@/lib/admin/roleAssign";
import { designationsFor, roleDef } from "@/lib/auth/roleCatalog";
import { isRole, type Role } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { addExtraRoleAction, addOrgUnitAction, endExtraRoleAction, grantAccessAction, pinScopeAction, revokeAccessAction, setDesignationAction } from "./actions";
import { consolePrincipal } from "@/lib/admin/server";
import { allows, heldPermissions, dataScope } from "@/lib/authz/engine";
import { roleDef as catalogRole } from "@/lib/auth/roleCatalog";
import type { Permission } from "@/lib/auth/rbac";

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

interface Governance {
  ready: boolean;
  extra: { id: string; userId: string; base: Role; designation: string | null; endsAt: string | null }[];
  grants: { id: string; userId: string; permission: string; expiresAt: string }[];
  campuses: { id: string; name: string }[];
  departments: { id: string; name: string; kind: string }[];
  scopes: { membershipId: string; kind: string; label: string }[];
}

/** Extra roles, temporary access and the school's campuses and departments (migration 061). Empty until it is applied. */
async function loadGovernance(tenantId: string): Promise<Governance> {
  const db = createAdminClient();
  const now = new Date().toISOString();
  const [x, g, c, d, sc] = await Promise.all([
    db.from("membership_roles").select("id, user_id, base_role, designation, ends_at").eq("tenant_id", tenantId).eq("status", "active").limit(500),
    db.from("access_grants").select("id, user_id, permission, expires_at").eq("tenant_id", tenantId).is("revoked_at", null).gt("expires_at", now).order("expires_at").limit(500),
    db.from("campuses").select("id, name").eq("tenant_id", tenantId).eq("status", "active").order("name"),
    db.from("departments").select("id, name, kind").eq("tenant_id", tenantId).eq("status", "active").order("name"),
    db.from("membership_scopes").select("membership_id, kind, ref_label").eq("tenant_id", tenantId).in("kind", ["campus", "department"]).limit(1000),
  ]);
  return {
    ready: !x.error && !g.error && !c.error && !d.error,
    extra: (x.data ?? []).filter((r) => isRole(String(r.base_role))).map((r) => ({ id: String(r.id), userId: String(r.user_id), base: r.base_role as Role, designation: (r.designation as string | null) ?? null, endsAt: (r.ends_at as string | null) ?? null })),
    grants: (g.data ?? []).map((r) => ({ id: String(r.id), userId: String(r.user_id), permission: String(r.permission), expiresAt: String(r.expires_at) })),
    campuses: (c.data ?? []).map((r) => ({ id: String(r.id), name: String(r.name) })),
    departments: (d.data ?? []).map((r) => ({ id: String(r.id), name: String(r.name), kind: String(r.kind) })),
    scopes: (sc.data ?? []).map((r) => ({ membershipId: String(r.membership_id), kind: String(r.kind), label: String(r.ref_label ?? "") })),
  };
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const smallBtn = "inline-flex items-center justify-center rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink hover:bg-adm-canvas";

/** Who does what in this school: each person keeps their base role and may be given a narrower role from the catalogue. */
export default async function RolesPage() {
  const ctx = await requireAdmin("/admin/roles", "roles.manage");
  const [people, gov, me] = await Promise.all([loadPeople(ctx.tenantId), loadGovernance(ctx.tenantId), consolePrincipal(ctx.userId, ctx.tenantId)]);
  const groups = ORDER.map((base) => ({ base, rows: people.filter((p) => p.role === base) })).filter((g) => g.rows.length);
  const others = people.filter((p) => p.userId !== ctx.userId && p.status === "active" && SCHOOL_MANAGED_BASES.includes(p.role));
  const nameOf = new Map(people.map((p) => [p.userId, p.name]));
  const canExtra = !!me && allows(me, "roles:assign_extra");
  const canGrant = !!me && allows(me, "access:grant");
  const canOrg = !!me && allows(me, "org:manage");
  // what this principal can hand out: permissions they hold across the whole school
  const grantable = me ? [...heldPermissions(me)].filter((x) => dataScope(me, x as Permission).all && !x.startsWith("console:")).sort() : [];
  const roleOptions = SCHOOL_MANAGED_BASES.flatMap((b) => [{ value: `${b}:`, label: `${ONE[b]} (full)` }, ...designationsFor(b).map((d) => ({ value: `${b}:${d.key}`, label: `${d.label} (${ONE[b].toLowerCase()})` }))]);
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
      {!gov.ready && (canExtra || canGrant || canOrg) ? <Card><p className="text-sm text-adm-mute">Additional roles, temporary access and campuses arrive with the next database update. Everything above works as before.</p></Card> : null}

      {gov.ready && canExtra ? (
        <Card title={`Additional roles (${gov.extra.length})`}>
          <p className="mb-3 text-sm text-adm-mute">One account, more than one job: a teacher who is also a parent here, an accountant who also runs the library. Each extra role adds only what that role allows, and can end on a date.</p>
          <ActionForm action={addExtraRoleAction} submitLabel="Add role" className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_9rem_minmax(0,1fr)_auto] sm:items-end">
            <label className="grid gap-1 text-xs text-adm-mute">Person<select name="membership" required className={inputCls}><option value="">Choose…</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="grid gap-1 text-xs text-adm-mute">Role<RoleSelect options={roleOptions} /></label>
            <label className="grid gap-1 text-xs text-adm-mute">Ends (optional)<input type="date" name="endsOn" className={inputCls} /></label>
            <label className="grid gap-1 text-xs text-adm-mute">Reason<input name="reason" maxLength={500} className={inputCls} /></label>
          </ActionForm>
          {gov.extra.length ? (
            <ul className="mt-4 divide-y divide-adm-line">
              {gov.extra.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1"><span className="font-medium">{nameOf.get(x.userId) ?? "Account"}</span> also <span>{catalogRole(x.designation)?.label ?? ONE[x.base]}</span>{x.endsAt ? <span className="text-adm-mute"> until {date(x.endsAt)}</span> : null}</span>
                  {x.userId !== ctx.userId ? <ActionForm action={endExtraRoleAction} submitLabel="End" className="flex items-center gap-2" buttonClassName={smallBtn}><input type="hidden" name="role" value={x.id} /></ActionForm> : <Badge>You</Badge>}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {gov.ready && canGrant ? (
        <Card title={`Temporary access (${gov.grants.length})`}>
          <p className="mb-3 text-sm text-adm-mute">Give one right for a few days, for example publishing results while you are away. It stops by itself on the last day, and you can end it early. You can only give rights you hold yourself.</p>
          <ActionForm action={grantAccessAction} submitLabel="Give access" className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_6rem_minmax(0,1fr)_auto] sm:items-end">
            <label className="grid gap-1 text-xs text-adm-mute">Person<select name="membership" required className={inputCls}><option value="">Choose…</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="grid gap-1 text-xs text-adm-mute">Right<select name="permission" required className={inputCls}><option value="">Choose…</option>{grantable.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label className="grid gap-1 text-xs text-adm-mute">Days<input type="number" name="days" min={1} max={90} defaultValue={7} required className={inputCls} /></label>
            <label className="grid gap-1 text-xs text-adm-mute">Why<input name="reason" required minLength={5} maxLength={500} className={inputCls} /></label>
          </ActionForm>
          {gov.grants.length ? (
            <ul className="mt-4 divide-y divide-adm-line">
              {gov.grants.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1"><span className="font-medium">{nameOf.get(g.userId) ?? "Account"}</span> <code className="rounded bg-adm-canvas px-1">{g.permission}</code> <span className="text-adm-mute">until {date(g.expiresAt)}</span></span>
                  <ActionForm action={revokeAccessAction} submitLabel="End now" className="flex items-center gap-2" buttonClassName={smallBtn}><input type="hidden" name="grant" value={g.id} /></ActionForm>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {gov.ready && canOrg ? (
        <Card title="Campuses and departments">
          <p className="mb-3 text-sm text-adm-mute">Pin a person&apos;s role to one campus or department and they see and act only there: a campus head runs their campus, a head of department their department.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <ActionForm action={addOrgUnitAction} submitLabel="Add campus" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="what" value="campus" />
              <label className="grid gap-1 text-xs text-adm-mute">Campus name<input name="name" required maxLength={120} className={inputCls} /></label>
            </ActionForm>
            <ActionForm action={addOrgUnitAction} submitLabel="Add department" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="what" value="department" />
              <label className="grid gap-1 text-xs text-adm-mute">Department name<input name="name" required maxLength={120} className={inputCls} /></label>
              <label className="grid gap-1 text-xs text-adm-mute">Kind<select name="kind" required className={inputCls}>{["examinations", "admissions", "finance", "hr", "library", "transport", "reception", "medical", "academic", "operations", "it"].map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
            </ActionForm>
          </div>
          <p className="mt-3 text-sm">{gov.campuses.length ? `Campuses: ${gov.campuses.map((c) => c.name).join(", ")}` : "No campuses yet (a single-campus school needs none)."}</p>
          <p className="text-sm">{gov.departments.length ? `Departments: ${gov.departments.map((d) => d.name).join(", ")}` : "No departments yet."}</p>
          {gov.campuses.length + gov.departments.length ? (
            <ActionForm action={pinScopeAction} submitLabel="Pin" className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <label className="grid gap-1 text-xs text-adm-mute">Person<select name="membership" required className={inputCls}><option value="">Choose…</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label className="grid gap-1 text-xs text-adm-mute">Only at<select name="target" required className={inputCls}><option value="">Choose…</option>{gov.campuses.map((c) => <option key={c.id} value={`campus:${c.id}`}>Campus: {c.name}</option>)}{gov.departments.map((d) => <option key={d.id} value={`department:${d.id}`}>Department: {d.name}</option>)}</select></label>
            </ActionForm>
          ) : null}
          {gov.scopes.length ? <ul className="mt-3 text-sm text-adm-mute">{gov.scopes.map((x, i) => <li key={i}>{people.find((p) => p.id === x.membershipId)?.name ?? "Account"}: only at {x.label}</li>)}</ul> : null}
        </Card>
      ) : null}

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

/** "base:designation" in one select; split into the two fields the action reads. */
function RoleSelect({ options }: { options: { value: string; label: string }[] }) {
  return (
    <select name="baseAndDesignation" required className={inputCls}>
      <option value="">Choose…</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
