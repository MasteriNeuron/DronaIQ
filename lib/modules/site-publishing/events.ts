import { call, type Rpc } from "@/lib/db/rpc";
import type { EventHandler } from "@/core/events/processor";

const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Wraps the Admissions CRM lead handler so the website's receipt follows the outcome: delivered once the CRM has the lead,
 * failed (with a short error) otherwise. The error is rethrown so the outbox keeps its own retry and dead-letter behaviour.
 * Events from before the receipt table existed carry no submission id and pass straight through.
 */
export function withSubmissionReceipt(db: Rpc, inner: EventHandler): EventHandler {
  return async (ev) => {
    const id = str(ev.payload.submission_id);
    try {
      await inner(ev);
    } catch (e) {
      if (id) await call(db, "site_enquiry_mark", { p_submission: id, p_ok: false, p_error: e instanceof Error ? e.message : "error", p_lead: null }).catch(() => undefined);
      throw e;
    }
    if (id) await call(db, "site_enquiry_mark", { p_submission: id, p_ok: true, p_error: null, p_lead: null });
  };
}

export interface PublicCache {
  /** Refresh the school's cached pages. Must throw on failure so the outbox retries; must be safe to repeat. */
  invalidate(target: { tenantId: string; slug: string; pageSlug: string }): Promise<void>;
}

/**
 * Consumers for the website's own events. A cache failure never touches the published database state: the event is retried
 * with the outbox's bounded backoff and ends up dead-lettered (visible to operators) if the provider stays down.
 */
export function buildSiteEventHandlers(cache: PublicCache, tenantSlug: (tenantId: string) => Promise<string | null>): Record<string, EventHandler> {
  const run: EventHandler = async (ev) => {
    const slug = await tenantSlug(ev.tenant_id);
    if (!slug) return; // school removed since the event was written: nothing to refresh
    await cache.invalidate({ tenantId: ev.tenant_id, slug, pageSlug: str(ev.payload.slug) });
  };
  return { "website.page.published": run, "website.page.unpublished": run, "website.page.expired": run };
}

/** Next.js path revalidation, plus an optional Cloudflare purge of the exact URLs when the zone credentials are configured. */
export function createPublicCache(deps: {
  revalidatePath: (p: string) => void;
  publicHosts: (tenantId: string, slug: string) => Promise<string[]>;
  cloudflare?: { zoneId: string; token: string; fetch?: typeof fetch };
}): PublicCache {
  return {
    async invalidate({ tenantId, slug, pageSlug }) {
      const path = pageSlug ? `/${pageSlug}` : "/";
      deps.revalidatePath(`/sites/${slug}${pageSlug ? path : ""}`);
      deps.revalidatePath(`/s/${slug}${pageSlug ? path : ""}`);
      const cf = deps.cloudflare;
      if (!cf) return;
      const hosts = await deps.publicHosts(tenantId, slug);
      if (hosts.length === 0) return;
      const files = hosts.flatMap((h) => [`https://${h}${path}`, ...(pageSlug ? [] : [`https://${h}/`])]).slice(0, 30);
      const res = await (cf.fetch ?? fetch)(`https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/purge_cache`, {
        method: "POST", headers: { Authorization: `Bearer ${cf.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ files }),
      });
      if (!res.ok) throw new Error(`cdn purge failed (${res.status})`);
    },
  };
}
