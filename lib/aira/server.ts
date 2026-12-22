import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRateLimiter } from "@/lib/security/rateLimiter";
import { createPushSender, vapidFromEnv } from "@/lib/modules/push/send";
import { executeScopedTools, selectToolsForQuestion } from "@/lib/modules/chatbot/tool-router";
import { createChatbotService } from "@/lib/modules/chatbot/service";
import { chatStore, type ChatScope } from "./chat-store";
import { answer as runEngine, buildIndex, noticeVisible, snippetsFor, type Answer, type Audience, type KnowledgePack, type PackIndex, type Viewer } from "./engine";
import { moderationReply, screenMessage, type ModerationResult } from "./moderation";
import { HANDOVER_CONSENT, LANGUAGE_CODES, QUICK_ACTION_IDS, SAFETY_NOTICE, noticeCategoryLabel } from "./catalog";
import { airaThemeById, airaThemeCss, themeForPalette, type AiraTheme } from "./theme";
import { resolveAvatar } from "./avatars";
import { DEFAULT_ASSISTANT_NAME, DEFAULT_NAME_FACE } from "./name-faces";
import { keepsFacts, polish } from "./llm";
import { factsFromSiteBlocks, noticesFromSiteBlocks, type SiteBlockRow } from "./site-facts";

/**
 * Aira's server side: per-school caches, the ask pipeline, moderation workflow, handover and statistics.
 *
 * Hot path (a website question): slug -> tenant (cached 60 s) -> restriction check (cached 30 s) -> rate limits ->
 * moderation -> answer cache -> engine over the in-memory pack -> optional model polish -> queue the messages
 * (written in batches) -> add to the in-memory day counts (sent once a minute). No database round trip is needed
 * for a repeat visitor once the school's pack is warm.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export interface AiraSettings {
  tenant_id: string; enabled: boolean; assistant_name: string; tagline: string; greeting: string; intro: string | null;
  visual_style: "premium" | "playful"; persona: string; avatar_style: string; avatar_key: string;
  custom_avatar_mime: string | null; custom_avatar_data: string | null; theme_id: string | null; theme_mode: "auto" | "light" | "dark";
  theme_source_url: string | null; quick_actions: string[]; languages: string[]; position: "right" | "left";
  widget_size: "compact" | "standard" | "large"; roundness: "soft" | "round" | "extra"; motion: "full" | "reduced" | "none";
  operating_hours: string | null; handover_enabled: boolean; lead_capture_enabled: boolean;
  contact_phone: string | null; contact_phone_alt: string | null; contact_email: string | null; contact_whatsapp: string | null;
  contact_address: string | null; map_url: string | null; campus_image_key: string | null;
  report_threshold: number; restriction_hours: number; notify_admins: boolean; retention_days: number; updated_at?: string;
}
export const DEFAULT_SETTINGS: Omit<AiraSettings, "tenant_id"> = {
  enabled: true, assistant_name: DEFAULT_ASSISTANT_NAME, tagline: "Your School Assistant", greeting: "Namaste!", intro: null, visual_style: "premium",
  persona: "friendly", avatar_style: "neutral", avatar_key: DEFAULT_NAME_FACE, custom_avatar_mime: null, custom_avatar_data: null,
  theme_id: null, theme_mode: "auto", theme_source_url: null, quick_actions: ["admissions", "programmes", "fees", "facilities", "location", "contact"],
  languages: ["en", "hi"], position: "right", widget_size: "standard", roundness: "round", motion: "full", operating_hours: null,
  handover_enabled: true, lead_capture_enabled: true, contact_phone: null, contact_phone_alt: null, contact_email: null,
  contact_whatsapp: null, contact_address: null, map_url: null, campus_image_key: null, report_threshold: 3, restriction_hours: 72,
  notify_admins: true, retention_days: 180,
};

/** What the browser receives: no ids of staff, no safety settings, no internal flags. */
export interface AiraPublicConfig {
  tenantSlug: string; schoolName: string; name: string; tagline: string; greeting: string; intro: string;
  style: "premium" | "playful"; persona: string; avatar: string; themeId: string; dark: boolean;
  quickActions: string[]; languages: string[]; position: "right" | "left"; size: string; roundness: string; motion: string;
  contact: { phone: string | null; email: string | null; whatsapp: string | null; address: string | null; mapUrl: string | null; hours: string | null };
  handover: boolean; leadCapture: boolean; urgent: { id: string; title: string; categoryLabel: string }[];
  explore: string[]; safetyNotice: string; consentText: string; scope: "public" | "portal" | "demo";
  /** Only for previews ("try it" in the admin console): answers are worked out in the browser and nothing is stored. */
  demoPack?: KnowledgePack;
}

