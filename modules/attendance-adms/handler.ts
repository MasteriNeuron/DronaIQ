import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import { authenticateRequest } from "@/lib/security/integrationKeys";
import { createRateLimiter, rateLimitHeaders, type RateLimiterOptions } from "@/lib/security/rateLimiter";
import { ACCEPTED_TABLES, handshakeResponse, parseAdmsQuery, parseAttlog } from "./protocol";

export type AdmsOp = "cdata" | "getrequest" | "devicecmd";
export interface AdmsRequest { method: string; op: AdmsOp; tenantSlug: string; url: URL; headers: { get(name: string): string | null }; rawBody: string; ip: string }
export interface AdmsResult { status: number; body: string; headers?: Record<string, string> }

export interface AdmsDeps {
  db: Rpc;
  findTenantBySlug: (slug: string) => Promise<{ id: string; status: string } | null>;
  requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown>;
  masterSecret: string | undefined;
  hashIp: (ip: string) => string;
  now?: () => number;
  limits?: { perDevice?: Pick<RateLimiterOptions, "limit" | "windowMs">; perIp?: Pick<RateLimiterOptions, "limit" | "windowMs">; authFailures?: Pick<RateLimiterOptions, "limit" | "windowMs"> };
}

const MAX_BODY = 1_000_000;
const text = (status: number, body: string, headers: Record<string, string> = {}): AdmsResult => ({ status, body, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", ...headers } });

/**
 * ADMS push receiver. Order matters: cheap IP limit -> tenant -> registered device -> credential -> per-device limit -> plugin -> work.
 * Every authentication failure looks identical (401) so tenants and serial numbers cannot be enumerated.
 */
export function createAdmsHandler(deps: AdmsDeps) {
  const now = deps.now ?? Date.now;
  const lim = deps.limits ?? {};
  const perDevice = createRateLimiter({ limit: lim.perDevice?.limit ?? 120, windowMs: lim.perDevice?.windowMs ?? 60_000, now });
  const perIp = createRateLimiter({ limit: lim.perIp?.limit ?? 600, windowMs: lim.perIp?.windowMs ?? 60_000, now });
  const authFail = createRateLimiter({ limit: lim.authFailures?.limit ?? 20, windowMs: lim.authFailures?.windowMs ?? 10 * 60_000, now });

  return async function handle(req: AdmsRequest): Promise<AdmsResult> {
    const ipRl = perIp.check(`ip:${req.ip}`);
    if (!ipRl.allowed) return text(429, "Too many requests", rateLimitHeaders(ipRl));
    if (req.rawBody.length > MAX_BODY) return text(413, "Payload too large");

    const deny = (): AdmsResult => {
      const f = authFail.check(`fail:${req.ip}`);
      return f.allowed ? text(401, "Unauthorized") : text(429, "Too many requests", rateLimitHeaders(f));
    };

    const q = parseAdmsQuery(req.url);
    const tenant = await deps.findTenantBySlug(req.tenantSlug);
    if (!q.serial || !tenant || tenant.status === "suspended") return deny();

    const device = rows<{ id: string; status: string; key_version: number; last_stamp: number; entitled: boolean }>(
      await call(deps.db, "adms_device_lookup", { p_tenant_id: tenant.id, p_serial: q.serial }))[0];
    if (!device || device.status !== "active") return deny();
    const ok = authenticateRequest({ master: deps.masterSecret, scope: "adms", tenantId: tenant.id, entityId: device.id, keyVersion: Number(device.key_version),
      headers: req.headers, url: req.url, rawBody: req.rawBody, nowMs: now() });
    if (!ok) return deny();

    const devRl = perDevice.check(`dev:${tenant.id}:${q.serial}`);
    if (!devRl.allowed) return text(429, "Too many requests", rateLimitHeaders(devRl));

    try { await deps.requirePlugin(tenant.id, "attendance_adms"); } catch { return text(403, "Forbidden"); }

    try {
      await call(deps.db, "adms_touch", { p_tenant_id: tenant.id, p_device_id: device.id, p_ip_hash: deps.hashIp(req.ip), p_firmware: q.firmware, p_push_ver: q.pushVer });

      if (req.op !== "cdata") return text(200, "OK"); // heartbeat / command poll: nothing to do, no pending commands are ever issued

      if (req.method === "GET") return text(200, handshakeResponse(q.serial, Number(device.last_stamp)));
      if (req.method !== "POST") return text(405, "Method not allowed");

      if (!q.table || !ACCEPTED_TABLES.has(q.table)) return text(200, "OK"); // templates / user records: acknowledged, never read or stored
      const parsed = parseAttlog(req.rawBody);
      if (parsed.punches.length === 0) return text(200, `OK:0`);
      const r = rows<{ accepted: number; duplicates: number; rejected: number }>(await call(deps.db, "adms_ingest_punches", {
        p_tenant_id: tenant.id, p_device_id: device.id, p_punches: parsed.punches, p_stamp: q.stamp }))[0]!;
      // The device deletes its buffer on "OK": duplicates are fine (already stored), so always acknowledge what we parsed.
      return text(200, `OK:${Number(r.accepted) + Number(r.duplicates)}`);
    } catch (e) {
      if (e instanceof RpcError && (e.code === SQLSTATE.notEntitled || e.code === "P0404")) return text(403, "Forbidden");
      return text(500, "Retry"); // device keeps its buffer and re-sends: ingestion is idempotent
    }
  };
}
