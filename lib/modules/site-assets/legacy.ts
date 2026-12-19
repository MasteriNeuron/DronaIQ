import { call, type Rpc } from "@/lib/db/rpc";
import type { Actor } from "./service";

/**
 * Per-school cutover of legacy public files (files that sit in the public folder without an approved asset behind them).
 * Every step is a principal-only database function; this wrapper only carries the actor and the school from the session.
 *   inventory -> plan -> execute (queues the storage move) -> [worker verifies] -> verified, or rollback (bytes only).
 */
export function createLegacyCutoverService(db: Rpc) {
  const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });
  return {
    inventory: (c: Actor) => call<{ media: unknown[]; announcements: unknown[]; logo_needs_reupload: string | null }>(db, "site_legacy_cutover_inventory", a(c)),
    status: (c: Actor) => call<{ exposed_now: number; runs: unknown[] }>(db, "site_legacy_cutover_status", a(c)),
    plan: (c: Actor) => call<string>(db, "site_legacy_cutover_plan", a(c)),
    execute: (c: Actor, run: string) => call<number>(db, "site_legacy_cutover_execute", { ...a(c), p_run: run }),
    cancel: (c: Actor, run: string) => call<void>(db, "site_legacy_cutover_cancel", { ...a(c), p_run: run }),
    rollback: (c: Actor, run: string, reason: string, acknowledgeExposure: boolean) =>
      call<void>(db, "site_legacy_cutover_rollback", { ...a(c), p_run: run, p_reason: reason, p_acknowledge_exposure: acknowledgeExposure }),
  };
}
