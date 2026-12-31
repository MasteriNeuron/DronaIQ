"use client";

export type SecretKind = "api_key" | "oauth_token" | "client_secret" | "basic" | "webhook_secret";

export interface CatalogueItem {
  key: string;
  name?: string;
  label?: string;
  kind: string;
  owner_module?: string;
  description?: string;
}

export interface ConnectionRow {
  id: string;
  provider_key: string;
  environment: "sandbox" | "production";
  label: string;
  status: "draft" | "pending_approval" | "active" | "suspended" | "deactivated";
  kind?: string;
  campus_id?: string | null;
  base_url?: string | null;
  rate_per_minute?: number | null;
  daily_quota?: number | null;
  updated_at?: string;
}

export interface CredentialMetaRow {
  id?: string;
  kind: SecretKind;
  status?: string;
  key_hint?: string | null;
  rotated_at?: string | null;
  expires_at?: string | null;
}

export interface EndpointRow {
  id: string;
  connection_id?: string;
  scheme: string;
  status?: string;
  event_types?: string[];
  tolerance_seconds?: number;
}

export interface SubscriptionRow {
  id: string;
  connection_id?: string;
  name: string;
  target_url: string;
  status?: string;
  event_types?: string[];
}

export interface DeliveryRow {
  id: string;
  subscription_id?: string;
  connection_id?: string;
  event_type?: string;
  status: string;
  attempts?: number;
  created_at?: string;
}

export interface InboundRow {
  id: string;
  connection_id?: string;
  event_type?: string;
  status: string;
  received_at?: string;
}

export interface SyncJobRow {
  id: string;
  connection_id?: string;
  name: string;
  resource: string;
  direction: "pull" | "push";
  schedule_minutes?: number | null;
  status: string;
}

export interface SyncRunRow {
  id: string;
  status: string;
  started_at?: string;
  finished_at?: string;
  records_processed?: number;
}

export interface IncidentRow {
  id: string;
  connection_id?: string;
  status: string;
  summary?: string;
  severity?: string;
  created_at?: string;
}

export interface EventRow {
  id?: string;
  category?: string;
  action?: string;
  connection_id?: string;
  created_at?: string;
}

export class IntegrationsApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const SECRET_KEY_PATTERN = /(secret|token|password|api_key|signing_key|private_key|authorization)/i;

/** Defense-in-depth UI sanitizer: never render raw credential or signing secret values even if returned unexpectedly. */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k) && typeof v === "string" && v.length > 0 && k !== "kind") {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return value;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    credentials: "same-origin",
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const errObj = (obj.error && typeof obj.error === "object" ? obj.error : obj) as Record<string, unknown>;
    const code = typeof errObj.code === "string" ? errObj.code : `http_${res.status}`;
    const msg =
      typeof errObj.message === "string"
        ? errObj.message
        : res.status === 403
          ? "Permission denied for this integration action."
          : res.status === 404
            ? "Integration record not found."
            : `Integration request failed (${res.status}).`;
    throw new IntegrationsApiError(res.status, code, msg);
  }
  return redactSecrets(parsed as T);
}

