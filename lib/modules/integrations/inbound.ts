import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { decryptCredential, loadKeyring, type Keyring } from "./crypto";
import { describeEvent, verifyInbound, type Scheme } from "./webhook";

/**
 * The public receiver for provider webhooks. No login: the signature is the authentication. Order matters:
 * size limit, find the endpoint (an unknown, disabled or inactive one all answer the same 404, revealing nothing), decrypt the
 * secret, verify the signature on the raw bytes, only then read the body, apply the connection's rate limit, record the event
 * once (a replay or duplicate is acknowledged but not processed again). Failures are counted and audited at a limited rate.
 */
export const MAX_BODY = 256 * 1024;
export interface InboundResult { status: number; body: Record<string, unknown>; headers?: Record<string, string> }
export async function receiveInbound(db: Rpc, endpointId: string, req: { text(): Promise<string>; headers: { get(n: string): string | null } }, o: { ring?: () => Keyring; now?: number } = {}): Promise<InboundResult> {
  const notFound: InboundResult = { status: 404, body: { error: "not_found" } };
  if (!/^[0-9a-f-]{36}$/i.test(endpointId)) return notFound;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return { status: 413, body: { error: "payload_too_large" } };
  let rt: Record<string, unknown> | null;
  try { rt = await call<Record<string, unknown> | null>(db, "int_endpoint_runtime_v1", { p_endpoint_id: endpointId }); } catch (e) { if (e instanceof RpcError && e.code === "P0404") return notFound; throw e; }
  if (!rt || rt.endpoint_status !== "active" || rt.connection_status !== "active" || !rt.secret_ciphertext) return notFound;
  const tenant = String(rt.tenant_id), scheme = rt.scheme as Scheme;
  const reject = async (reason: string, status: number): Promise<InboundResult> => { await call(db, "int_inbound_reject_v1", { p_tenant_id: tenant, p_endpoint_id: endpointId, p_reason: reason }).catch(() => {}); return { status, body: { error: reason } }; };
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY) return { status: 413, body: { error: "payload_too_large" } };
  let secret: string;
  try { secret = decryptCredential(String(rt.secret_ciphertext), tenant, String(rt.connection_id), "webhook_secret", (o.ring ?? loadKeyring)()); } catch { return reject("secret_unreadable", 503); }
  const v = verifyInbound(scheme, { rawBody: raw, headers: req.headers, secret, toleranceSeconds: Number(rt.tolerance_seconds), now: o.now });
  if (!v.ok) return reject(v.reason, 401);
  let body: unknown; try { body = JSON.parse(raw); } catch { return reject("invalid_json", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reject("invalid_json", 400);
  const ev = describeEvent(scheme, body as Record<string, unknown>, req.headers);
  if (!ev) return reject("missing_event_id", 400);
  const gate = await call<Record<string, unknown>>(db, "int_consume_v1", { p_tenant_id: tenant, p_connection_id: rt.connection_id, p_cost: 1 });
  if (!gate.allowed) return { status: 429, body: { error: "rate_limited" }, headers: { "retry-after": String(gate.retry_after_seconds ?? 60) } };
  const rec = await call<Record<string, unknown>>(db, "int_inbound_record_v1", { p_tenant_id: tenant, p_endpoint_id: endpointId, p_provider_event_id: ev.id, p_event_type: ev.type, p_payload: body });
  if (rec.ignored) return { status: 200, body: { received: true, ignored: true } };
  return { status: 200, body: { received: true, duplicate: Boolean(rec.duplicate) } };
}
