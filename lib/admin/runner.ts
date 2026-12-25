import { RpcError, SQLSTATE } from "@/lib/db/rpc";
import { EntitlementError } from "@/lib/entitlements/guard";
import type { PluginKey } from "@/lib/plugins/keys";
import { UserError } from "./errors";
import { authorizeAction, type AdminContext } from "./access";
import type { Capability } from "./roles";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export interface RunnerDeps {
  getContext(): Promise<AdminContext | null>;
  requirePlugin(tenantId: string, plugin: PluginKey): Promise<unknown>;
  /** Extra roles and temporary grants (lib/authz): asked only when the main role says no; can only add rights. */
  principalAllows?(ctx: AdminContext, cap: Capability): Promise<boolean>;
}

/** Friendly, non-leaky messages: the raw database error never reaches the browser. */
export function describeError(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof EntitlementError) return "This module is not enabled for your school.";
  if (e instanceof RpcError) {
    if (e.code === SQLSTATE.notEntitled) return "This module is not enabled for your school.";
    if (e.code === SQLSTATE.notFound) return "That record no longer exists.";
    if (e.code === SQLSTATE.insufficient) return "Not enough prepaid balance.";
    if (e.code === "22023" || e.code === "23514" || e.code === "23505" || e.code === "22P02") return "Some details are not valid. Please check and try again.";
    if (e.code === SQLSTATE.noticePending) return "Publish a consent notice for this purpose first.";
  }
  return "Something went wrong. Please try again.";
}

/**
 * Wraps every mutating server action. Order matters: signed-in admin -> role capability -> plugin (checked again against the
 * database, not the cached nav state) -> the work, always with the tenant from the verified session, never from the request.
 */
export function createActionRunner(deps: RunnerDeps) {
  return async function run<T>(cap: Capability, plugin: PluginKey | undefined, work: (ctx: AdminContext) => Promise<T>): Promise<ActionResult<T>> {
    const ctx = await deps.getContext();
    if (!ctx) return fail("Please sign in again.");
    let auth = authorizeAction(ctx, cap, plugin);
    if (!auth.ok && auth.reason === "forbidden_role" && deps.principalAllows && (await deps.principalAllows(ctx, cap).catch(() => false))) {
      auth = plugin && !ctx.active.has(plugin) ? { ok: false, reason: "plugin_locked" } : { ok: true };
    }
    if (!auth.ok) return fail(auth.reason === "forbidden_role" ? "Your role cannot do this." : "This module is not enabled for your school.");
    try {
      if (plugin) await deps.requirePlugin(ctx.tenantId, plugin);
      return { ok: true, data: await work(ctx) };
    } catch (e) {
      return fail(describeError(e));
    }
  };
}
