import { call, type Rpc } from "@/lib/db/rpc";
export interface Actor { tenantId: string; userId: string }
const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });

export function createSiteAnalyticsService(db: Rpc) {
  return {
    settings: (c: Actor) => call<{ mode: string; retention_days: number }>(db, "site_analytics_settings_get", a(c)),
    setSettings: (c: Actor, mode: string, retention: number) => call<void>(db, "site_analytics_settings_set", { ...a(c), p_mode: mode, p_retention: retention }),
    summary: (c: Actor, from: string, to: string) => call<Record<string, unknown>>(db, "site_analytics_summary", { ...a(c), p_from: from, p_to: to }),
    top: (c: Actor, dimension: string, from: string, to: string, limit = 10) => call<unknown[]>(db, "site_analytics_top", { ...a(c), p_dimension: dimension, p_from: from, p_to: to, p_limit: limit }),
    record: (i: { tenantId: string; event: string; page: string; referrerHost: string; source: string; medium: string; campaign: string; device: string; visitor: string | null; consent: boolean | null }) =>
      call<string>(db, "site_analytics_record", { p_tenant: i.tenantId, p_event: i.event, p_page_slug: i.page, p_referrer_host: i.referrerHost, p_utm_source: i.source, p_utm_medium: i.medium, p_utm_campaign: i.campaign, p_device: i.device, p_visitor_hash: i.visitor, p_consent: i.consent }),
    purge: () => call<Record<string, number>>(db, "site_analytics_purge", {}),
  };
}
