import "server-only";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import type { TenantContext } from "@/lib/auth/rbac";

type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

const channel = z.enum(["in_app", "email", "sms", "whatsapp", "push"]);
const category = z.enum(["critical", "transactional", "service", "promotional", "authentication"]);
const kind = z.enum(["user", "guardian"]);
const uuid = z.string().uuid();
const locale = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);

export const enqueueSchema = z.object({
  channel, category, recipient_kind: kind, recipient_id: uuid, contact_point_id: uuid.nullish(), template_key: z.string().regex(/^[a-z][a-z0-9_.]{1,63}$/), locale: locale.default("en"),
  variables: z.record(z.string(), z.union([z.string().max(1000), z.number()])).default({}), dedupe_key: z.string().min(1).max(200), source_type: z.string().max(60).nullish(), source_event_id: uuid.nullish(),
}).strict();
export const templateSchema = z.object({
  template_key: z.string().regex(/^[a-z][a-z0-9_.]{1,63}$/), channel, locale, category, subject: z.string().max(200).nullish(), body: z.string().min(1).max(5000), variable_keys: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,40}$/)).max(20).default([]),
}).strict();
export const emergencySchema = z.object({
  title: z.string().min(1).max(160), body: z.string().min(1).max(1000), severity: z.enum(["high", "critical"]),
  audience_type: z.enum(["all_school", "class_section", "transport_route", "custom_students"]), audience_filter: z.record(z.string(), z.unknown()).default({}),
  channels: z.array(channel).min(1).max(5),
}).strict();
export const campaignSchema = z.object({
  name: z.string().trim().min(1).max(120), template_key: z.string().regex(/^[a-z][a-z0-9_.]{1,63}$/), category: z.enum(["transactional", "service", "promotional"]),
  channels: z.array(channel).min(1).max(5), locale: locale.default("en"), variables: z.record(z.string(), z.union([z.string().max(1000), z.number()])).default({}),
  audience_type: z.enum(["all_guardians", "class_guardians", "all_staff", "staff_role"]), audience_filter: z.record(z.string(), z.string().max(60)).default({}),
  send_at: z.string().datetime({ offset: true }).nullish(),
}).strict();
export const contactSchema = z.object({ owner_kind: kind, owner_id: uuid, channel: z.enum(["email", "sms", "whatsapp"]), value: z.string().min(5).max(254) }).strict();
export const preferenceSchema = z.object({ owner_kind: kind, owner_id: uuid, channel, category: z.enum(["all", "transactional", "service", "promotional"]), opted_in: z.boolean() }).strict();
export const quietHoursSchema = z.object({ owner_kind: kind, owner_id: uuid, starts_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), ends_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).strict();
export const quotaSchema = z.object({ channel, daily_limit: z.number().int().min(0).max(1_000_000) }).strict();

/** Hash of a one-time code, keyed so a leaked table cannot be brute-forced offline. */
export function codeHash(tenantId: string, contactId: string, code: string, secret = process.env.NOTIFICATION_HASH_SECRET): string {
  if (!secret) throw new ApiError(503, "communications_hash_secret_unconfigured");
  return createHmac("sha256", secret).update(`contact-code:${tenantId}:${contactId}:${code}`).digest("hex");
}