// ---------------------------------------------------------------------------
// Caches (per process, bounded)
// ---------------------------------------------------------------------------
const PACK_TTL = 5 * 60_000, SETTINGS_TTL = 60_000, ANSWER_TTL = 60_000;
interface PackEntry { pack: KnowledgePack; index: PackIndex; settings: AiraSettings; at: number; restricted: Map<string, { id: string; until: string }> }
const packs = new Map<string, PackEntry>();
const packLoads = new Map<string, Promise<PackEntry>>();
const answers = new Map<string, Map<string, { a: Answer; at: number }>>();
let recentTexts = new Map<number, { texts: number[]; times: number[] }>(), recentWin = 0;
const MAX_PACKS = Number(process.env.AIRA_MAX_PACKS ?? 2000);

/** Drop everything cached for one school (called after any admin change). */
export function invalidateSchool(tenantId: string) {
  packs.delete(tenantId);
  answers.delete(tenantId);
}

function setBounded<K, V>(m: Map<K, V>, k: K, v: V, max: number) {
  m.delete(k); m.set(k, v);
  while (m.size > max) m.delete(m.keys().next().value as K);
}

export async function loadSettings(db: SupabaseClient, tenantId: string): Promise<AiraSettings> {
  const { data, error } = await db.from("school_assistant_settings").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new ApiError(500, "server_error");
  return { tenant_id: tenantId, ...DEFAULT_SETTINGS, ...(data ?? {}) } as AiraSettings;
}

/** "+91 141 400 0000", "9876543210" or "+919876543210" -> "+911414000000" / "+919876543210"; anything else -> null. */
export function normalisePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/[^\d+]/g, "");
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  if (/^0\d{10}$/.test(d)) return `+91${d.slice(1)}`;
  if (/^91\d{10}$/.test(d)) return `+${d}`;
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}

