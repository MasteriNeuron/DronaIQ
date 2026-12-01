import "server-only";
import { supabaseTenantStore } from "@/lib/tenant/store";
import type { TenantRecord } from "@/lib/tenant/types";

/**
 * A school's own record (name, slug, status, theme) changes rarely but is read on almost every signed-in request.
 * In production it is kept for a few seconds in this process, and concurrent readers share one database call, so a page
 * that fires several API calls at once does not look the same school up again and again. Suspension still takes effect
 * within the TTL. Memberships and roles are never cached here: access decisions always read them fresh.
 */
const TTL_MS = 15_000;
const enabled = () => process.env.NODE_ENV === "production";
const cache = new Map<string, { at: number; value: Promise<TenantRecord | null> }>();

export function tenantById(id: string): Promise<TenantRecord | null> {
  if (!enabled()) return supabaseTenantStore.findTenantById(id);
  const now = Date.now();
  const hit = cache.get(id);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const value = supabaseTenantStore.findTenantById(id);
  cache.set(id, { at: now, value });
  // a failed lookup is never kept
  value.catch(() => { if (cache.get(id)?.value === value) cache.delete(id); });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return value;
}

export function invalidateTenantMemo(id?: string) {
  if (id) cache.delete(id);
  else cache.clear();
}