/** The unified communication platform: one API for every channel, backed by the outbox in 20261219018001. */
export function createCommsPlatform(db: Rpc, deps: { now?: () => Date; code?: () => string } = {}) {
  const now = () => (deps.now ?? (() => new Date()))().toISOString();
  const A = (c: Ctx, extra: Record<string, unknown> = {}) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId, ...extra });
  return {
    /** For other modules: queue one message. Idempotent on dedupe_key; refusals (no consent, no template, quota) are stored as 'suppressed' with the reason. */
    enqueue(tenantId: string, raw: unknown) {
      const i = enqueueSchema.parse(raw);
      return call<{ id: string; status: string; reason?: string; replayed: boolean }>(db, "comms_outbox_enqueue_v1", {
        p_tenant_id: tenantId, p_channel: i.channel, p_category: i.category, p_recipient_kind: i.recipient_kind, p_recipient_id: i.recipient_id, p_contact_point_id: i.contact_point_id ?? null,
        p_template_key: i.template_key, p_locale: i.locale, p_payload: i.variables, p_dedupe_key: i.dedupe_key, p_source_type: i.source_type ?? null, p_source_event_id: i.source_event_id ?? null,
        p_emergency_id: null, p_now: now(),
      });
    },

    createTemplateVersion(c: Ctx, raw: unknown) {
      const t = templateSchema.parse(raw);
      return call(db, "comms_tpl_version_create_v1", A(c, { p_key: t.template_key, p_channel: t.channel, p_locale: t.locale, p_category: t.category, p_subject: t.subject ?? null, p_body: t.body, p_variable_keys: t.variable_keys }));
    },
    approveTemplateVersion: (c: Ctx, id: string) => call(db, "comms_tpl_version_approve_v1", A(c, { p_id: uuid.parse(id) })),

    registerContact(c: Ctx, raw: unknown) { const i = contactSchema.parse(raw); return call(db, "comms_contact_register_v1", A(c, { p_owner_kind: i.owner_kind, p_owner_id: i.owner_id, p_channel: i.channel, p_value: i.value })); },
    /** Issues a 6-digit code and queues it as an authentication message. The code is stored only as a keyed hash. */
    async issueContactCode(c: Ctx, contactId: string, owner: { kind: "user" | "guardian"; id: string; channel: "email" | "sms" | "whatsapp" }) {
      const code = (deps.code ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0")))();
      await call(db, "comms_contact_code_issue_v1", A(c, { p_contact_id: contactId, p_code_hash: codeHash(c.tenantId, contactId, code), p_ttl_seconds: 600, p_now: now() }));
      return call(db, "comms_outbox_enqueue_v1", {
        p_tenant_id: c.tenantId, p_channel: owner.channel, p_category: "authentication", p_recipient_kind: owner.kind, p_recipient_id: owner.id, p_contact_point_id: contactId, p_template_key: "contact.verification",
        p_locale: "en", p_payload: { code }, p_dedupe_key: `contact-code:${contactId}:${randomUUID()}`, p_source_type: "contact_verification", p_source_event_id: null, p_emergency_id: null, p_now: now(),
      });
    },
    verifyContact: (c: Ctx, contactId: string, code: string) => call<{ verified: boolean; reason?: string }>(db, "comms_contact_verify_v1", A(c, { p_contact_id: contactId, p_code_hash: codeHash(c.tenantId, contactId, z.string().regex(/^\d{6}$/).parse(code)), p_now: now() })),
    revokeContact: (c: Ctx, contactId: string) => call(db, "comms_contact_revoke_v1", A(c, { p_contact_id: uuid.parse(contactId) })),

    setPreference(c: Ctx, raw: unknown) { const i = preferenceSchema.parse(raw); return call(db, "comms_pref_set_v1", A(c, { p_owner_kind: i.owner_kind, p_owner_id: i.owner_id, p_channel: i.channel, p_category: i.category, p_opted_in: i.opted_in, p_source: c.userId === i.owner_id ? "self" : "school_admin" })); },
    setQuietHours(c: Ctx, raw: unknown) { const i = quietHoursSchema.parse(raw); return call(db, "comms_quiet_hours_set_v1", A(c, { p_owner_kind: i.owner_kind, p_owner_id: i.owner_id, p_starts: i.starts_at, p_ends: i.ends_at })); },
    setQuota(c: Ctx, raw: unknown) { const i = quotaSchema.parse(raw); return call(db, "comms_quota_set_v1", A(c, { p_channel: i.channel, p_daily_limit: i.daily_limit })); },

    createEmergency(c: Ctx, raw: unknown) {
      const e = emergencySchema.parse(raw);
      return call(db, "comms_emergency_create_v1", A(c, { p_title: e.title, p_body: e.body, p_severity: e.severity, p_audience_type: e.audience_type, p_filter: e.audience_filter, p_channels: e.channels }));
    },
    decideEmergency: (c: Ctx, id: string, approve: boolean, note?: string) => call(db, "comms_emergency_decide_v1", A(c, { p_id: uuid.parse(id), p_approve: approve, p_note: note ?? null })),
    releaseEmergency: (c: Ctx, id: string) => call(db, "comms_emergency_release_v1", A(c, { p_id: uuid.parse(id), p_now: now() })),
    cancelEmergency: (c: Ctx, id: string) => call(db, "comms_emergency_cancel_v1", A(c, { p_id: uuid.parse(id) })),

    /** Scheduled or bulk: the audience is resolved here, on the server, from the school's own records, never from a list the browser sends. */
    createCampaign(c: Ctx, raw: unknown) {
      const i = campaignSchema.parse(raw);
      return call<{ id: string; recipients: number; messages: number; send_at: string }>(db, "comms_campaign_create_v1", A(c, { p_name: i.name, p_template_key: i.template_key, p_category: i.category, p_channels: i.channels, p_locale: i.locale,
        p_variables: i.variables, p_audience_type: i.audience_type, p_audience_filter: i.audience_filter, p_send_at: i.send_at ?? now(), p_now: now() }));
    },
    cancelCampaign: (c: Ctx, id: string) => call(db, "comms_campaign_cancel_v1", A(c, { p_id: uuid.parse(id) })),
    listCampaigns: (c: Ctx) => call<Array<Record<string, unknown>>>(db, "comms_campaigns_list_v1", A(c)),
    templateCatalog: (c: Ctx) => call<{ versions: Array<Record<string, unknown>>; defaults: Array<Record<string, unknown>> }>(db, "comms_templates_catalog_v1", A(c)),

    acknowledge: (c: Ctx, id: string, k: "read" | "acknowledged" = "acknowledged") => call(db, "comms_outbox_ack_v1", { p_tenant_id: c.tenantId, p_actor_id: c.userId, p_id: uuid.parse(id), p_kind: k }),
    requeue: (c: Ctx, id: string) => call(db, "comms_outbox_requeue_v1", A(c, { p_id: uuid.parse(id) })),
    analytics: (c: Ctx, from?: string, to?: string) => call(db, "comms_analytics_summary_v1", A(c, { p_from: from ?? null, p_to: to ?? null })),
    verifyAudit: (c: Ctx) => call(db, "comms_audit_verify_v1", A(c)),
  };
}
export type CommsPlatform = ReturnType<typeof createCommsPlatform>;