async function buildPack(db: SupabaseClient, tenantId: string, schoolName: string): Promise<PackEntry> {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const [settings, facts, notices, events, chunks, restricted, tenantRow] = await Promise.all([
    loadSettings(db, tenantId),
    db.from("school_assistant_facts").select("id, topic, question, answer, question_hi, answer_hi, keywords, audience, link_url, sort_order")
      .eq("tenant_id", tenantId).eq("status", "active").order("sort_order").limit(1000),
    db.from("school_announcements").select("id, circular_no, title, body, category, priority, publish_at, expires_at, audience_roles, link_url, show_in_assistant")
      .eq("tenant_id", tenantId).eq("status", "published").lte("publish_at", nowIso).order("publish_at", { ascending: false }).limit(150),
    db.from("school_calendar_events").select("id, title, event_type, starts_on, ends_on, audience").eq("tenant_id", tenantId).gte("ends_on", today).order("starts_on").limit(100),
    db.from("school_knowledge_chunks").select("id, audience, content, school_knowledge_docs!inner(title, category, status, expires_on)")
      .eq("tenant_id", tenantId).eq("school_knowledge_docs.status", "active").limit(600),
    db.from("chatbot_restrictions").select("id, subject_key, ends_at").eq("tenant_id", tenantId).eq("status", "active").gte("ends_at", nowIso).limit(5000),
    db.from("tenants").select("brand_config").eq("id", tenantId).maybeSingle(),
  ]);
  // what the school has already published on its website (admissions, academics, principal) is used too
  const pages = await db.from("site_pages").select("id").eq("tenant_id", tenantId).eq("status", "published").limit(50);
  const pageIds = ((pages.data ?? []) as { id: string }[]).map((p) => p.id);
  const blocks = pageIds.length
    ? await db.from("site_blocks").select("block_type, enabled, content").eq("tenant_id", tenantId).in("page_id", pageIds).in("block_type", ["admissions", "academics", "principal_desk", "notice_board", "header", "footer", "hero", "faculty"]).limit(50)
    : { data: [] };
  // Contact details typed on the Aira page win; otherwise Aira uses the ones already in the school profile.
  const profile = ((tenantRow.data?.brand_config ?? {}) as { contact?: { phone?: string; email?: string; whatsapp?: string; address?: string; mapUrl?: string } }).contact ?? {};
  const merged = {
    ...settings,
    contact_phone: settings.contact_phone ?? normalisePhone(profile.phone),
    contact_email: settings.contact_email ?? (profile.email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(profile.email) ? profile.email : null),
    contact_whatsapp: settings.contact_whatsapp ?? normalisePhone(profile.whatsapp),
    contact_address: settings.contact_address ?? (profile.address ? profile.address.slice(0, 400) : null),
    map_url: settings.map_url ?? (profile.mapUrl && /^https:\/\//.test(profile.mapUrl) ? profile.mapUrl : null),
  };
  for (const r of [facts, notices, events, chunks]) if (r.error) throw new ApiError(500, "server_error");
  const pack: KnowledgePack = {
    tenantId, schoolName, assistantName: settings.assistant_name, handover: settings.handover_enabled, leadCapture: settings.lead_capture_enabled, builtAt: Date.now(),
    contact: { phone: merged.contact_phone, phoneAlt: merged.contact_phone_alt, email: merged.contact_email, whatsapp: merged.contact_whatsapp, address: merged.contact_address, mapUrl: merged.map_url, hours: merged.operating_hours },
    facts: [
      ...((facts.data ?? []).map((f) => ({ ...f, keywords: (f.keywords as string[]) ?? [] })) as KnowledgePack["facts"]),
      ...factsFromSiteBlocks((blocks.data ?? []) as SiteBlockRow[], (facts.data ?? []) as { topic: KnowledgePack["facts"][number]["topic"] }[]),
    ],
    notices: [
      ...((notices.data ?? []).filter((n) => n.show_in_assistant !== false && (!n.expires_at || n.expires_at > nowIso)) as KnowledgePack["notices"]),
      // the website's own notice board, unless the school already posts notices here (then those are the official ones)
      ...((notices.data ?? []).length ? [] : noticesFromSiteBlocks((blocks.data ?? []) as SiteBlockRow[])),
    ],
    events: (events.data ?? []) as KnowledgePack["events"],
    passages: (chunks.data ?? []).filter((c) => {
      const d = c.school_knowledge_docs as unknown as { expires_on: string | null };
      return !d.expires_on || d.expires_on >= today;
    }).map((c) => {
      const d = c.school_knowledge_docs as unknown as { title: string; category: string };
      return { id: c.id as string, title: d.title, category: d.category, audience: c.audience as Audience, content: c.content as string };
    }),
  };
  const paused = new Map(((restricted.data ?? []) as { id: string; subject_key: string; ends_at: string }[]).map((r) => [r.subject_key, { id: r.id, until: r.ends_at }]));
  return { pack, index: buildIndex(pack), settings: merged, at: Date.now(), restricted: paused };
}

/** The school's pack, built once and shared by concurrent requests (no thundering herd on a cold cache). */
export async function schoolPack(tenantId: string, schoolName: string, db: SupabaseClient = createAdminClient()): Promise<PackEntry> {
  const hit = packs.get(tenantId);
  if (hit && Date.now() - hit.at < PACK_TTL) return hit;
  const pending = packLoads.get(tenantId);
  if (pending) return hit ?? pending; // serve the slightly old pack while a fresh one loads
  const p = buildPack(db, tenantId, schoolName)
    .then((e) => { setBounded(packs, tenantId, e, MAX_PACKS); return e; })
    .finally(() => packLoads.delete(tenantId));
  packLoads.set(tenantId, p);
  return hit ?? p;
}

export async function schoolSettings(tenantId: string, db: SupabaseClient = createAdminClient()): Promise<AiraSettings> {
  const hit = packs.get(tenantId);
  if (hit && Date.now() - hit.at < SETTINGS_TTL) return hit.settings;
  return loadSettings(db, tenantId);
}

// ---------------------------------------------------------------------------
// Public configuration and theme CSS
// ---------------------------------------------------------------------------
export function resolveTheme(settings: AiraSettings, sitePaletteId?: string | null, siteDark = false): AiraTheme {
  return airaThemeById(settings.theme_id) ?? themeForPalette(sitePaletteId ?? "sapphire-sun", settings.theme_mode, siteDark);
}

export function publicConfig(entry: PackEntry, tenantSlug: string, theme: AiraTheme, scope: "public" | "portal", viewer: Viewer = "public"): AiraPublicConfig {
  const s = entry.settings, p = entry.pack;
  const now = new Date();
  const urgent = p.notices.filter((n) => n.priority === "urgent" && noticeVisible(n, viewer, now)).slice(0, 2)
    .map((n) => ({ id: n.id, title: n.title, categoryLabel: noticeCategoryLabel(n.category) }));
  const topics = new Set(p.facts.filter((f) => f.audience === "public" || viewer !== "public").map((f) => f.topic as string));
  const has = (id: string) => {
    switch (id) {
      case "location": return !!(s.contact_address || s.map_url);
      case "contact": return !!(s.contact_phone || s.contact_email || s.contact_whatsapp);
      case "visit": case "callback": return s.handover_enabled;
      case "events": return topics.has("events") || p.notices.some((n) => ["event", "sports_day", "annual_function", "school_trip"].includes(n.category));
      case "calendar": case "holidays": return topics.has("calendar") || p.events.length > 0;
      case "exams": return topics.has("exams") || p.notices.some((n) => n.category.startsWith("exam"));
      case "support": return topics.has("parent_support") || s.handover_enabled;
      default: return topics.has(id === "programmes" ? "programmes" : id === "admissions" ? "admissions" : id) || (id === "admissions" && topics.has("eligibility"));
    }
  };
  // Quick actions and Explore tiles show only what this school has filled in: never an empty section.
  const quick = s.quick_actions.filter((id) => QUICK_ACTION_IDS.includes(id as never) && has(id));
  // keep the welcome grid full (3 or 6 tiles) with other topics this school has filled in
  for (const id of ["admissions", "fees", "programmes", "facilities", "transport", "contact", "location", "events", "calendar", "exams", "support"])
    if (quick.length < 6 && !quick.includes(id) && has(id)) quick.push(id);
  if (quick.length > 3 && quick.length < 6) quick.length = 3;
  const explore = ["admissions", "programmes", "fees", "transport", "facilities", "calendar", "events", "exams", "holidays", "contact", "location", "support"].filter(has);
  return {
    tenantSlug, schoolName: p.schoolName, name: s.assistant_name, tagline: s.tagline, greeting: s.greeting,
    intro: s.intro || `I'm ${s.assistant_name}, here to help with admissions, classes, facilities, events and everything about our school.`,
    style: s.visual_style, persona: s.persona, avatar: resolveAvatar(s.avatar_key, s.custom_avatar_data && s.custom_avatar_mime ? { mime: s.custom_avatar_mime, data: s.custom_avatar_data } : null),
    themeId: theme.id, dark: theme.dark, quickActions: quick.slice(0, 6), languages: s.languages.filter((l) => LANGUAGE_CODES.includes(l as never)),
    position: s.position, size: s.widget_size, roundness: s.roundness, motion: s.motion,
    contact: { phone: s.contact_phone, email: s.contact_email, whatsapp: s.contact_whatsapp, address: s.contact_address, mapUrl: s.map_url, hours: s.operating_hours },
    handover: s.handover_enabled, leadCapture: s.lead_capture_enabled, urgent, explore, safetyNotice: SAFETY_NOTICE, consentText: HANDOVER_CONSENT, scope,
  };
}

export { airaThemeCss };

// ---------------------------------------------------------------------------
// Identity: visitors are a salted hash of a random cookie id, per school (not linkable across schools, no raw IP)
// ---------------------------------------------------------------------------
// A server secret, so visitor keys cannot be recomputed from a cookie alone. Falls back to the audit-log IP secret.
const SALT = process.env.AIRA_VISITOR_SALT ?? createHash("sha256").update(`aira:${process.env.AUDIT_IP_HASH_SECRET ?? "dronaiq-dev-only"}`).digest("hex");
export const visitorKey = (tenantId: string, visitorId: string) => createHash("sha256").update(`${SALT}:${tenantId}:${visitorId}`).digest("hex");
export const isVisitorId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
export const newVisitorId = () => randomUUID();

export interface Who { tenantId: string; schoolName: string; viewer: Viewer; role: string; userId: string | null; visitor: string | null; scope: ChatScope }
const subjectOf = (w: Who) => (w.userId ? `u:${w.userId}` : `v:${w.visitor}`);

// ---------------------------------------------------------------------------
// Rate limits: per subject, per school (one busy school cannot starve the others)
// ---------------------------------------------------------------------------
/**
 * Fixed-window counters that forget a whole window at once: O(1) per check however many visitors there are
 * (a per-key cleanup scan would slow every request down once the map holds hundreds of thousands of visitors).
 */
/** A 52-bit FNV-1a hash: compact numeric keys for per-visitor counters (collisions are negligible at this size). */
export function h52(str: string): number {
  let a = 0x811c9dc5, b = 0x050c5d1f;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x01000193); }
  return (a >>> 0) * 0x100000 + ((b >>> 0) & 0xfffff);
}
export function windowLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  let win = -1, counts = new Map<number, number>();
  return {
    check(keyText: string) {
      const w = Math.floor(now() / windowMs);
      if (w !== win) { win = w; counts = new Map(); }
      const key = h52(keyText);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { allowed: n <= limit, remaining: Math.max(0, limit - n) };
    },
  };
}
const perSubject = windowLimiter(20, 60_000);
const perSchool = windowLimiter(Number(process.env.AIRA_SCHOOL_PER_MIN ?? 3000), 60_000);
const handoverLimit = createRateLimiter({ limit: 3, windowMs: 3600_000 });
const reportLimit = createRateLimiter({ limit: 10, windowMs: 86_400_000 });

