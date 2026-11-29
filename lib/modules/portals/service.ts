import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import type { TenantContext } from "@/lib/auth/rbac";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

export type Portal = "principal" | "teacher" | "parent" | "student";
/** Which roles may open which portal. A portal is never shared across audiences. */
export const PORTAL_ROLES: Record<Portal, readonly string[]> = {
  principal: ["principal", "super_admin", "admin_staff"],
  teacher: ["teacher"],
  parent: ["parent"],
  student: ["student"],
};

export function createPortalsService(db: Rpc, opts: { now?: () => Date } = {}) {
  return {
    /** One call per dashboard. The user and school come from the session; the portal must match the caller's role. */
    open: async (c: Ctx, portal: Portal): Promise<Row> => {
      if (!PORTAL_ROLES[portal].includes(c.role)) throw new ApiError(403, "forbidden");
      return call<Row>(db, `portal_${portal}`, { p_tenant_id: c.tenantId, p_user_id: c.userId, p_now: (opts.now ?? (() => new Date()))().toISOString() });
    },
  };
}
export type PortalsService = ReturnType<typeof createPortalsService>;
