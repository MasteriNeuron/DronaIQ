import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createItAssetsService } from "./service";

export const itFor = () => createItAssetsService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every Module 36 route needs a signed-in member of the school. These two permissions are held by staff, parents and students; they are the door, not the authority.
 * The database then checks the person's real IT duty (given by the school, never implied by a teaching, administrative or principal role), their campus (M28) and,
 * for every device, ticket, licence and audit, that this person may reach that exact record. A staff member can always see the devices assigned to them and report a fault.
 */
export const IT_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the other school modules: the core RBAC layer. */
export const PLUGIN = "core.rbac" as const;
/** A body that may be absent: an empty request is read as no fields. */
export async function optionalJson(req: Request): Promise<unknown> {
  const { readJson } = await import("@/lib/api/errors");
  const text = await req.clone().text();
  return text.trim() === "" ? {} : readJson(req);
}
