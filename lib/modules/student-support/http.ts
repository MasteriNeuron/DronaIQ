import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createStudentSupportService } from "./service";

export const supportFor = () => createStudentSupportService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every Module 34 route needs a signed-in member of the school. These two permissions are held by staff, parents and students; they are the door, not the authority.
 * The database then checks the person's real duty (a support or safeguarding duty given by the school, not a teaching or administrative role), their campus (M28)
 * and, for every case and profile, that this person is allowed that exact record. A concern can be raised by anyone in the school; nothing else is open to everyone.
 */
export const SUPPORT_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the other school modules: the core RBAC layer. */
export const PLUGIN = "core.rbac" as const;
/** A body that may be absent: an empty request is read as no fields. */
export async function optionalJson(req: Request): Promise<unknown> {
  const { readJson } = await import("@/lib/api/errors");
  const text = await req.clone().text();
  return text.trim() === "" ? {} : readJson(req);
}
