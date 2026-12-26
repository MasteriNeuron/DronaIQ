import type { SupabaseClient } from "@supabase/supabase-js";
import { isGroupRole, type GroupRole } from "@/lib/authz/org";

/**
 * Education groups (trusts) that own several schools (migration 061). DronaIQ HQ creates groups, attaches schools and
 * names the group's people; group people then see their schools READ-ONLY (GROUP_MATRIX). Server-only tables.
 */
export interface GroupSummary { id: string; slug: string; name: string; status: string; schools: { tenantId: string; name: string; slug: string }[]; members: { id: string; userId: string; role: GroupRole; email: string }[] }

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

export function createGroupService(db: SupabaseClient) {
  return {
    async list(): Promise<GroupSummary[] | null> {
      const { data: groups, error } = await db.from("school_groups").select("id, slug, name, status").order("name");
      if (error) return null; // migration 061 not applied
      const ids = (groups ?? []).map((g) => String(g.id));
      const [{ data: links }, { data: members }] = await Promise.all([
        ids.length ? db.from("group_schools").select("group_id, tenant_id, tenants(name, slug)").in("group_id", ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from("group_memberships").select("id, group_id, user_id, role_key, status").in("group_id", ids).eq("status", "active") : Promise.resolve({ data: [] }),
      ]);
      const emails = new Map<string, string>();
      for (const m of members ?? []) {
        const id = String(m.user_id);
        if (!emails.has(id)) emails.set(id, (await db.auth.admin.getUserById(id)).data.user?.email ?? "account");
      }
      return (groups ?? []).map((g) => ({
        id: String(g.id), slug: String(g.slug), name: String(g.name), status: String(g.status),
        schools: (links ?? []).filter((l) => l.group_id === g.id).map((l) => { const t = l.tenants as { name?: string; slug?: string } | null; return { tenantId: String(l.tenant_id), name: t?.name ?? "School", slug: t?.slug ?? "" }; }),
        members: (members ?? []).filter((m) => m.group_id === g.id && isGroupRole(m.role_key)).map((m) => ({ id: String(m.id), userId: String(m.user_id), role: m.role_key as GroupRole, email: emails.get(String(m.user_id)) ?? "account" })),
      }));
    },

    async create(actor: string, name: string) {
      const slug = slugOf(name);
      if (slug.length < 2) return { ok: false as const, message: "Give the group a name." };
      const { error } = await db.from("school_groups").insert({ name: name.trim(), slug, created_by: actor });
      if (error) return { ok: false as const, message: error.code === "23505" ? "A group with that name already exists." : "Could not create the group." };
      return { ok: true as const };
    },

    /** A school belongs to at most one group (primary key on the school). */
    async addSchool(actor: string, groupId: string, schoolSlug: string) {
      const { data: t } = await db.from("tenants").select("id").eq("slug", schoolSlug.trim().toLowerCase()).maybeSingle();
      if (!t) return { ok: false as const, message: "No school with that address." };
      const { error } = await db.from("group_schools").insert({ group_id: groupId, tenant_id: t.id, added_by: actor });
      if (error) return { ok: false as const, message: error.code === "23505" ? "That school is already in a group." : "Could not add the school." };
      return { ok: true as const };
    },

    /** Names a group person by the email of an existing DronaIQ account (never creates an account). */
    async addMember(actor: string, groupId: string, email: string, role: string) {
      if (!isGroupRole(role)) return { ok: false as const, message: "Choose a group role." };
      const target = email.trim().toLowerCase();
      let userId: string | null = null;
      for (let page = 1; page <= 10 && !userId; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) break;
        userId = data.users.find((u) => (u.email ?? "").toLowerCase() === target)?.id ?? null;
        if (data.users.length < 1000) break;
      }
      if (!userId) return { ok: false as const, message: "No DronaIQ account with that email. They sign in once first." };
      if (userId === actor) return { ok: false as const, message: "You cannot give yourself a group role." };
      const { error } = await db.from("group_memberships").insert({ group_id: groupId, user_id: userId, role_key: role, created_by: actor });
      if (error) return { ok: false as const, message: error.code === "23505" ? "They already have that role." : "Could not add them." };
      return { ok: true as const };
    },

    async endMember(groupMembershipId: string) {
      const { error } = await db.from("group_memberships").update({ status: "suspended" }).eq("id", groupMembershipId);
      return error ? { ok: false as const, message: "Could not end that role." } : { ok: true as const };
    },

    /** For the group portal: the groups this person holds an active role in, with their schools. */
    async forUser(userId: string, slug: string): Promise<{ group: { id: string; name: string }; roles: GroupRole[]; schools: { id: string; name: string; status: string }[] } | null> {
      const { data: g } = await db.from("school_groups").select("id, name, status").eq("slug", slug).maybeSingle();
      if (!g || g.status !== "active") return null;
      const { data: ms } = await db.from("group_memberships").select("role_key").eq("group_id", g.id).eq("user_id", userId).eq("status", "active");
      const roles = (ms ?? []).map((m) => m.role_key).filter(isGroupRole);
      if (!roles.length) return null;
      const { data: links } = await db.from("group_schools").select("tenant_id, tenants(name, status)").eq("group_id", g.id);
      return { group: { id: String(g.id), name: String(g.name) }, roles, schools: (links ?? []).map((l) => { const t = l.tenants as { name?: string; status?: string } | null; return { id: String(l.tenant_id), name: t?.name ?? "School", status: t?.status ?? "" }; }) };
    },
  };
}
