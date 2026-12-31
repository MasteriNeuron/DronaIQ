import type { Scheme } from "./webhook";

/**
 * The provider catalogue: what M30 knows about each kind of external provider, who owns it and what contract it follows. It is
 * code, not data, so a school cannot add a provider or widen an allowed host. Three honest statuses:
 *   adapter_ready    M30's own connector can call it and verify its webhooks (still unverified against the real vendor in this build)
 *   contract_only    a documented request/response contract; no real vendor is wired. Mocks prove the contract, nothing more.
 *   managed_by_owner the owning module already runs it (own config, own queue); M30 documents the contract and does not duplicate it.
 */
export type ProviderStatus = "adapter_ready" | "contract_only" | "managed_by_owner";
export type Kind = "payment_gateway" | "settlement" | "sms" | "whatsapp" | "email" | "push" | "storage" | "esign" | "gps" | "background_verification" | "malware_scan" | "tls_monitor" | "domain_verify" | "webhook_out" | "http_api";
export type AuthType = "api_key" | "basic" | "oauth_token" | "client_secret" | "none";
export interface Operation { name: string; method: "GET" | "POST"; path: string; request: string; response: string }
export interface Provider {
  key: string; name: string; kind: Kind; owner: string; status: ProviderStatus; auth: AuthType[];
  /** Exact hosts (or "*.suffix") a connection's address may use, per environment. null = the school supplies a public https address. */
  hosts: { sandbox: readonly string[] | null; production: readonly string[] | null };
  inbound: Scheme | null;
  requiredConfig: readonly string[];
  test: { mode: "probe" | "reachability" | "none"; path?: string };
  operations: readonly Operation[];
  notes: string;
}
const GENERIC_ERRORS = "401/403 credentials refused, 404 unknown resource, 408/429/5xx retried with back-off, other 4xx permanent";

