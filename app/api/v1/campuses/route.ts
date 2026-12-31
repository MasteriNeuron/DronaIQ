import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/**
 * The campuses the signed-in staff member may see, for pickers in forms. Open to any staff role (the "door" permissions every staff role
 * holds); the database function limits the list to the person's own campuses and refuses parents and students. Only what a picker
 * needs is returned, not the full campus record that `/multicampus/campuses` gives managers.
 */
export const GET = tenantRoute(["notifications:read", "portal:read"], "core.rbac", async ({ ctx, svc }) => {
  const rows = (await svc.multicampus.campuses(ctx)) as { id: string; code: string; name: string; status: string; is_primary?: boolean }[];
  return json({ items: rows.map(({ id, code, name, status, is_primary }) => ({ id, code, name, status, is_primary: Boolean(is_primary) })) });
});
