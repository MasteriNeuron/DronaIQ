import { call, type Rpc } from "@/lib/db/rpc";
import type { DnsPort, TlsPort } from "./ports";

export interface Actor { tenantId: string; userId: string }
const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });
interface Due { tenant_id: string; id: string; hostname: string; status: string; verification_token: string }

export const verificationName = (host: string) => `_dronaiq-verify.${host}`;
export const verificationValue = (token: string) => `dronaiq-site-verification=${token}`;

/** Staff side of custom domains (migration 070). Rules, permissions, history and audit live in the database. */
export function createSiteDomainsService(db: Rpc, ports: { dns: DnsPort; tls: TlsPort }) {
  /** One observation round for one domain. Checks only what the domain's current step needs; undeterminable answers are reported as not checked. */
  async function checkOne(d: Due): Promise<string> {
    let ownership: boolean | null = null; let routing: boolean | null = null; let tls: string | null = null; let expires: string | null = null; let error: string | null = null;
    if (d.status === "pending_verification" || d.status === "active") {
      const txt = await ports.dns.txt(verificationName(d.hostname));
      if (txt === null) error = "dns_error";
      else { ownership = txt.includes(verificationValue(d.verification_token)); if (!ownership) error = txt.some((t) => t.startsWith("dronaiq-site-verification=")) ? "txt_mismatch" : "txt_missing"; }
    }
    if (d.status !== "pending_verification") {
      routing = await ports.dns.routesToPlatform(d.hostname);
      if (routing === null) error = error ?? "dns_error";
      else if (routing === false) error = error ?? "routing_wrong";
    }
    if (d.status === "tls_pending" || d.status === "active") {
      const t = await ports.tls.status(d.hostname);
      if (t.state === "issued") { tls = "issued"; expires = t.expiresAt; }
      else { tls = t.state; if (t.state === "failed") error = error ?? "tls_issue_failed"; if (t.state === "unavailable") error = error ?? "tls_provider_unavailable"; }
    }
    // An undeterminable routing answer must not count against an active domain.
    return call<string>(db, "site_domain_apply_check", { p_domain: d.id, p_ownership: ownership, p_routing: routing, p_tls: tls, p_tls_expires: expires, p_error: error, p_detail: {} });
  }
  return {
    register: (c: Actor, hostname: string) => call<Record<string, unknown>>(db, "site_domain_register", { ...a(c), p_hostname: hostname }),
    list: (c: Actor) => call<unknown[]>(db, "site_domain_list", a(c)),
    history: (c: Actor, id: string) => call<unknown[]>(db, "site_domain_history", { ...a(c), p_domain: id }),
    remove: (c: Actor, id: string, reason?: string) => call<void>(db, "site_domain_remove", { ...a(c), p_domain: id, p_reason: reason ?? null }),
    setPrimary: (c: Actor, id: string) => call<void>(db, "site_domain_set_primary", { ...a(c), p_domain: id }),
    retry: (c: Actor, id: string) => call<string>(db, "site_domain_retry", { ...a(c), p_domain: id }),
    health: (c: Actor) => call<Record<string, unknown>>(db, "site_domain_health", a(c)),
    /** Scheduled. Claims due domains with a lease, checks each, and lapses unproven claims. One failing domain never stops the rest. */
    async runChecks(limit = 25) {
      const due = await call<Due[]>(db, "site_domain_claim_due", { p_limit: limit });
      let ok = 0, failed = 0;
      for (const d of due ?? []) { try { await checkOne(d); ok++; } catch { failed++; } }
      const expired = await call<number>(db, "site_domain_expire_pending", { p_limit: 100 });
      return { checked: ok, errors: failed, expired };
    },
    resolveHost: (host: string) => call<unknown[]>(db, "site_domain_resolve", { p_host: host }),
  };
}