export const CATALOGUE: readonly Provider[] = [
  { key: "razorpay", name: "Razorpay", kind: "payment_gateway", owner: "M11", status: "adapter_ready", auth: ["basic"], hosts: { sandbox: ["api.razorpay.com"], production: ["api.razorpay.com"] }, inbound: "razorpay", requiredConfig: [],
    test: { mode: "probe", path: "/v1/payments?count=1" }, operations: [],
    notes: "Test and live use the same host; the key itself (rzp_test_ / rzp_live_) selects the mode. M11 keeps creating orders and settling payments; M30 holds credentials and verifies webhooks (same verifier M11 uses). Not verified against the real vendor." },
  { key: "cashfree", name: "Cashfree", kind: "payment_gateway", owner: "M11", status: "adapter_ready", auth: ["client_secret"], hosts: { sandbox: ["sandbox.cashfree.com"], production: ["api.cashfree.com"] }, inbound: "cashfree", requiredConfig: [],
    test: { mode: "reachability" }, operations: [], notes: "Reachability only: no authenticated probe operation is assumed. Webhook verification reuses M11's Cashfree verifier. Not verified against the real vendor." },
  { key: "settlement_bank", name: "Settlement report API", kind: "settlement", owner: "M11", status: "contract_only", auth: ["api_key", "oauth_token"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [],
    test: { mode: "probe", path: "/health" },
    operations: [{ name: "settlements.list", method: "GET", path: "/settlements?from=&to=", request: "query: from, to (ISO dates)", response: "{ settlements: [{ id, amount_minor, currency, settled_at, reference }] }" }],
    notes: "Contract for a bank or gateway settlement feed. M11 owns reconciliation and M12 owns posting; M30 only fetches and hands the rows over." },
  { key: "msg91", name: "MSG91 (SMS, DLT)", kind: "sms", owner: "M18", status: "managed_by_owner", auth: ["api_key"], hosts: { sandbox: null, production: ["control.msg91.com", "api.msg91.com"] }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "none" }, operations: [],
    notes: "M18 sends through its own outbox (comms_outbox_enqueue_v1) and keeps its keys in comms_channel_configs. Not duplicated here." },
  { key: "meta_whatsapp", name: "WhatsApp Cloud API", kind: "whatsapp", owner: "M18", status: "managed_by_owner", auth: ["oauth_token"], hosts: { sandbox: null, production: ["graph.facebook.com"] }, inbound: "meta", requiredConfig: [], test: { mode: "none" }, operations: [],
    notes: "M18 owns sending and its webhook (app/api/webhooks/whatsapp). M30's meta scheme is the same verifier for school-level endpoints." },
  { key: "resend", name: "Resend (email)", kind: "email", owner: "M18", status: "managed_by_owner", auth: ["api_key"], hosts: { sandbox: null, production: ["api.resend.com"] }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "none" }, operations: [], notes: "Owned by M18." },
  { key: "web_push", name: "Web and phone push", kind: "push", owner: "M18", status: "managed_by_owner", auth: ["api_key"], hosts: { sandbox: null, production: null }, inbound: null, requiredConfig: [], test: { mode: "none" }, operations: [], notes: "Owned by M18 (push subscriptions and delivery)." },
  { key: "gps_partner", name: "GPS tracker partner", kind: "gps", owner: "M15", status: "managed_by_owner", auth: ["api_key"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "none" }, operations: [],
    notes: "M15 ingests positions at /api/integrations/gps/[tenantSlug]/ingest with derived credentials (lib/security/integrationKeys.ts, scope gps). Not duplicated here." },
  { key: "object_storage", name: "Private object storage (S3 compatible)", kind: "storage", owner: "M25", status: "managed_by_owner", auth: ["api_key"], hosts: { sandbox: null, production: null }, inbound: null, requiredConfig: [], test: { mode: "none" }, operations: [],
    notes: "M25 owns document storage, signed access and the vault (lib/modules/documents/storage.ts)." },
  { key: "esign_provider", name: "Digital signature provider", kind: "esign", owner: "M25", status: "contract_only", auth: ["api_key", "oauth_token"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "probe", path: "/health" },
    operations: [{ name: "sign", method: "POST", path: "/sign", request: "{ document_sha256, signer_ref, reason }", response: "{ signature_id, signed_at, certificate_serial }" }],
    notes: "Matches M25's SignatureProvider contract (lib/modules/certificates/signature-adapter.ts). M25 stays fail-closed until a real provider is configured." },
  { key: "malware_scanner", name: "Website malware scanner", kind: "malware_scan", owner: "M1", status: "contract_only", auth: ["api_key"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "probe", path: "/health" },
    operations: [{ name: "scan", method: "POST", path: "/scan", request: "{ url }", response: "{ status: 'clean' | 'infected' | 'error', findings: [{ type, detail }], scanned_at }" }],
    notes: "No real scanner is chosen. The contract is fixed so any vendor can sit behind a thin adapter; a mock proves the contract." },
  { key: "tls_monitor", name: "TLS certificate monitor", kind: "tls_monitor", owner: "M1", status: "contract_only", auth: ["api_key", "none"], hosts: { sandbox: null, production: null }, inbound: null, requiredConfig: [], test: { mode: "probe", path: "/health" },
    operations: [{ name: "tls.check", method: "POST", path: "/tls/check", request: "{ host }", response: "{ valid: boolean, expires_at, issuer, days_left }" }], notes: "Contract only." },
  { key: "domain_verifier", name: "Domain ownership verifier", kind: "domain_verify", owner: "M1", status: "contract_only", auth: ["api_key", "none"], hosts: { sandbox: null, production: null }, inbound: null, requiredConfig: [], test: { mode: "probe", path: "/health" },
    operations: [{ name: "domain.verify", method: "POST", path: "/domains/verify", request: "{ domain, token }", response: "{ verified: boolean, method: 'dns_txt' | 'http_file', checked_at }" }], notes: "Contract only." },
  { key: "bgv_provider", name: "Background verification provider", kind: "background_verification", owner: "M14", status: "contract_only", auth: ["api_key", "oauth_token"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "probe", path: "/health" },
    operations: [
      { name: "check.create", method: "POST", path: "/checks", request: "{ reference, subject: { name, dob }, checks: ['identity'|'address'|'education'|'criminal'] }", response: "{ check_id, status: 'queued' }" },
      { name: "check.get", method: "GET", path: "/checks/{check_id}", request: "-", response: "{ check_id, status: 'queued'|'in_progress'|'complete'|'failed', result?: 'clear'|'consider' }" }],
    notes: "No vendor chosen. M14 owns the decision and the consent; M30 only carries the call. Personal data leaves the system only inside an explicit M14 request." },
  { key: "generic_webhook_out", name: "Outbound webhook", kind: "webhook_out", owner: "M30", status: "adapter_ready", auth: ["none"], hosts: { sandbox: null, production: null }, inbound: null, requiredConfig: [], test: { mode: "none" }, operations: [],
    notes: "Delivers school events to an https URL, signed with a webhook secret. Also how M29 reaches an external system: emit a wf.* event and subscribe to it." },
  { key: "generic_http", name: "Generic HTTPS API", kind: "http_api", owner: "M30", status: "adapter_ready", auth: ["api_key", "basic", "oauth_token", "client_secret"], hosts: { sandbox: null, production: null }, inbound: "hmac_sha256", requiredConfig: [], test: { mode: "reachability" }, operations: [],
    notes: "A school-owned API. Calls go through the same address, rate and credential rules as every other provider." },
] as const;

export const providerOf = (key: string) => CATALOGUE.find((p) => p.key === key);
export const ERRORS = GENERIC_ERRORS;
/** Public view: nothing here is secret; it is the same for every school. */
export const publicProvider = (p: Provider) => ({ key: p.key, name: p.name, kind: p.kind, owner_module: p.owner, status: p.status, auth_types: p.auth, inbound_scheme: p.inbound, hosts: p.hosts, test: p.test.mode, operations: p.operations, notes: p.notes });

export function hostsFor(p: Provider, env: "sandbox" | "production"): readonly string[] | null { return p.hosts[env]; }