export const integrationsApi = {
  // Catalogue (2 routes)
  listCatalogue: () => reqJson<unknown>("/api/v1/integrations/catalogue"),
  getCatalogueItem: (key: string) =>
    reqJson<CatalogueItem>(`/api/v1/integrations/catalogue/${encodeURIComponent(key)}`),

  // Connections & Credentials (11 routes)
  listConnections: (params?: { status?: string; environment?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set("status", params.status);
    if (params?.environment) sp.set("environment", params.environment);
    const q = sp.toString();
    return reqJson<unknown>(q ? `/api/v1/integrations/connections?${q}` : "/api/v1/integrations/connections");
  },
  createConnection: (body: {
    provider_key: string;
    environment: "sandbox" | "production";
    label: string;
    base_url?: string | null;
    kind?: "http_api" | "webhook_out";
  }) => reqJson<ConnectionRow>("/api/v1/integrations/connections", { method: "POST", body: JSON.stringify(body) }),
  getConnection: (id: string) => reqJson<ConnectionRow>(`/api/v1/integrations/connections/${encodeURIComponent(id)}`),
  updateConnection: (id: string, body: { label?: string; base_url?: string; rate_per_minute?: number; daily_quota?: number }) =>
    reqJson<ConnectionRow>(`/api/v1/integrations/connections/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  setConnectionStatus: (id: string, body: { action: "activate" | "suspend" | "resume" | "deactivate"; reason?: string }) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  decideConnection: (id: string, body: { approve: boolean; note?: string }) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  testConnection: (id: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/test`, {
      method: "POST",
    }),
  listCredentials: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/credentials`),
  setCredential: (id: string, body: { kind: SecretKind; secret: string; expires_at?: string }) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/credentials`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  revokeCredential: (id: string, body: { kind: SecretKind; reason: string }) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/credentials/revoke`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listConnectionEndpoints: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/endpoints`),
  createConnectionEndpoint: (
    id: string,
    body: { scheme: "hmac_sha256" | "razorpay" | "cashfree" | "meta"; event_types: string[]; tolerance_seconds: number },
  ) =>
    reqJson<EndpointRow>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/endpoints`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listConnectionSubscriptions: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/subscriptions`),
  createConnectionSubscription: (
    id: string,
    body: { name: string; target_url: string; event_types: string[]; payload_fields: string[] },
  ) =>
    reqJson<SubscriptionRow>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/subscriptions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listConnectionMappings: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/mappings`),
  saveConnectionMapping: (
    id: string,
    body: {
      name: string;
      direction: "inbound" | "outbound";
      rules: Array<{ from: string; to: string; transform?: string; required?: boolean }>;
    },
  ) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/mappings`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listConnectionSyncs: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/sync`),
  saveConnectionSync: (
    id: string,
    body: {
      name: string;
      resource: string;
      direction: "pull" | "push";
      schedule_minutes?: number | null;
      status: "active" | "paused";
    },
  ) =>
    reqJson<SyncJobRow>(`/api/v1/integrations/connections/${encodeURIComponent(id)}/sync`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Webhooks & Deliveries (8 routes)
  listEndpoints: () => reqJson<unknown>("/api/v1/integrations/endpoints"),
  setEndpointStatus: (id: string, action: "enable" | "disable") =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/endpoints/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  listSubscriptions: () => reqJson<unknown>("/api/v1/integrations/subscriptions"),
  setSubscriptionStatus: (id: string, action: "pause" | "resume" | "delete") =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/subscriptions/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  listDeliveries: (status?: string) =>
    reqJson<unknown>(
      status
        ? `/api/v1/integrations/deliveries?status=${encodeURIComponent(status)}`
        : "/api/v1/integrations/deliveries",
    ),
  requeueDelivery: (id: string, reason: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/deliveries/${encodeURIComponent(id)}/requeue`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  discardDelivery: (id: string, reason: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/deliveries/${encodeURIComponent(id)}/discard`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  listInbound: () => reqJson<unknown>("/api/v1/integrations/inbound"),

  // Sync & Mapping Preview (4 routes)
  listSyncs: () => reqJson<unknown>("/api/v1/integrations/sync"),
  runSync: (id: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/integrations/sync/${encodeURIComponent(id)}/run`, { method: "POST" }),
  listSyncRuns: (id: string) =>
    reqJson<unknown>(`/api/v1/integrations/sync/${encodeURIComponent(id)}/runs`),
  previewMapping: (body: {
    rules: Array<{ from: string; to: string; transform?: string; required?: boolean }>;
    sample: Record<string, unknown>;
  }) => reqJson<Record<string, unknown>>("/api/v1/integrations/mappings/preview", { method: "POST", body: JSON.stringify(body) }),

  // Health, Incidents, Usage, Events (4 routes)
  getHealth: () => reqJson<Record<string, unknown>>("/api/v1/integrations/health"),
  listIncidents: (status?: "open" | "resolved") =>
    reqJson<unknown>(
      status ? `/api/v1/integrations/incidents?status=${status}` : "/api/v1/integrations/incidents",
    ),
  getUsage: (days = 7) => reqJson<Record<string, unknown>>(`/api/v1/integrations/usage?days=${days}`),
  listEvents: (limit = 50) => reqJson<unknown>(`/api/v1/integrations/events?limit=${limit}`),
};

export function extractList<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
  }
  return [];
}
