import { createHash, randomBytes } from "node:crypto";
import { call, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import type { Actor } from "../academics/service";
import { assignmentInput, invitationAccept, invitationCreate, staffCreate, staffFilters, staffPatch } from "./schemas";

export const TOKEN_PREFIX = "dq_inv_";
/** Invitation tokens are 256 random bits, shown once and stored only as a SHA-256 hash, so a database read can never replay one. */
export const newInviteToken = () => `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
export const hashInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function createStaffService(db: Rpc, opts: { now?: () => Date; token?: () => string } = {}) {
  const now = opts.now ?? (() => new Date());
  const token = opts.token ?? newInviteToken;
  return {
    create: async (a: Actor, input: unknown) =>
      call<Record<string, unknown>>(db, "staff_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_data: staffCreate.parse(input) }),
    update: async (a: Actor, id: string, input: unknown) =>
      call<Record<string, unknown>>(db, "staff_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_data: { ...staffPatch.parse(input), id } }),
    list: async (tenantId: string, filters: unknown, page = { limit: 50, offset: 0 }) => {
      const f = staffFilters.parse(filters ?? {});
      return call<Paged<Record<string, unknown>>>(db, "staff_list", {
        p_tenant_id: tenantId, p_filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)), p_limit: page.limit, p_offset: page.offset,
      });
    },
    get: async (tenantId: string, id: string) => call<Record<string, unknown> | null>(db, "staff_get", { p_tenant_id: tenantId, p_id: id }),
    /** Assign a teaching staff member to a section (optionally for one subject, or as its class teacher). */
    assign: async (a: Actor, staffId: string, input: unknown) =>
      call<Record<string, unknown>>(db, "academics_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_kind: "teacher_assignment", p_data: { ...assignmentInput.parse(input), staff_id: staffId } }),
    unassign: async (a: Actor, assignmentId: string) =>
      call<boolean>(db, "academics_delete", { p_tenant_id: a.tenantId, p_actor: a.userId, p_kind: "teacher_assignment", p_id: assignmentId }),

    /** Returns the plaintext token ONCE; only its hash is stored. */
    async createInvitation(a: Actor, input: unknown) {
      const i = invitationCreate.parse(input);
      const plain = token();
      const expiresAt = new Date(now().getTime() + i.expires_in_days * 86_400_000).toISOString();
      const inv = await call<{ id: string; tenant_id: string; role: string; expires_at: string }>(db, "iam_invite_create_v1", {
        p_tenant_id: a.tenantId, p_actor_id: a.userId, p_email: i.email ?? null, p_phone: i.phone ?? null, p_role: i.role,
        p_target_type: i.target_entity_type, p_target_id: i.target_entity_id, p_token_hash: hashInviteToken(plain), p_expires_at: expiresAt, p_campus_ids: i.campus_ids,
      });
      return { ...inv, token: plain };
    },
    listInvitations: async (tenantId: string, filters: unknown, page = { limit: 50, offset: 0 }) =>
      call<Paged<Record<string, unknown>>>(db, "list_tenant_invitations", { p_tenant_id: tenantId, p_status: (filters as { status?: string } | undefined)?.status ?? null, p_limit: page.limit, p_offset: page.offset }),
    revokeInvitation: async (a: Actor, id: string) =>
      call<boolean>(db, "revoke_tenant_invitation", { p_tenant_id: a.tenantId, p_actor: a.userId, p_invitation_id: id }),
    /** Any signed-in user may present a token; the RPC links their login to the invited record atomically. */
    acceptInvitation: async (userId: string, input: unknown) => {
      const { token: t } = invitationAccept.parse(input);
      return call<{ tenant_id: string; role: string; target_entity_type: string | null; target_entity_id: string | null }>(db, "accept_tenant_invitation", { p_token_hash: hashInviteToken(t), p_user_id: userId });
    },
  };
}
export type StaffService = ReturnType<typeof createStaffService>;
