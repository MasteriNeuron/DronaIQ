import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  resolveLocalizedAnnouncement,
  type AnnouncementRecord,
} from "./engine";
import {
  acknowledgeAnnouncementSchema,
  createAnnouncementSchema,
  patchAnnouncementSchema,
} from "./schemas";

export interface AnnouncementActor {
  tenantId: string;
  userId: string;
  role: string;
}

const ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);

export function createAnnouncementsService(db: SupabaseClient) {
  return {
    async list(
      actor: AnnouncementActor,
      opts: {
        category?: string;
        priority?: string;
        tag?: string;
        locale?: "en" | "hi";
        status?: string;
        cursor?: string;
        limit?: number;
      },
    ) {
      const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
      const locale = opts.locale === "hi" ? "hi" : "en";
      const isAdmin = ADMIN_ROLES.has(actor.role);
      const nowIso = new Date().toISOString();

      let query = db
        .from("school_announcements")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("is_pinned", { ascending: false })
        .order("publish_at", { ascending: false })
        .limit(limit + 1);

      if (!isAdmin) {
        query = query
          .eq("status", "published")
          .lte("publish_at", nowIso)
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .or(`audience_roles.cs.{all},audience_roles.cs.{${actor.role}}`);
      } else if (opts.status) {
        query = query.eq("status", opts.status);
      }

      if (opts.category) query = query.eq("category", opts.category);
      if (opts.priority) query = query.eq("priority", opts.priority);
      if (opts.tag) query = query.contains("target_tags", [opts.tag]);
      if (opts.cursor) query = query.lt("publish_at", opts.cursor);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");

      const rows = (data ?? []) as AnnouncementRecord[];
      const hasMore = rows.length > limit;
      const sliced = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? sliced[sliced.length - 1]?.publish_at ?? null : null;

      return {
        items: sliced.map((r) => resolveLocalizedAnnouncement(r, locale)),
        next_cursor: nextCursor,
      };
    },

    async getById(actor: AnnouncementActor, id: string, locale: "en" | "hi" = "en") {
      const { data, error } = await db
        .from("school_announcements")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      const record = data as AnnouncementRecord;
      if (!ADMIN_ROLES.has(actor.role)) {
        const nowMs = Date.now();
        if (
          record.status !== "published" ||
          Date.parse(record.publish_at) > nowMs ||
          (record.expires_at && Date.parse(record.expires_at) <= nowMs) ||
          !(record.audience_roles.includes("all") || record.audience_roles.includes(actor.role))
        ) {
          throw new ApiError(404, "not_found");
        }
      }

      return resolveLocalizedAnnouncement(record, locale);
    },

    async create(actor: AnnouncementActor, input: unknown) {
      const parsed = createAnnouncementSchema.parse(input);
      const { data, error } = await db
        .from("school_announcements")
        .insert({
          tenant_id: actor.tenantId,
          circular_no: parsed.circular_no ?? null,
          title: parsed.title,
          title_hi: parsed.title_hi ?? null,
          body: parsed.body,
          body_hi: parsed.body_hi ?? null,
          category: parsed.category,
          priority: parsed.priority,
          audience_roles: parsed.audience_roles,
          target_tags: parsed.target_tags,
          attachments_json: parsed.attachments_json,
          requires_acknowledgement: parsed.requires_acknowledgement,
          is_pinned: parsed.is_pinned,
          publish_at: parsed.publish_at ?? new Date().toISOString(),
          expires_at: parsed.expires_at ?? null,
          status: parsed.status,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "announcement.created",
        resourceType: "school_announcements",
        resourceId: data.id as string,
        metadata: { category: parsed.category, priority: parsed.priority, status: parsed.status },
      });

      return data;
    },

    async update(actor: AnnouncementActor, id: string, input: unknown) {
      const parsed = patchAnnouncementSchema.parse(input);
      const { data, error } = await db
        .from("school_announcements")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "announcement.updated",
        resourceType: "school_announcements",
        resourceId: id,
      });

      return data;
    },

    async remove(actor: AnnouncementActor, id: string) {
      const { data, error } = await db
        .from("school_announcements")
        .delete()
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("id")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "announcement.deleted",
        resourceType: "school_announcements",
        resourceId: id,
      });

      return { deleted: true, id };
    },

    async publish(actor: AnnouncementActor, id: string) {
      const { data: existing, error: fetchErr } = await db
        .from("school_announcements")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");

      if (existing.status !== "draft" && existing.status !== "scheduled") {
        throw new ApiError(409, "conflict", `Cannot publish announcement from status ${existing.status}`);
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("school_announcements")
        .update({
          status: "published",
          publish_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "announcement.published",
        resourceType: "school_announcements",
        resourceId: id,
        metadata: { circular_no: data.circular_no ?? null },
      });

      return data;
    },

    async markRead(actor: AnnouncementActor, announcementId: string) {
      await this.getById(actor, announcementId);

      const { data: existing } = await db
        .from("announcement_receipts")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("announcement_id", announcementId)
        .eq("user_id", actor.userId)
        .maybeSingle();

      if (existing) return existing;

      const { data, error } = await db
        .from("announcement_receipts")
        .insert({
          tenant_id: actor.tenantId,
          announcement_id: announcementId,
          user_id: actor.userId,
          read_at: new Date().toISOString(),
        })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");
      return data;
    },

    async acknowledge(actor: AnnouncementActor, announcementId: string, input: unknown) {
      const parsed = acknowledgeAnnouncementSchema.parse(input ?? {});
      await this.getById(actor, announcementId);

      const { data: existing } = await db
        .from("announcement_receipts")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("announcement_id", announcementId)
        .eq("user_id", actor.userId)
        .maybeSingle();

      if (existing?.acknowledged_at) {
        return existing;
      }

      const nowIso = new Date().toISOString();
      if (existing) {
        const { data, error } = await db
          .from("announcement_receipts")
          .update({
            acknowledged_at: nowIso,
            acknowledgement_note: parsed.note ?? existing.acknowledgement_note ?? null,
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", existing.id)
          .select("*")
          .single();

        if (error || !data) throw new ApiError(500, "server_error");
        return data;
      }

      const { data, error } = await db
        .from("announcement_receipts")
        .insert({
          tenant_id: actor.tenantId,
          announcement_id: announcementId,
          user_id: actor.userId,
          read_at: nowIso,
          acknowledged_at: nowIso,
          acknowledgement_note: parsed.note ?? null,
        })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");
      return data;
    },

    async getStats(tenantId: string, announcementId: string) {
      const { data: ann, error: annErr } = await db
        .from("school_announcements")
        .select("id, requires_acknowledgement")
        .eq("tenant_id", tenantId)
        .eq("id", announcementId)
        .maybeSingle();

      if (annErr) throw new ApiError(500, "server_error");
      if (!ann) throw new ApiError(404, "not_found");

      const { count: readCount, error: readErr } = await db
        .from("announcement_receipts")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("announcement_id", announcementId);

      if (readErr) throw new ApiError(500, "server_error");

      const { count: ackCount, error: ackErr } = await db
        .from("announcement_receipts")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("announcement_id", announcementId)
        .not("acknowledged_at", "is", null);

      if (ackErr) throw new ApiError(500, "server_error");

      return {
        announcement_id: announcementId,
        requires_acknowledgement: Boolean(ann.requires_acknowledgement),
        read_count: readCount ?? 0,
        acknowledged_count: ackCount ?? 0,
      };
    },
  };
}
