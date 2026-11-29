import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import type { TenantContext } from "@/lib/auth/rbac";
import type { CommsTemplateItem, CommsDispatchRecord } from "@/components/comms-ui/types";
import { decryptSecret, encryptSecret, last4 } from "@/lib/modules/ai-orchestrator/provider-crypto";
import { sendDltMessage, sendWhatsAppTemplate, type FetchLike } from "./transport";

type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;
type Row = Record<string, unknown>;

const channelSchema = z.enum(["sms_dlt", "whatsapp"]);
const providerSchema = z.enum(["msg91", "textlocal", "gupshup", "meta_cloud", "mock"]);
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export const configInput = z.object({
  channel: channelSchema,
  provider_key: providerSchema,
  dlt_entity_id: z.string().trim().regex(/^\d{10,25}$/).optional(),
  default_sender_id: z.string().trim().regex(/^[A-Z0-9]{6}$/).optional(),
  whatsapp_phone_number_id: z.string().trim().regex(/^\d{5,24}$/).optional(),
  api_key: z.string().trim().min(1).max(2000).optional(),
  webhook_secret: z.string().trim().min(1).max(2000).optional(),
  is_enabled: z.boolean(),
  quiet_hours_start: z.string().regex(timePattern).default("21:00"),
  quiet_hours_end: z.string().regex(timePattern).default("09:00"),
}).strict().superRefine((v, ctx) => {
  if (v.is_enabled && v.channel === "sms_dlt" && (!v.dlt_entity_id || !v.default_sender_id)) {
    ctx.addIssue({ code: "custom", message: "DLT entity ID and approved sender header are required to enable SMS." });
  }
  if (v.is_enabled && v.channel === "whatsapp" && !v.whatsapp_phone_number_id) {
    ctx.addIssue({ code: "custom", message: "WhatsApp phone number ID is required to enable this channel." });
  }
  if (v.channel === "sms_dlt" && !["msg91", "textlocal", "gupshup", "mock"].includes(v.provider_key)) {
    ctx.addIssue({ code: "custom", message: "Select an SMS provider for the DLT channel." });
  }
  if (v.channel === "whatsapp" && !["meta_cloud", "mock"].includes(v.provider_key)) {
    ctx.addIssue({ code: "custom", message: "Select Meta Cloud or mock for WhatsApp." });
  }
});

export const templateInput = z.object({
  id: z.string().uuid().optional(),
  channel: channelSchema,
  template_key: z.string().trim().regex(/^[a-z][a-z0-9_]{1,63}$/),
  name: z.string().trim().min(1).max(120),
  category: z.enum(["transactional", "service_implicit", "service_explicit", "promotional", "utility"]),
  dlt_template_id: z.string().trim().min(1).max(200).optional(),
  sender_id: z.string().trim().regex(/^[A-Z0-9]{6}$/).optional(),
  whatsapp_template_name: z.string().trim().regex(/^[a-z][a-z0-9_]{2,63}$/).optional(),
  language_code: z.enum(["en", "hi"]).default("en"),
  body_template: z.string().trim().min(1).max(5000),
  variable_keys: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)).max(30).default([]),
  approval_status: z.enum(["draft", "approved", "rejected"]).default("draft"),
  is_active: z.boolean().default(true),
}).strict().superRefine((v, ctx) => {
  if (v.channel === "sms_dlt" && (!v.dlt_template_id || !v.sender_id)) {
    ctx.addIssue({ code: "custom", message: "DLT template ID and sender header are required." });
  }
  if (v.channel === "whatsapp" && !v.whatsapp_template_name) {
    ctx.addIssue({ code: "custom", message: "Approved WhatsApp template name is required." });
  }
});

