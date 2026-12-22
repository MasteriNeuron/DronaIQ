import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { chatStore } from "./chat-store";
import { FACT_TOPIC_IDS, LANGUAGE_CODES, NOTICE_CATEGORY_IDS, QUICK_ACTION_IDS } from "./catalog";
import { validateAvatar } from "./avatar-upload";
import { DEFAULT_NAME_FACE, isNameFaceKey } from "./name-faces";
import { isAiraThemeId, suggestThemes, airaThemeById, alternativeThemes, type ThemeSuggestion } from "./theme";
import { readWebsiteColors } from "./site-colors-fetch";
import { DEFAULT_SETTINGS, enforceThreshold, invalidateSchool, loadSettings, schoolSettings, type AiraSettings } from "./server";

/**
 * Admin operations for one school's Aira. Every function takes the verified actor from tenantRoute (never a tenant id
 * from the request body), scopes every query by that tenant, writes an audit row, and clears that school's cache.
 */
type Actor = CampusOpsActor;
const audit = (db: SupabaseClient, a: Actor, action: string, resourceId: string | null, metadata: Record<string, unknown> = {}) =>
  writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action, resourceType: "aira", resourceId, metadata });

const phone = z.string().trim().transform((v) => v.replace(/[\s()-]/g, "")).transform((v) => (/^[6-9]\d{9}$/.test(v) ? `+91${v}` : v))
  .refine((v) => /^\+[1-9]\d{7,14}$/.test(v), "Enter a phone number like +91 98765 43210");
const optional = <T extends z.ZodTypeAny>(s: T) => z.union([s, z.literal("").transform(() => null), z.null()]).optional();
const httpsUrl = z.string().trim().url().refine((v) => v.startsWith("https://"), "Use an https:// link");