// ---------------------------------------------------------------------------
// Statistics: summed in memory, flushed once a minute per school and day
// ---------------------------------------------------------------------------
type Counts = { conversations: number; visitors: number; questions: number; unanswered: number; handovers: number; leads: number; flagged: number };
const stats = new Map<string, { counts: Counts; topics: Record<string, number>; features: Record<string, number> }>();
const seenVisitors = new Map<string, Set<number>>();
function bump(tenantId: string, c: Partial<Counts>, topic?: string, feature?: string) {
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const key = `${tenantId}|${day}`;
  const e = stats.get(key) ?? { counts: { conversations: 0, visitors: 0, questions: 0, unanswered: 0, handovers: 0, leads: 0, flagged: 0 }, topics: {}, features: {} };
  for (const [k, v] of Object.entries(c)) e.counts[k as keyof Counts] += v ?? 0;
  if (topic) e.topics[topic] = (e.topics[topic] ?? 0) + 1;
  if (feature) e.features[feature] = (e.features[feature] ?? 0) + 1;
  stats.set(key, e);
}
function countVisitor(tenantId: string, subject: string) {
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const k = `${tenantId}|${day}`;
  let s = seenVisitors.get(k);
  if (!s) { s = new Set(); seenVisitors.set(k, s); if (seenVisitors.size > 5000) seenVisitors.delete(seenVisitors.keys().next().value as string); }
  const vk = h52(subject);
  if (s.size < 200_000 && !s.has(vk)) { s.add(vk); bump(tenantId, { visitors: 1 }); }
}
export async function flushStats(db: SupabaseClient = createAdminClient()) {
  const batch = [...stats.entries()];
  stats.clear();
  await Promise.all(batch.map(async ([key, e]) => {
    const [tenant, day] = key.split("|");
    const { error } = await db.rpc("aira_bump_stats", { p_tenant: tenant, p_day: day, p_counts: e.counts, p_topics: e.topics, p_features: e.features });
    if (error) { // put it back for the next flush rather than lose the counts
      const cur = stats.get(key);
      if (cur) { for (const k of Object.keys(e.counts) as (keyof Counts)[]) cur.counts[k] += e.counts[k]; } else stats.set(key, e);
    }
  }));
}
const flushTimer = setInterval(() => { if (stats.size) void flushStats().catch(() => undefined); }, 60_000);
flushTimer.unref?.();

