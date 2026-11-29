import { z } from "zod";
import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import { authenticateRequest, extractCredential, resolveEntityId } from "@/lib/security/integrationKeys";
import { createRateLimiter, rateLimitHeaders } from "@/lib/security/rateLimiter";
import type { JsonResult } from "@/modules/transport/gpsHandler";

export interface TallyRequest { method: string; op: "sync" | "report"; url: URL; headers: { get(name: string): string | null }; rawBody: string; ip: string }
export interface TallyDeps {
  db: Rpc;
  requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown>;
  masterSecret: string | undefined;
  now?: () => number;
}

const Report = z.object({
  item_id: z.string().uuid(),
  ok: z.boolean(),
  error: z.string().max(1000).optional(),
  response: z.string().max(4000).optional(),
  ledger_names: z.record(z.string().uuid(), z.string().max(200)).optional(),
});

interface ClaimedItem { id: string; seq: number; kind: string; guid: string; payload: Record<string, unknown>; attempts: number }
interface LedgerRef { guid: string; name: string; parent: string }

/** The Windows agent's only door into DronaIQ. The connector id in the token locates the school; the school is never taken from the request body. */
export function createTallyHandler(deps: TallyDeps) {
  const now = deps.now ?? Date.now;
  const perConnector = createRateLimiter({ limit: 60, windowMs: 60_000, now });
  const perIp = createRateLimiter({ limit: 300, windowMs: 60_000, now });
  const authFail = createRateLimiter({ limit: 20, windowMs: 10 * 60_000, now });
  const json = (status: number, body: unknown, headers: Record<string, string> = {}): JsonResult => ({ status, body, headers: { "Cache-Control": "no-store", ...headers } });

  return async function handle(req: TallyRequest): Promise<JsonResult> {
    const ipRl = perIp.check(`ip:${req.ip}`);
    if (!ipRl.allowed) return json(429, { error: "rate_limited" }, rateLimitHeaders(ipRl));
    if (req.rawBody.length > 200_000) return json(413, { error: "payload_too_large" });
    const deny = () => { const f = authFail.check(`fail:${req.ip}`); return f.allowed ? json(401, { error: "unauthorized" }) : json(429, { error: "rate_limited" }, rateLimitHeaders(f)); };

    const connectorId = resolveEntityId(req.headers.get("x-connector-id"), extractCredential(req.headers, req.url));
    if (!connectorId) return deny();
    const c = rows<{ tenant_id: string; status: string; key_version: number }>(await call(deps.db, "tally_connector_lookup", { p_connector_id: connectorId }))[0];
    if (!c || c.status !== "active") return deny();
    if (!authenticateRequest({ master: deps.masterSecret, scope: "tally", tenantId: c.tenant_id, entityId: connectorId, keyVersion: Number(c.key_version), headers: req.headers, url: req.url, rawBody: req.rawBody, nowMs: now() })) return deny();

    const rl = perConnector.check(`conn:${connectorId}`);
    if (!rl.allowed) return json(429, { error: "rate_limited" }, rateLimitHeaders(rl));
    const tenantId = c.tenant_id;
    try { await deps.requirePlugin(tenantId, "tally_connector"); } catch { return json(403, { error: "forbidden" }); }

    try {
      if (req.op === "sync" && req.method === "GET") {
        const limit = Math.min(Math.max(Number(req.url.searchParams.get("limit") ?? 10) || 10, 1), 25);
        const items = rows<ClaimedItem>(await call(deps.db, "tally_claim", {
          p_tenant_id: tenantId, p_connector_id: connectorId, p_limit: limit, p_lease_seconds: 300, p_agent_version: req.headers.get("x-agent-version")?.slice(0, 40) ?? null }))
          .sort((a, b) => Number(a.seq) - Number(b.seq));
        // Attach the ledger masters each voucher refers to, so the agent never has to guess names.
        const guids = [...new Set(items.flatMap((i) => [i.payload.party_guid, i.payload.account_guid].filter((g): g is string => typeof g === "string")))];
        const names = guids.length ? rows<{ tally_guid: string; tally_name: string; parent_group: string }>(await call(deps.db, "tally_ledger_names", { p_tenant_id: tenantId, p_guids: guids })) : [];
        const ref = new Map<string, LedgerRef>(names.map((n) => [n.tally_guid, { guid: n.tally_guid, name: n.tally_name, parent: n.parent_group }]));
        return json(200, { items: items.map((i) => ({ id: i.id, kind: i.kind, guid: i.guid, attempts: Number(i.attempts), payload: i.payload,
          party: ref.get(String(i.payload.party_guid)) ?? null, account: ref.get(String(i.payload.account_guid)) ?? null })) });
      }
      if (req.op === "report" && req.method === "POST") {
        let body;
        try { body = Report.safeParse(JSON.parse(req.rawBody)); } catch { return json(400, { error: "invalid_json" }); }
        if (!body.success) return json(400, { error: "invalid_payload" });
        const status = await call<string>(deps.db, "tally_report", {
          p_tenant_id: tenantId, p_connector_id: connectorId, p_item_id: body.data.item_id, p_ok: body.data.ok,
          p_error: body.data.error ?? null, p_response: body.data.response ?? null, p_ledger_names: body.data.ledger_names ?? {} });
        return json(200, { status });
      }
      return json(405, { error: "method_not_allowed" });
    } catch (e) {
      if (e instanceof RpcError && (e.code === SQLSTATE.notEntitled || e.code === SQLSTATE.notFound)) return json(e.code === SQLSTATE.notFound ? 404 : 403, { error: "not_found_or_forbidden" });
      return json(500, { error: "retry" });
    }
  };
}
