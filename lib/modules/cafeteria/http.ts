import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCafeteriaService } from "./service";

export const cafeteriaFor = () => createCafeteriaService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every cafeteria route needs a signed-in member of the school. These two permissions are held by every staff role, parents and students; they are the door,
 * not the authority. The database then checks the person's real role (M27), their campus (M28), their cafeteria assignment and, for families, M4's verified link.
 */
export const CAFETERIA_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the hostel and the other school modules: the core RBAC layer. There is no separate registry key for the cafeteria. */
export const PLUGIN = "core.rbac" as const;
/** A body that may be absent: an empty request is read as no fields. */
export async function optionalJson(req: Request): Promise<unknown> {
  const { readJson } = await import("@/lib/api/errors");
  const text = await req.clone().text();
  return text.trim() === "" ? {} : readJson(req);
}