// ---------------------------------------------------------------------------
// Restrictions and moderation workflow
// ---------------------------------------------------------------------------
/** Active restrictions are loaded with the school's pack (one query per school, not per message) and refreshed on any change. */
function activeRestriction(entry: PackEntry, subject: string) {
  const r = entry.restricted.get(subject);
  return r && r.until > new Date().toISOString() ? r : null;
}

async function notifyAdmins(db: SupabaseClient, tenantId: string, title: string, body: string) {
  try {
    const sender = createPushSender(db, { vapid: vapidFromEnv() });
    if (!sender.enabled) return;
    const { data } = await db.from("tenant_memberships").select("user_id").eq("tenant_id", tenantId).eq("status", "active").in("role", ["principal", "admin_staff"]).limit(50);
    await sender.sendToUsers(tenantId, (data ?? []).map((r) => r.user_id as string), { title, body, url: "/portal/principal/aira?tab=safety", tag: "aira-safety" });
  } catch { /* notifications are best effort */ }
}

/** Records an automatic flag; at the school's threshold of valid flags in 30 days, starts a temporary, reviewable restriction. */
async function recordFlag(db: SupabaseClient, who: Who, settings: AiraSettings, r: ModerationResult, messageId: string, sessionId: string, text: string) {
  const subject = subjectOf(who);
  // High-severity automatic flags count straight away; milder ones wait for a staff member to confirm them.
  const status = r.severity === "high" ? "valid" : "open";
  await db.from("chatbot_moderation_events").insert({
    tenant_id: who.tenantId, session_id: sessionId, message_id: messageId, subject_key: subject, source: "auto", reporter_key: "system",
    category: r.category, severity: r.severity, excerpt: text.slice(0, 300), note: r.reason ?? null, status,
  });
  bump(who.tenantId, { flagged: 1 });
  if (status === "valid") await enforceThreshold(db, who.tenantId, subject, settings, "system");
}

export async function enforceThreshold(db: SupabaseClient, tenantId: string, subject: string, settings: AiraSettings, by: string) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: valid } = await db.from("chatbot_moderation_events").select("id").eq("tenant_id", tenantId).eq("subject_key", subject)
    .eq("status", "valid").neq("category", "wrong_answer").gte("created_at", since).limit(50);
  const ids = (valid ?? []).map((e) => e.id as string);
  if (ids.length < settings.report_threshold) return false;
  const ends = new Date(Date.now() + settings.restriction_hours * 3600_000).toISOString();
  const { error } = await db.from("chatbot_restrictions").insert({
    tenant_id: tenantId, subject_key: subject, event_ids: ids.slice(0, 20), ends_at: ends, created_by: by,
    reason: `${ids.length} confirmed safety flags in 30 days`,
  });
  if (!error) invalidateSchool(tenantId);
  if (!error && settings.notify_admins) await notifyAdmins(db, tenantId, "Aira: a chat user was temporarily restricted", `After ${ids.length} confirmed flags. Review it in Aira → Safety.`);
  return !error;
}

