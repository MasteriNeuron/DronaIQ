import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniAdvancementService } from "./service";

export const alumniFor = () => createAlumniAdvancementService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every alumni route needs a signed-in member of the school. These two permissions are held by every staff role, parents, students and the alumni community role;
 * they are the door, not the authority. The database then checks the person's real role (M27), their campus (M28), their alumni duty and, for alumni, that the
 * signed-in account is linked to the profile. Linking an alumni login to a profile is done by staff; this module never creates accounts or roles.
 */
export const ALUMNI_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the other school modules: the core RBAC layer. */
export const PLUGIN = "core.rbac" as const;
/** A body that may be absent: an empty request is read as no fields. */
export async function optionalJson(req: Request): Promise<unknown> {
  const { readJson } = await import("@/lib/api/errors");
  const text = await req.clone().text();
  return text.trim() === "" ? {} : readJson(req);
}
