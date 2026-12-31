import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHostelService } from "./service";

export const hostelFor = () => createHostelService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every hostel route needs a signed-in member of the school. These two permissions are held by every staff role, parents and students; they are the door,
 * not the authority. The database then checks the person's real role, the hostel they are assigned to, their campus and (for families) M4's verified link.
 */
export const HOSTEL_PERM = ["notifications:read", "portal:read"] as const;
export const PLUGIN = "core.rbac" as const;
/** A body that may be absent: an empty request is read as no fields. */
export async function optionalJson(req: Request): Promise<unknown> {
  const { readJson } = await import("@/lib/api/errors");
  const text = await req.clone().text();
  return text.trim() === "" ? {} : readJson(req);
}