export const settingsSchema = z.object({
  enabled: z.boolean(), assistant_name: z.string().trim().min(1).max(40), tagline: z.string().trim().max(80), greeting: z.string().trim().max(60),
  intro: optional(z.string().trim().max(400)), visual_style: z.enum(["premium", "playful"]), persona: z.enum(["friendly", "professional", "playful", "calm"]),
  avatar_style: z.enum(["male", "female", "child", "neutral"]), avatar_key: z.string().regex(/^(dronaiq|custom|[mfc](0[1-9]|10)|nf-[a-z]{2,12})$/).refine((k) => !k.startsWith("nf-") || isNameFaceKey(k), "Unknown name face"),
  theme_id: optional(z.string().refine(isAiraThemeId, "Pick one of the offered themes")), theme_mode: z.enum(["auto", "light", "dark"]),
  theme_source_url: optional(httpsUrl), quick_actions: z.array(z.enum(QUICK_ACTION_IDS as [string, ...string[]])).max(12),
  languages: z.array(z.enum(LANGUAGE_CODES as [string, ...string[]])).min(1).max(12), position: z.enum(["right", "left"]),
  widget_size: z.enum(["compact", "standard", "large"]), roundness: z.enum(["soft", "round", "extra"]), motion: z.enum(["full", "reduced", "none"]),
  operating_hours: optional(z.string().trim().max(120)), handover_enabled: z.boolean(), lead_capture_enabled: z.boolean(),
  contact_phone: optional(phone), contact_phone_alt: optional(phone), contact_email: optional(z.string().trim().email().max(120)),
  contact_whatsapp: optional(phone), contact_address: optional(z.string().trim().max(400)),
  map_url: optional(httpsUrl.refine((v) => /^https:\/\/((www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/.test(v), "Paste a Google Maps link")),
  report_threshold: z.number().int().min(2).max(10), restriction_hours: z.number().int().min(1).max(720), notify_admins: z.boolean(),
  retention_days: z.number().int().min(30).max(730),
}).partial();

/** What the school saved (not the profile fallbacks the live assistant may add). */
export async function getSettings(db: SupabaseClient, a: Actor): Promise<AiraSettings> {
  return loadSettings(db, a.tenantId);
}

export async function saveSettings(db: SupabaseClient, a: Actor, input: unknown): Promise<AiraSettings> {
  const p = settingsSchema.parse(input);
  if (p.avatar_key === "custom") {
    const cur = await schoolSettings(a.tenantId, db);
    if (!cur.custom_avatar_data) throw new ApiError(400, "validation_error", "Upload an avatar first");
  }
  const { data, error } = await db.from("school_assistant_settings")
    .upsert({ tenant_id: a.tenantId, ...p, updated_by: a.userId, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" }).select("*").single();
  if (error) throw new ApiError(400, "validation_error", error.message);
  await audit(db, a, "aira.settings.update", a.tenantId, { fields: Object.keys(p) });
  invalidateSchool(a.tenantId);
  return { ...DEFAULT_SETTINGS, ...data } as AiraSettings;
}

export async function uploadAvatar(db: SupabaseClient, a: Actor, bytes: Uint8Array) {
  const r = validateAvatar(bytes);
  if (!r.ok) throw new ApiError(400, "validation_error", r.error);
  const { error } = await db.from("school_assistant_settings")
    .upsert({ tenant_id: a.tenantId, custom_avatar_mime: r.mime, custom_avatar_data: r.base64, avatar_key: "custom", updated_by: a.userId, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new ApiError(400, "validation_error", error.message);
  await audit(db, a, "aira.avatar.upload", a.tenantId, { mime: r.mime, bytes: bytes.length });
  invalidateSchool(a.tenantId);
  return { mime: r.mime, width: r.width, height: r.height, dataUri: `data:${r.mime};base64,${r.base64}` };
}

export async function resetAvatar(db: SupabaseClient, a: Actor) {
  const { error } = await db.from("school_assistant_settings")
    .upsert({ tenant_id: a.tenantId, custom_avatar_mime: null, custom_avatar_data: null, avatar_key: DEFAULT_NAME_FACE, updated_by: a.userId }, { onConflict: "tenant_id" });
  if (error) throw new ApiError(500, "server_error");
  await audit(db, a, "aira.avatar.reset", a.tenantId);
  invalidateSchool(a.tenantId);
}

// ---------------------------------------------------------------------------
// Facts (the school's own information)
// ---------------------------------------------------------------------------
export const factSchema = z.object({
  topic: z.enum(FACT_TOPIC_IDS as [string, ...string[]]), question: z.string().trim().min(2).max(240), answer: z.string().trim().min(1).max(4000),
  question_hi: optional(z.string().trim().max(240)), answer_hi: optional(z.string().trim().max(4000)),
  keywords: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  audience: z.enum(["public", "students_parents", "staff_only"]).default("public"), link_url: optional(httpsUrl),
  sort_order: z.number().int().min(0).max(9999).default(0), status: z.enum(["active", "archived"]).default("active"),
});

export async function listFacts(db: SupabaseClient, a: Actor) {
  const { data, error } = await db.from("school_assistant_facts").select("*").eq("tenant_id", a.tenantId).order("topic").order("sort_order").limit(1000);
  if (error) throw new ApiError(500, "server_error");
  return data ?? [];
}
export async function createFact(db: SupabaseClient, a: Actor, input: unknown) {
  const p = factSchema.parse(input);
  const { data, error } = await db.from("school_assistant_facts").insert({ ...p, tenant_id: a.tenantId, updated_by: a.userId }).select("*").single();
  if (error) throw new ApiError(400, "validation_error", error.message);
  await audit(db, a, "aira.fact.create", data.id as string, { topic: p.topic });
  invalidateSchool(a.tenantId);
  return data;
}
export async function updateFact(db: SupabaseClient, a: Actor, id: string, input: unknown) {
  const p = factSchema.partial().parse(input);
  const { data, error } = await db.from("school_assistant_facts").update({ ...p, updated_by: a.userId, updated_at: new Date().toISOString() })
    .eq("tenant_id", a.tenantId).eq("id", id).select("*").maybeSingle();
  if (error) throw new ApiError(400, "validation_error", error.message);
  if (!data) throw new ApiError(404, "not_found");
  await audit(db, a, "aira.fact.update", id, { fields: Object.keys(p) });
  invalidateSchool(a.tenantId);
  return data;
}
export async function deleteFact(db: SupabaseClient, a: Actor, id: string) {
  const { data, error } = await db.from("school_assistant_facts").delete().eq("tenant_id", a.tenantId).eq("id", id).select("id");
  if (error) throw new ApiError(500, "server_error");
  if (!data?.length) throw new ApiError(404, "not_found");
  await audit(db, a, "aira.fact.delete", id);
  invalidateSchool(a.tenantId);
}

// ---------------------------------------------------------------------------
// Notices (school_announcements, with the 20 categories)
// ---------------------------------------------------------------------------
export const noticeSchema = z.object({
  title: z.string().trim().min(1).max(250), body: z.string().trim().min(1).max(20_000),
  category: z.enum(NOTICE_CATEGORY_IDS as [string, ...string[]]), priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  publish_at: z.string().datetime({ offset: true }).optional(), expires_at: z.string().datetime({ offset: true }).nullable().optional(),
  visibility: z.enum(["public", "signed_in"]).default("public"), link_url: optional(httpsUrl), circular_no: optional(z.string().trim().max(60)),
  status: z.enum(["draft", "scheduled", "published", "archived"]).default("published"), show_in_assistant: z.boolean().default(true),
}).refine((v) => !v.expires_at || !v.publish_at || new Date(v.expires_at) > new Date(v.publish_at), { message: "Expiry must be after publication", path: ["expires_at"] });

function noticeRow(p: z.infer<typeof noticeSchema>) {
  const { visibility, ...rest } = p;
  const publishAt = p.publish_at ?? new Date().toISOString();
  return {
    ...rest, publish_at: publishAt,
    // "published" with a future date is stored as scheduled, so it cannot be quoted before its time
    status: p.status === "published" && new Date(publishAt) > new Date() ? "scheduled" : p.status,
    audience_roles: visibility === "public" ? ["all"] : ["parent", "student", "teacher", "admin_staff", "principal"],
  };
}
export async function listNotices(db: SupabaseClient, a: Actor) {
  const { data, error } = await db.from("school_announcements").select("id, circular_no, title, body, category, priority, audience_roles, publish_at, expires_at, status, link_url, show_in_assistant, updated_at")
    .eq("tenant_id", a.tenantId).order("publish_at", { ascending: false }).limit(300);
  if (error) throw new ApiError(500, "server_error");
  return data ?? [];
}
export async function createNotice(db: SupabaseClient, a: Actor, input: unknown) {
  const p = noticeSchema.parse(input);
  const { data, error } = await db.from("school_announcements").insert({ ...noticeRow(p), tenant_id: a.tenantId, created_by: a.userId }).select("id").single();
  if (error) throw new ApiError(400, "validation_error", error.message);
  await audit(db, a, "aira.notice.create", data.id as string, { category: p.category, priority: p.priority });
  invalidateSchool(a.tenantId);
  return data;
}
export async function updateNotice(db: SupabaseClient, a: Actor, id: string, input: unknown) {
  const p = noticeSchema.parse(input);
  const { data, error } = await db.from("school_announcements").update({ ...noticeRow(p), updated_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id).select("id");
  if (error) throw new ApiError(400, "validation_error", error.message);
  if (!data?.length) throw new ApiError(404, "not_found");
  await audit(db, a, "aira.notice.update", id, { status: p.status });
  invalidateSchool(a.tenantId);
}

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------
export async function listSafety(db: SupabaseClient, a: Actor) {
  const [events, restrictions] = await Promise.all([
    db.from("chatbot_moderation_events").select("id, subject_key, source, category, severity, excerpt, note, status, created_at, reviewed_at")
      .eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(200),
    db.from("chatbot_restrictions").select("id, subject_key, reason, status, starts_at, ends_at, created_by, lifted_at, lift_note, appeal_text, appealed_at")
      .eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(100),
  ]);
  if (events.error || restrictions.error) throw new ApiError(500, "server_error");
  // subjects are shown as short codes: staff can see patterns without seeing identifiers
  const short = (k: string) => `${k.startsWith("u:") ? "Signed-in user" : "Visitor"} #${k.slice(-6).toUpperCase()}`;
  return {
    events: (events.data ?? []).map((e) => ({ ...e, subject: short(e.subject_key as string), subject_key: undefined })),
    restrictions: (restrictions.data ?? []).map((r) => ({ ...r, subject: short(r.subject_key as string), subject_key: undefined })),
  };
}

export const reviewSchema = z.object({ status: z.enum(["valid", "dismissed"]), note: z.string().trim().max(500).optional() });
export async function reviewEvent(db: SupabaseClient, a: Actor, id: string, input: unknown) {
  const p = reviewSchema.parse(input);
  const { data, error } = await db.from("chatbot_moderation_events").update({ status: p.status, reviewed_by: a.userId, reviewed_at: new Date().toISOString(), ...(p.note ? { note: p.note } : {}) })
    .eq("tenant_id", a.tenantId).eq("id", id).select("subject_key, source, category").maybeSingle();
  if (error) throw new ApiError(500, "server_error");
  if (!data) throw new ApiError(404, "not_found");
  await audit(db, a, `aira.safety.${p.status}`, id);
  // confirming a flag can reach the threshold; reports about wrong answers never count against anyone
  if (p.status === "valid" && data.category !== "wrong_answer" && data.source !== "user_report")
    await enforceThreshold(db, a.tenantId, data.subject_key as string, await schoolSettings(a.tenantId, db), `u:${a.userId}`);
}

export const liftSchema = z.object({ note: z.string().trim().min(3).max(1000), dismiss_flags: z.boolean().default(false) });
/** Lifts a restriction (and optionally marks its flags as dismissed, so they cannot trigger it again). */
export async function liftRestriction(db: SupabaseClient, a: Actor, id: string, input: unknown) {
  const p = liftSchema.parse(input);
  const { data, error } = await db.from("chatbot_restrictions").update({ status: "lifted", lifted_by: a.userId, lifted_at: new Date().toISOString(), lift_note: p.note })
    .eq("tenant_id", a.tenantId).eq("id", id).eq("status", "active").select("event_ids").maybeSingle();
  if (error) throw new ApiError(500, "server_error");
  if (!data) throw new ApiError(404, "not_found");
  if (p.dismiss_flags && (data.event_ids as string[])?.length)
    await db.from("chatbot_moderation_events").update({ status: "dismissed", reviewed_by: a.userId, reviewed_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).in("id", data.event_ids as string[]);
  await audit(db, a, "aira.restriction.lift", id, { dismissFlags: p.dismiss_flags });
  invalidateSchool(a.tenantId);
}

// ---------------------------------------------------------------------------
// Handover requests
// ---------------------------------------------------------------------------
export async function listHandovers(db: SupabaseClient, a: Actor) {
  const { data, error } = await db.from("chatbot_handover_requests").select("id, kind, department, contact_name, phone, email, child_class, preferred_time, message, status, created_at, admission_lead_id")
    .eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(300);
  if (error) throw new ApiError(500, "server_error");
  return data ?? [];
}
export async function updateHandover(db: SupabaseClient, a: Actor, id: string, input: unknown) {
  const p = z.object({ status: z.enum(["new", "in_progress", "closed"]) }).parse(input);
  const { data, error } = await db.from("chatbot_handover_requests").update({ status: p.status, handled_by: a.userId, updated_at: new Date().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id).select("id");
  if (error) throw new ApiError(500, "server_error");
  if (!data?.length) throw new ApiError(404, "not_found");
  await audit(db, a, "aira.handover.update", id, p);
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------
export async function analytics(db: SupabaseClient, a: Actor, days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [{ data, error }, unanswered, sizes] = await Promise.all([
    db.from("school_assistant_daily_stats").select("*").eq("tenant_id", a.tenantId).gte("day", since.toISOString().slice(0, 10)).order("day"),
    chatStore.unanswered(a.tenantId, since.toISOString(), 30),
    chatStore.counts(a.tenantId),
  ]);
  if (error) throw new ApiError(500, "server_error");
  const rows = data ?? [];
  const sum = (k: string) => rows.reduce((s, r) => s + Number((r as Record<string, unknown>)[k] ?? 0), 0);
  const merge = (k: "topics" | "features") => {
    const out: Record<string, number> = {};
    for (const r of rows) for (const [t, n] of Object.entries((r[k] as Record<string, number>) ?? {})) out[t] = (out[t] ?? 0) + n;
    return Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, 12);
  };
  return {
    totals: { conversations: sum("conversations"), visitors: sum("visitors"), questions: sum("questions"), unanswered: sum("unanswered"), handovers: sum("handovers"), leads: sum("leads"), flagged: sum("flagged") },
    daily: rows.map((r) => ({ day: r.day, questions: r.questions, unanswered: r.unanswered, conversations: r.conversations })),
    topics: merge("topics"), features: merge("features"), unanswered, stored: sizes,
  };
}

// ---------------------------------------------------------------------------
// Theme suggestions from the school's website
// ---------------------------------------------------------------------------
export async function suggestFromWebsite(a: Actor, url: string, style: "premium" | "playful"): Promise<{ colors: Awaited<ReturnType<typeof readWebsiteColors>>; suggestions: (ThemeSuggestion & { id: string })[] }> {
  let colors;
  try { colors = await readWebsiteColors(url); } catch (e) { throw new ApiError(400, "validation_error", `Could not read that website (${(e as Error).message}). Check the address, or pick a theme below.`); }
  return { colors, suggestions: suggestThemes(colors, 6, style).map((s) => ({ ...s, id: s.theme.id })) };
}

export function themeAlternatives(themeId: string) {
  const cur = airaThemeById(themeId);
  return cur ? alternativeThemes(cur, 6) : [];
}