const broadcastInput = z.object({
  channel: channelSchema,
  template_id: z.string().uuid(),
  title: z.string().trim().min(1).max(160),
  audience_id: z.string().min(1).max(300),
  audience_filter_json: z.record(z.string(), z.unknown()).optional(),
  template_params_json: z.record(z.string(), z.string()).default({}),
  priority: z.enum(["normal", "urgent"]).default("normal"),
  scheduled_for: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export interface ConfigView {
  id: string; channel: "sms_dlt" | "whatsapp"; provider_key: string; dlt_entity_id: string | null;
  default_sender_id: string | null; whatsapp_phone_number_id: string | null; key_last4: string;
  webhook_secret_last4: string; is_enabled: boolean; quiet_hours_start: string; quiet_hours_end: string; updated_at: string;
}

interface RuntimeConfig {
  channel: "sms_dlt" | "whatsapp"; provider_key: string; dlt_entity_id: string | null;
  default_sender_id: string | null; whatsapp_phone_number_id: string | null; encrypted_api_key: string | null;
  encrypted_webhook_secret: string | null; is_enabled: boolean; quiet_hours_start: string; quiet_hours_end: string;
}

interface Candidate { guardian_id: string; student_id: string; phone: string | null; opted_in: boolean; channel: string }
interface DispatchItem {
  delivery_id: string; guardian_id: string; student_id: string; recipient_phone: string | null; channel: string;
  template_name: string; language_code: string; body_template: string; variable_keys: string[]; template_params_json: Record<string, string>;
}

export function istTime(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  return `${parts.find((p) => p.type === "hour")?.value}:${parts.find((p) => p.type === "minute")?.value}`;
}

export function isIstQuietHours(at: Date, start = "21:00", end = "09:00"): boolean {
  const now = istTime(at);
  return start > end ? now >= start || now < end : now >= start && now < end;
}

export function renderCommsTemplate(body: string, keys: readonly string[], params: Record<string, string>): string {
  let positionalIndex = 0;
  const rendered = body.replace(/\{#var#\}|\{\{\s*([A-Za-z][A-Za-z0-9_]*|\d+)\s*\}\}/g, (token, named: string | undefined) => {
    let key: string | undefined;
    if (token === "{#var#}") key = keys[positionalIndex++];
    else if (named && /^\d+$/.test(named)) key = keys[Number(named) - 1];
    else key = named;
    const value = key ? params[key] : undefined;
    if (!value?.trim()) throw new ApiError(422, "missing_template_variable");
    return value;
  });
  if (/\{#var#\}|\{\{[^}]+\}\}/.test(rendered)) throw new ApiError(422, "invalid_template_variable");
  return rendered;
}

export function recipientHash(tenantId: string, channel: string, phone: string | null, secret = process.env.NOTIFICATION_HASH_SECRET): string {
  if (!secret) throw new ApiError(503, "communications_hash_secret_unconfigured");
  const normalized = phone?.replace(/\D/g, "") || "no-phone";
  return createHmac("sha256", secret).update(`${tenantId}:${channel}:${normalized}`).digest("hex");
}

export function verifyCommsWebhookSignature(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const hex = signature.startsWith("sha256=") ? signature.slice(7) : signature;
  if (!/^[a-f0-9]{64}$/i.test(hex)) return false;
  const actual = Buffer.from(hex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function audienceFilter(input: z.infer<typeof broadcastInput>): { type: string; filter: Record<string, unknown> } {
  if (input.audience_filter_json) return { type: input.audience_id.split(":")[0]!, filter: input.audience_filter_json };
  if (input.audience_id === "all_school") return { type: "all_school", filter: {} };
  if (input.audience_id.startsWith("class_section:")) {
    const value = input.audience_id.slice("class_section:".length);
    const split = value.indexOf(":");
    if (split < 0) throw new ApiError(422, "invalid_audience");
    return { type: "class_section", filter: { class_label: value.slice(0, split), section: value.slice(split + 1) } };
  }
  if (input.audience_id.startsWith("transport_route:")) {
    const routeId = input.audience_id.slice("transport_route:".length);
    if (!z.string().uuid().safeParse(routeId).success) throw new ApiError(422, "invalid_audience");
    return { type: "transport_route", filter: { route_id: routeId } };
  }
  if (input.audience_id === "custom_students" && input.audience_filter_json) return { type: "custom_students", filter: input.audience_filter_json };
  throw new ApiError(422, "invalid_audience");
}

export function createCommsService(db: Rpc, opts: {
  encryptionKey?: Buffer;
  now?: () => Date;
  fetchImpl?: FetchLike;
  sendDlt?: (input: { provider: string; apiKey: string; entityId: string; senderId: string; templateId: string; to: string; body: string }) => Promise<{ providerMessageId: string }>;
} = {}) {
  const now = () => (opts.now ?? (() => new Date()))().toISOString();
  const encrypt = (plain: string, tenantId: string) => encryptSecret(plain, tenantId, opts.encryptionKey);
  const decrypt = (cipher: string, tenantId: string) => decryptSecret(cipher, tenantId, opts.encryptionKey);

  return {
    listConfig: (c: Ctx) => call<ConfigView[]>(db, "comms_config_list", { p_tenant_id: c.tenantId }),

    async saveConfig(c: Ctx, raw: unknown) {
      const input = configInput.parse(raw);
      const current = (await call<ConfigView[]>(db, "comms_config_list", { p_tenant_id: c.tenantId }))
        .find((item) => item.channel === input.channel);
      if (current && current.provider_key !== input.provider_key && !input.api_key && input.provider_key !== "mock") {
        throw new ApiError(422, "new_provider_key_required");
      }
      const data: Record<string, unknown> = {
        channel: input.channel, provider_key: input.provider_key, dlt_entity_id: input.dlt_entity_id,
        default_sender_id: input.default_sender_id, whatsapp_phone_number_id: input.whatsapp_phone_number_id,
        is_enabled: input.is_enabled, quiet_hours_start: input.quiet_hours_start, quiet_hours_end: input.quiet_hours_end,
      };
      if (input.api_key) {
        const cipher = encrypt(input.api_key, c.tenantId);
        data.encrypted_api_key = cipher;
        data.key_last4 = last4(input.api_key);
      }
      if (input.webhook_secret) {
        const cipher = encrypt(input.webhook_secret, c.tenantId);
        data.encrypted_webhook_secret = cipher;
        data.webhook_secret_last4 = last4(input.webhook_secret);
      }
      return call<ConfigView[]>(db, "comms_config_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: data });
    },

    listTemplates: async (c: Ctx): Promise<CommsTemplateItem[]> => (await call<Row[]>(db, "comms_templates_list", { p_tenant_id: c.tenantId })).map(toUiTemplate),
    saveTemplate: async (c: Ctx, raw: unknown) => {
      const input = templateInput.parse(raw);
      const rows = await call<Row[]>(db, "comms_template_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: input });
      return rows.map(toUiTemplate);
    },
    audiences: async (c: Ctx) => (await call<Row[]>(db, "comms_audiences", { p_tenant_id: c.tenantId })).map((row) => ({
      id: String(row.id), label: String(row.label), totalCount: Number(row.total_count),
      eligibleCount: Number(row.eligible_count), excludedCount: Number(row.excluded_count),
      consentState: row.consent_state,
    })),
    broadcasts: async (c: Ctx): Promise<CommsDispatchRecord[]> => (await call<Row[]>(db, "comms_broadcast_list", { p_tenant_id: c.tenantId })).map(toUiBroadcast),

    async createBroadcast(c: Ctx, raw: unknown) {
      const input = broadcastInput.parse(raw);
      const audience = audienceFilter(input);
      const result = await call<{ id: string; status: string }>(db, "comms_broadcast_create", {
        p_tenant_id: c.tenantId, p_actor: c.userId,
        p_data: {
          channel: input.channel, template_id: input.template_id, title: input.title,
          audience_type: audience.type, audience_filter_json: audience.filter, template_params_json: input.template_params_json,
          priority: input.priority, scheduled_for: input.scheduled_for ?? null,
        },
      });
      return result;
    },

    preview: (c: Ctx, id: string) => call<Row>(db, "comms_broadcast_preview", {
      p_tenant_id: c.tenantId, p_actor: c.userId, p_broadcast_id: id, p_now: now(),
    }),

    async dispatch(c: Ctx, id: string) {
      const candidates = await call<Candidate[]>(db, "comms_broadcast_candidates", { p_tenant_id: c.tenantId, p_actor: c.userId, p_broadcast_id: id });
      const hashes = candidates.map((r) => ({
        guardian_id: r.guardian_id, student_id: r.student_id,
        recipient_hash: recipientHash(c.tenantId, r.channel, r.phone),
      }));
      const queued = await call<{ id: string; status: string; recipient_count: number; queued_count: number; skipped_opt_out_count: number }>(
        db, "comms_broadcast_queue", { p_tenant_id: c.tenantId, p_actor: c.userId, p_broadcast_id: id, p_hashes: hashes, p_now: now() },
      );
      if (queued.status !== "queued") return queued;
      const items = await call<DispatchItem[]>(db, "comms_delivery_dispatch_items", {
        p_tenant_id: c.tenantId, p_actor: c.userId, p_broadcast_id: id,
      });
      if (items.length === 0) return queued;
      const runtime = await call<RuntimeConfig | null>(db, "comms_config_runtime", { p_tenant_id: c.tenantId, p_channel: items[0]!.channel });
      if (!runtime?.is_enabled) throw new ApiError(503, "communications_channel_unconfigured");
      if (runtime.provider_key === "mock") return { ...queued, dry_run: true, message: "Dry run only; no provider was contacted." };
      if (!runtime.encrypted_api_key) throw new ApiError(503, "communications_provider_secret_missing");
      const apiKey = decrypt(runtime.encrypted_api_key, c.tenantId);
      let failed = 0;
      for (const item of items) {
        if (!item.recipient_phone) continue;
        let providerMessageId: string;
        try {
          if (item.channel === "whatsapp" && runtime.provider_key === "meta_cloud") {
            if (!runtime.whatsapp_phone_number_id) throw new ApiError(503, "whatsapp_phone_number_id_missing");
            providerMessageId = await sendWhatsAppTemplate({
              phoneNumberId: runtime.whatsapp_phone_number_id, accessToken: apiKey, to: item.recipient_phone,
              templateName: item.template_name, language: item.language_code, variableKeys: item.variable_keys,
              params: item.template_params_json,
            }, opts.fetchImpl);
          } else if (item.channel === "sms_dlt" && runtime.dlt_entity_id && runtime.default_sender_id) {
            const body = renderCommsTemplate(item.body_template, item.variable_keys, item.template_params_json);
            providerMessageId = (await (opts.sendDlt ?? ((input) => sendDltMessage(input, opts.fetchImpl)) )({
              provider: runtime.provider_key, apiKey, entityId: runtime.dlt_entity_id, senderId: runtime.default_sender_id,
              templateId: item.template_name, to: item.recipient_phone, body,
            })).providerMessageId;
          } else {
            throw new ApiError(503, "communications_provider_adapter_unconfigured");
          }
        } catch {
          failed += 1;
          await call(db, "comms_delivery_update", {
            p_tenant_id: c.tenantId, p_actor: c.userId, p_delivery_id: item.delivery_id,
            p_status: "failed", p_provider_message_id: null, p_failure_reason: "provider_dispatch_failed",
          });
          continue;
        }
        await call(db, "comms_delivery_update", {
          p_tenant_id: c.tenantId, p_actor: c.userId, p_delivery_id: item.delivery_id,
          p_status: "sent", p_provider_message_id: providerMessageId, p_failure_reason: null,
        });
      }
      if (failed > 0) throw new ApiError(502, "communications_provider_dispatch_failed");
      return { ...queued, dispatched_count: items.length };
    },

    parentPreferences: (c: Ctx) => call<Row[]>(db, "comms_parent_preferences", { p_tenant_id: c.tenantId, p_actor: c.userId }),
    updateParentPreference: (c: Ctx, raw: unknown) => {
      const input = z.object({ channel: channelSchema, opted_in: z.boolean() }).strict().parse(raw);
      return call<Row>(db, "comms_parent_preference_update", {
        p_tenant_id: c.tenantId, p_actor: c.userId, p_channel: input.channel, p_opted_in: input.opted_in,
      });
    },

    async runtimeConfig(tenantId: string, channel: "sms_dlt" | "whatsapp") {
      return call<RuntimeConfig | null>(db, "comms_config_runtime", { p_tenant_id: tenantId, p_channel: channel });
    },
    async webhookSecret(tenantId: string, channel: "sms_dlt" | "whatsapp", provider: string) {
      const config = await call<RuntimeConfig | null>(db, "comms_config_runtime", { p_tenant_id: tenantId, p_channel: channel });
      if (!config?.is_enabled || config.provider_key !== provider) return null;
      if (config.encrypted_webhook_secret) return decrypt(config.encrypted_webhook_secret, tenantId);
      return channel === "whatsapp" ? process.env.WHATSAPP_APP_SECRET ?? null : process.env.COMMS_DLT_WEBHOOK_SECRET ?? null;
    },
    updateWebhookStatus: (tenantId: string, providerMessageId: string, status: string) =>
      call<boolean>(db, "comms_webhook_delivery_update", { p_tenant_id: tenantId, p_provider_message_id: providerMessageId, p_status: status }),
    stopOptOut: (tenantId: string, channel: string, phone: string) =>
      call<boolean>(db, "comms_stop_opt_out_phone", { p_tenant_id: tenantId, p_channel: channel, p_phone: phone }),
    tenantForWhatsAppPhone: (phoneNumberId: string) =>
      call<string | null>(db, "comms_tenant_for_whatsapp_phone", { p_phone_number_id: phoneNumberId }),
  };
}

function toUiTemplate(row: Row): CommsTemplateItem {
  const channel = row.channel === "sms_dlt" ? "sms" : "whatsapp";
  const approvalStatus = z.enum(["draft", "pending", "approved", "rejected"]).parse(row.approval_status);
  return {
    id: String(row.id), templateKey: String(row.template_key), name: String(row.name), channel, category: String(row.category),
    language: String(row.language_code), approvalStatus,
    dltSenderId: nullableString(row.sender_id), dltTemplateId: nullableString(row.dlt_template_id),
    whatsappTemplateName: nullableString(row.whatsapp_template_name), body: String(row.body_template),
    variables: Array.isArray(row.variable_keys) ? row.variable_keys.map((key) => ({ key: String(key), token: `{#var#}` })) : [],
    updatedAt: String(row.updated_at),
  };
}

function toUiBroadcast(row: Row): CommsDispatchRecord {
  const status = row.status === "queued" || row.status === "sending" ? "queued"
    : row.status === "blocked_quiet_hours" ? "blocked"
    : row.status === "completed" ? "dispatched"
    : row.status === "cancelled" ? "failed"
    : z.enum(["draft", "scheduled", "queued", "dispatched", "sent", "delivered", "read", "failed", "blocked", "blocked_low_balance", "blocked_no_consent"]).parse(row.status);
  return {
    id: String(row.id), templateName: String(row.template_name), channel: row.channel === "sms_dlt" ? "sms" : "whatsapp",
    audienceLabel: String(row.audience_label), recipientCount: Number(row.recipient_count), scheduledAt: nullableString(row.scheduled_at),
    dispatchedAt: nullableString(row.dispatched_at), createdAt: String(row.created_at), status,
    providerReference: nullableString(row.provider_reference), statusDetail: nullableString(row.status_detail),
  };
}

function nullableString(value: unknown): string | null | undefined {
  return value === undefined ? undefined : value === null ? null : String(value);
}

export type CommsService = ReturnType<typeof createCommsService>;