// ---------------------------------------------------------------------------
// Ask
// ---------------------------------------------------------------------------
export const askSchema = z.object({
  question: z.string().trim().min(1).max(1000),
  session_id: z.string().uuid().optional(),
  language: z.enum(LANGUAGE_CODES as [string, ...string[]]).default("en"),
  student_id: z.string().uuid().optional(),
  source: z.enum(["typed", "quick", "suggestion", "explore"]).default("typed"),
});

export interface AskResult {
  session_id: string; message_id: string; answer: Answer; restricted?: { until: string; canAppeal: boolean }; moderated?: boolean;
}

const lastPurge = new Map<string, number>();

export async function ask(who: Who, input: unknown, db: SupabaseClient = createAdminClient()): Promise<AskResult> {
  const p = askSchema.parse(input);
  const subject = subjectOf(who);
  if (!perSchool.check(who.tenantId).allowed) throw new ApiError(429, "rate_limited");
  if (!perSubject.check(`${who.tenantId}|${subject}`).allowed) throw new ApiError(429, "rate_limited");

  const entry = await schoolPack(who.tenantId, who.schoolName, db);
  const restriction = activeRestriction(entry, subject);
  if (!entry.settings.enabled) throw new ApiError(404, "not_found");

  // session: reuse only a session that belongs to this same visitor or user, in this same school's store
  let session = p.session_id ? await chatStore.findSession(who.tenantId, p.session_id) : null;
  if (session && (session.visitor_key !== who.visitor || session.user_id !== who.userId)) session = null;
  if (!session) {
    session = await chatStore.createSession(who.tenantId, { scope: who.scope, user_id: who.userId, user_role: who.role, visitor_key: who.visitor, language: p.language });
    bump(who.tenantId, { conversations: 1 });
  }
  countVisitor(who.tenantId, subject);
  const purgedAt = lastPurge.get(who.tenantId) ?? 0;
  if (Date.now() - purgedAt > 86_400_000) { lastPurge.set(who.tenantId, Date.now()); void chatStore.purge(who.tenantId, entry.settings.retention_days).catch(() => undefined); }

  if (restriction) {
    const a: Answer = { text: `This chat is paused until ${new Date(restriction.until!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} after repeated safety flags. If you think this is a mistake, you can ask the school to review it.`, blocks: [], sources: [], suggestions: [], grounded: true, topic: "restricted", official: false, matchedIds: [] };
    return { session_id: session.id, message_id: randomUUID(), answer: a, restricted: { until: restriction.until!, canAppeal: true } };
  }

  // moderation, with this subject's recent messages for flood and repeat detection
  const nowMs = Date.now();
  // flood/repeat detection only needs recent minutes: the whole map is replaced every 5 minutes
  if (nowMs - recentWin > 300_000) { recentWin = nowMs; recentTexts = new Map(); }
  const sk = h52(subject);
  const rt = recentTexts.get(sk) ?? { texts: [], times: [] };
  rt.times = rt.times.filter((t) => nowMs - t < 60_000); rt.times.push(nowMs);
  const norm = p.question.toLowerCase().replace(/\s+/g, " ").trim();
  const nh = h52(norm);
  rt.texts.push(nh); if (rt.texts.length > 10) rt.texts.shift();
  recentTexts.set(sk, rt);
  const verdict = screenMessage(p.question, { sameTextCount: rt.texts.filter((t) => t === nh).length, messagesLastMinute: rt.times.length });

  if (verdict.action !== "allow") {
    const reply: Answer = { text: moderationReply(verdict, who.schoolName), blocks: verdict.category === "bullying" || verdict.category === "threat" ? contactOnly(entry.pack) : [], sources: [], suggestions: [], grounded: true, topic: "moderated", official: false, matchedIds: [] };
    const [userMsg, botMsg] = await chatStore.append(who.tenantId, session.id, [
      { session_id: session.id, role: "user", content: p.question, question: null, topic: "moderated", flagged: true, provider: null },
      { session_id: session.id, role: "assistant", content: reply.text, question: p.question, topic: "moderated", provider: "moderation" },
    ]);
    // spam is handled by rate limits; it is not a safety flag against the person
    if (verdict.category !== "spam") await recordFlag(db, who, entry.settings, verdict, userMsg!.id, session.id, p.question).catch(() => undefined);
    return { session_id: session.id, message_id: botMsg!.id, answer: reply, moderated: true };
  }

  // the answer: cached per school for a minute (notices can expire, so not longer)
  const cacheKey = `${who.viewer}|${p.language}|${norm}`;
  let perSchoolCache = answers.get(who.tenantId);
  const cached = who.viewer === "public" ? perSchoolCache?.get(cacheKey) : undefined;
  let a: Answer;
  if (cached && nowMs - cached.at < ANSWER_TTL) a = cached.a;
  else {
    a = runEngine(entry.pack, entry.index, p.question, who.viewer, { lang: p.language });
    // signed-in families: their own child's homework, timetable and exams through the existing, tested scope checks
    if ((who.viewer === "parent" || who.viewer === "student") && who.userId) a = await withPrivateRecords(db, who, p.question, p.student_id, a);
    if (a.grounded && a.topic !== "greeting") {
      const facts = snippetsFor(a);
      const rewrite = await polish({ schoolName: who.schoolName, assistantName: entry.settings.assistant_name, persona: entry.settings.persona, lang: p.language, question: p.question, facts });
      if (rewrite && keepsFacts(rewrite, facts)) a = { ...a, text: rewrite, blocks: a.blocks.filter((b) => b.type !== "steps" || p.language === "en") };
    }
    if (who.viewer === "public") {
      if (!perSchoolCache) { perSchoolCache = new Map(); setBounded(answers, who.tenantId, perSchoolCache, MAX_PACKS); }
      setBounded(perSchoolCache, cacheKey, { a, at: nowMs }, 500);
    }
  }

  const [, botMsg] = await chatStore.append(who.tenantId, session.id, [
    { session_id: session.id, role: "user", content: p.question, question: null, topic: a.topic, provider: null },
    { session_id: session.id, role: "assistant", content: a.text, question: p.question, topic: a.topic, grounded: a.grounded, provider: "aira", citations: a.sources },
  ]);
  bump(who.tenantId, { questions: 1, unanswered: a.grounded ? 0 : 1 }, a.topic, p.source);
  return { session_id: session.id, message_id: botMsg!.id, answer: a };
}

