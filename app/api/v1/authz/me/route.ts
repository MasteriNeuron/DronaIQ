import { principalFor, tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { heldPermissions } from "@/lib/authz/engine";
import { portalsFor } from "@/lib/portals/families";

/** Who am I in this school: my roles (main, extra, temporary) and the portals they open. Never other people's data. */
export const GET = tenantRoute(["portal:read", "workflows:request", "approvals:read"], "core.rbac", async ({ ctx }) => {
  const p = await principalFor(ctx);
  return json({
    tenantId: p.tenantId,
    roles: p.sources.map((s) => ({ kind: s.kind, label: s.label, until: s.endsAt ?? null })),
    permissions: [...heldPermissions(p)].sort(),
    portals: portalsFor(p),
  });
});
