import { z } from "zod";
import { CATALOGUE } from "./catalogue";

const uuid = z.string().uuid();
const reason = z.string().trim().min(3).max(300);
const KINDS = ["payment_gateway", "settlement", "sms", "whatsapp", "email", "push", "storage", "esign", "gps", "background_verification", "malware_scan", "tls_monitor", "domain_verify", "webhook_out", "http_api"] as const;
const providerKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
export const SECRET_KINDS = ["api_key", "oauth_token", "client_secret", "basic", "webhook_secret"] as const;
const url = z.string().trim().max(300).regex(/^https:\/\//, "an https address is required");
const cfg = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 6000, "config too large");
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();

export const connectionCreate = z.object({
  provider_key: providerKey.refine((k) => CATALOGUE.some((p) => p.key === k) || k.startsWith("custom_"), "unknown provider"),
  environment: z.enum(["sandbox", "production"]), label: z.string().trim().min(3).max(80), campus_id: uuid.nullish(), base_url: url.nullish(), config: cfg.default({}),
  rate_per_minute: z.number().int().min(1).max(6000).optional(), daily_quota: z.number().int().min(1).max(1_000_000).optional(),
  /** Only for provider keys that start with "custom_". */
  kind: z.enum(["http_api", "webhook_out"]).optional(),
}).strict();
export const connectionUpdate = z.object({ label: z.string().trim().min(3).max(80).optional(), base_url: url.optional(), config: cfg.optional(), rate_per_minute: z.number().int().min(1).max(6000).optional(), daily_quota: z.number().int().min(1).max(1_000_000).optional(), expected_updated_at: z.string().datetime().optional() }).strict();
export const connectionQuery = z.object({ kind: z.enum(KINDS).optional(), status: z.enum(["draft", "pending_approval", "active", "suspended", "deactivated"]).optional(), environment: z.enum(["sandbox", "production"]).optional(), owner_module: z.string().regex(/^M[0-9]{1,2}$/).optional() }).strict();
export const connectionStatus = z.object({ action: z.enum(["activate", "suspend", "resume", "deactivate"]), reason: reason.optional() }).strict();
export const connectionDecision = z.object({ approve: z.boolean(), note: z.string().trim().min(3).max(300).optional() }).strict();
/** The secret travels in the request body once, is encrypted on the server and is never returned or logged. */
export const credentialSet = z.object({ kind: z.enum(SECRET_KINDS), secret: z.string().min(1).max(2000), expires_at: z.string().datetime().optional() }).strict();
export const credentialRevoke = z.object({ kind: z.enum(SECRET_KINDS), reason }).strict();
export const endpointCreate = z.object({ scheme: z.enum(["hmac_sha256", "razorpay", "cashfree", "meta"]), event_types: z.array(z.string().max(100)).max(30).default([]), tolerance_seconds: z.number().int().min(30).max(900).default(300) }).strict();
export const endpointStatus = z.object({ action: z.enum(["enable", "disable"]) }).strict();
export const subscriptionCreate = z.object({ name: z.string().trim().min(3).max(80), target_url: url, event_types: z.array(z.string().max(100)).min(1).max(20), payload_fields: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).max(30).default([]), campus_id: uuid.nullish() }).strict();
export const subscriptionStatus = z.object({ action: z.enum(["pause", "resume", "delete"]) }).strict();
export const deliveryQuery = z.object({ status: z.enum(["pending", "delivering", "delivered", "dead", "cancelled"]).optional(), subscription_id: uuid.optional(), connection_id: uuid.optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit, offset }).strict();
export const inboundQuery = z.object({ connection_id: uuid.optional(), status: z.enum(["accepted", "processed", "failed", "dead"]).optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit, offset }).strict();
export const reasonBody = z.object({ reason }).strict();
export const mappingSet = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/), direction: z.enum(["inbound", "outbound"]),
  rules: z.array(z.object({ from: z.string().max(80), to: z.string().max(80), transform: z.enum(["copy", "trim", "upper", "lower", "number", "boolean", "date_iso", "default", "map", "phone_in"]).optional(), values: z.record(z.string(), z.unknown()).optional(), default: z.unknown().optional(), required: z.boolean().optional() }).strict()).min(1).max(60),
}).strict();
export const mappingPreview = z.object({ rules: mappingSet.shape.rules, sample: z.record(z.string(), z.unknown()) }).strict();
export const syncSet = z.object({ name: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/), resource: z.string().regex(/^[a-z][a-z0-9_.]{2,59}$/), direction: z.enum(["pull", "push"]), schedule_minutes: z.number().int().min(15).max(43200).nullish(), mapping_name: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/).nullish(), status: z.enum(["active", "paused"]).default("active") }).strict();
export const eventsQuery = z.object({ connection_id: uuid.optional(), category: z.enum(["connection", "credential", "webhook", "subscription", "delivery", "mapping", "sync", "health", "security", "quota"]).optional(), action: z.string().max(60).optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit, offset }).strict();
export const incidentQuery = z.object({ connection_id: uuid.optional(), status: z.enum(["open", "resolved"]).optional(), limit, offset }).strict();
export const usageQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }).strict();