function contactOnly(pack: KnowledgePack): Answer["blocks"] {
  const c = pack.contact;
  return c.phone || c.email ? [{ type: "contact", phone: c.phone, email: c.email, whatsapp: c.whatsapp }] : [];
}

const PRIVATE_Q = /\b(homework|assignment|timetable|time table|period|my (son|daughter|child)|my exam|unit test)\b/i;
async function withPrivateRecords(db: SupabaseClient, who: Who, question: string, studentId: string | undefined, base: Answer): Promise<Answer> {
  if (!PRIVATE_Q.test(question) || !who.userId) return base;
  const role = who.viewer as "parent" | "student";
  const tools = selectToolsForQuestion(question, role).filter((t) => t !== "get_recent_notices" && t !== "get_upcoming_holidays");
  if (!tools.length) return base;
  const svc = createChatbotService(db);
  const { studentContext } = await svc.resolveStudentScope({ tenantId: who.tenantId, userId: who.userId, role: role as never }, studentId);
  if (!studentContext) return base;
  const r = await executeScopedTools({ db, tenantId: who.tenantId, role, tools, studentContext });
  if (!r.snippets.length) return base;
  return {
    text: `Here is what the school's records show for ${studentContext.studentName}:`,
    blocks: [{ type: "steps", items: r.snippets.slice(0, 8).map((s) => s.replace(/^[A-Za-z ]+: /, "")) }],
    sources: [{ kind: "calendar", label: "School records", official: true }], suggestions: base.suggestions,
    grounded: true, topic: "records", official: true, matchedIds: [],
  };
}

// ---------------------------------------------------------------------------
// Reports, appeals, handover
// ---------------------------------------------------------------------------
export const reportSchema = z.object({
  session_id: z.string().uuid(), message_id: z.string().uuid(),
  reason: z.enum(["wrong_answer", "abuse", "privacy_probe", "other"]), note: z.string().trim().max(500).optional(),
});
/** A visitor reports an answer. One report per message per person; at most 10 a day; never counted against anyone. */
export async function report(who: Who, input: unknown, db: SupabaseClient = createAdminClient()) {
  const p = reportSchema.parse(input);
  const reporter = subjectOf(who);
  if (!reportLimit.check(`${who.tenantId}|${reporter}`).allowed) throw new ApiError(429, "rate_limited");
  const msg = await chatStore.getMessage(who.tenantId, p.message_id);
  const session = msg ? await chatStore.findSession(who.tenantId, msg.session_id) : null;
  // only a message from the reporter's own conversation can be reported
  if (!msg || !session || session.id !== p.session_id || session.visitor_key !== who.visitor || session.user_id !== who.userId) throw new ApiError(404, "not_found");
  const { error } = await db.from("chatbot_moderation_events").insert({
    tenant_id: who.tenantId, session_id: session.id, message_id: msg.id, subject_key: reporter, source: "user_report", reporter_key: reporter,
    category: p.reason === "abuse" ? "other" : p.reason, severity: "low", excerpt: msg.content.slice(0, 300), note: p.note ?? null, status: "open",
  });
  if (error && error.code !== "23505") throw new ApiError(500, "server_error");
  return { ok: true };
}

