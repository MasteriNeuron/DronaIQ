import { createHash } from "node:crypto";
import { call, type Rpc } from "@/lib/db/rpc";
import { chunkDocumentText } from "../chatbot/rag-engine";
import type { KnowledgeAudience } from "../chatbot/schemas";
import { istDate } from "../attendance/service";
import type { Row } from "./types";

interface Announcement { id: string; title: string; body: string; audience_roles: string[]; status: string; publish_at: string; expires_at: string | null }
interface SyncedDoc { source_id: string; doc_id: string; content_sha256: string; audience: string; status: string; title: string; expires_on: string | null }

/**
 * A circular is shown to the school's families or staff, never to the public site, so it can only ever map to a members' audience.
 * Anything that names parents, students or everyone is for students_parents; staff-only circulars stay staff_only.
 */
export function audienceForAnnouncement(roles: readonly string[]): KnowledgeAudience {
  const r = roles.map((x) => x.toLowerCase());
  // only a circular explicitly marked public may reach the public assistant; "all" means everyone at the school
  if (r.includes("public")) return "public";
  return r.length === 0 || r.some((x) => ["all", "parent", "parents", "student", "students"].includes(x)) ? "students_parents" : "staff_only";
}

export const isLive = (a: Pick<Announcement, "status" | "publish_at" | "expires_at">, at: Date) =>
  a.status === "published" && new Date(a.publish_at) <= at && (!a.expires_at || new Date(a.expires_at) > at);

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export interface SyncResult { created: number; updated: number; archived: number; unchanged: number }

/** Idempotent: running it twice changes nothing the second time. Unpublished, expired or deleted circulars are archived, not left searchable. */
export function createKnowledgeSync(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  return {
    async syncAnnouncements(actor: { tenantId: string; userId: string }): Promise<SyncResult> {
      const at = now();
      const r = await call<{ announcements: Announcement[]; docs: SyncedDoc[] }>(db, "ai_announcements_for_sync", { p_tenant_id: actor.tenantId, p_actor: actor.userId });
      const docs = new Map(r.docs.map((d) => [d.source_id, d]));
      const live = r.announcements.filter((a) => isLive(a, at));
      const liveIds = new Set(live.map((a) => a.id));
      const upserts: Row[] = [];
      let unchanged = 0;
      for (const a of live) {
        const raw = `${a.title}\n\n${a.body}`.trim();
        const audience = audienceForAnnouncement(a.audience_roles);
        const expires = a.expires_at ? istDate(new Date(a.expires_at)) : null;
        const have = docs.get(a.id);
        if (have && have.status === "active" && have.content_sha256 === sha(raw) && have.audience === audience && (have.expires_on ?? null) === expires && have.title === a.title.slice(0, 240)) { unchanged++; continue; }
        const chunks = chunkDocumentText(raw);
        if (chunks.length === 0) continue;
        upserts.push({ source_id: a.id, title: a.title, audience, raw_content: raw, content_sha256: sha(raw), expires_on: expires, chunks });
      }
      const archive = r.docs.filter((d) => d.status === "active" && !liveIds.has(d.source_id)).map((d) => d.source_id);
      if (upserts.length === 0 && archive.length === 0) return { created: 0, updated: 0, archived: 0, unchanged };
      const out = await call<{ created: number; updated: number; archived: number }>(db, "ai_knowledge_apply", { p_tenant_id: actor.tenantId, p_actor: actor.userId, p_upserts: upserts, p_archive_source_ids: archive });
      return { ...out, unchanged };
    },
  };
}
export type KnowledgeSync = ReturnType<typeof createKnowledgeSync>;