export const appealSchema = z.object({ text: z.string().trim().min(10).max(1000) });
export async function appeal(who: Who, input: unknown, db: SupabaseClient = createAdminClient()) {
  const p = appealSchema.parse(input);
  const { data, error } = await db.from("chatbot_restrictions").update({ appeal_text: p.text, appealed_at: new Date().toISOString() })
    .eq("tenant_id", who.tenantId).eq("subject_key", subjectOf(who)).eq("status", "active").is("appealed_at", null).select("id");
  if (error) throw new ApiError(500, "server_error");
  if (data?.length) await notifyAdmins(db, who.tenantId, "Aira: a restriction was appealed", "Review it in Aira → Safety.");
  return { ok: true, submitted: !!data?.length };
}

const indianMobile = z.string().trim().transform((v) => v.replace(/[\s()-]/g, "")).transform((v) => (/^[6-9]\d{9}$/.test(v) ? `+91${v}` : /^91[6-9]\d{9}$/.test(v) ? `+${v}` : v))
  .refine((v) => /^\+91[6-9]\d{9}$/.test(v), "Enter a 10-digit Indian mobile number");
export const handoverSchema = z.object({
  session_id: z.string().uuid().optional(),
  kind: z.enum(["callback", "visit", "admission", "fees", "complaint", "general"]),
  name: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{M} .'-]+$/u, "Use letters only"),
  phone: indianMobile,
  email: z.string().trim().email().max(120).optional().or(z.literal("").transform(() => undefined)),
  child_name: z.string().trim().max(80).optional(),
  child_class: z.string().trim().max(40).optional(),
  preferred_time: z.string().trim().max(80).optional(),
  message: z.string().trim().max(1000).optional(),
  consent: z.literal(true),
});
const DEPT: Record<string, string> = { admission: "admissions", visit: "admissions", fees: "accounts", complaint: "principal", callback: "office", general: "office" };

export async function handover(who: Who, input: unknown, opts: { admissionsCrm: boolean }, db: SupabaseClient = createAdminClient()) {
  const p = handoverSchema.parse(input);
  if (!handoverLimit.check(`${who.tenantId}|${subjectOf(who)}`).allowed) throw new ApiError(429, "rate_limited");
  const settings = await schoolSettings(who.tenantId, db);
  if (!settings.handover_enabled) throw new ApiError(404, "not_found");
  let leadId: string | null = null;
  // admission enquiries also become leads in the admissions pipeline, when the school uses it
  if ((p.kind === "admission" || p.kind === "visit") && settings.lead_capture_enabled && opts.admissionsCrm && p.child_name && p.child_class) {
    const { data } = await db.from("admission_leads").insert({
      tenant_id: who.tenantId, parent_name: p.name, phone: p.phone, child_name: p.child_name, class_applying: p.child_class, source: "assistant",
      notes: [p.preferred_time && `Preferred time: ${p.preferred_time}`, p.message].filter(Boolean).join("\n") || null,
    }).select("id").maybeSingle();
    leadId = (data?.id as string) ?? null;
  }
  const { data: row, error } = await db.from("chatbot_handover_requests").insert({
    tenant_id: who.tenantId, session_id: p.session_id ?? null, kind: p.kind, department: DEPT[p.kind], contact_name: p.name, phone: p.phone,
    email: p.email ?? null, child_class: p.child_class ?? null, preferred_time: p.preferred_time ?? null, message: p.message ?? null,
    consent: true, consent_text: HANDOVER_CONSENT, admission_lead_id: leadId,
  }).select("id").single();
  if (error || !row) throw new ApiError(500, "server_error");
  bump(who.tenantId, { handovers: 1, leads: leadId ? 1 : 0 }, undefined, `handover_${p.kind}`);
  if (settings.notify_admins) await notifyAdmins(db, who.tenantId, `New ${p.kind === "visit" ? "campus visit" : p.kind} request from Aira`, `${p.name} would like the school to call back.`);
  // a short reference the parent can quote; it is the start of the request's own id, so the school can find it
  return { ok: true, reference: requestReference(row.id as string) };
}

export const requestReference = (id: string) => `R-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

/** Sizes of the in-memory structures (for the load test and health checks). */
export function airaMemoryStats() {
  let seen = 0; for (const s of seenVisitors.values()) seen += s.size;
  let cached = 0; for (const m of answers.values()) cached += m.size;
  return { packs: packs.size, cachedAnswers: cached, recentSubjects: recentTexts.size, seenVisitors: seen, statsKeys: stats.size };
}
