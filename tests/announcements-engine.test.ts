import { describe, expect, it } from "vitest";
import {
  filterAndLocalizeAnnouncements,
  isAnnouncementActive,
  resolveLocalizedAnnouncement,
  sortAnnouncements,
  type AnnouncementRecord,
} from "@/lib/modules/announcements/engine";
import { attachmentSchema, createAnnouncementSchema } from "@/lib/modules/announcements/schemas";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

function makeAnnouncement(overrides: Partial<AnnouncementRecord> = {}): AnnouncementRecord {
  return {
    id: "ann-1",
    tenant_id: "tenant-1",
    circular_no: "CIR/2026-27/001",
    title: "Annual Sports Day",
    title_hi: "वार्षिक खेल दिवस",
    body: "Sports day will be held on Friday.",
    body_hi: "खेल दिवस शुक्रवार को आयोजित किया जाएगा।",
    category: "general",
    priority: "normal",
    audience_roles: ["all"],
    target_tags: [],
    attachments_json: [],
    requires_acknowledgement: false,
    is_pinned: false,
    publish_at: "2026-08-01T08:00:00.000Z",
    expires_at: null,
    status: "published",
    ...overrides,
  };
}

describe("announcements engine", () => {
  it("resolves Hindi when available and falls back to English when missing", () => {
    const bilingual = makeAnnouncement();
    const hiRes = resolveLocalizedAnnouncement(bilingual, "hi");
    expect(hiRes.locale_resolved).toBe("hi");
    expect(hiRes.localized_title).toBe("वार्षिक खेल दिवस");

    const enOnly = makeAnnouncement({ title_hi: null, body_hi: "   " });
    const fallbackRes = resolveLocalizedAnnouncement(enOnly, "hi");
    expect(fallbackRes.locale_resolved).toBe("en");
    expect(fallbackRes.localized_title).toBe("Annual Sports Day");
    expect(fallbackRes.localized_body).toBe("Sports day will be held on Friday.");
  });

  it("filters out draft, future-scheduled, and expired announcements", () => {
    const now = new Date("2026-08-10T10:00:00.000Z");

    const active = makeAnnouncement({ id: "a1", publish_at: "2026-08-09T10:00:00.000Z" });
    const draft = makeAnnouncement({ id: "a2", status: "draft" });
    const future = makeAnnouncement({ id: "a3", publish_at: "2026-08-12T10:00:00.000Z" });
    const expired = makeAnnouncement({ id: "a4", expires_at: "2026-08-10T09:00:00.000Z" });

    expect(isAnnouncementActive(active, now)).toBe(true);
    expect(isAnnouncementActive(draft, now)).toBe(false);
    expect(isAnnouncementActive(future, now)).toBe(false);
    expect(isAnnouncementActive(expired, now)).toBe(false);

    const list = filterAndLocalizeAnnouncements([active, draft, future, expired], { now });
    expect(list.map((x) => x.id)).toEqual(["a1"]);
  });

  it("sorts pinned announcements first, then by publish_at descending", () => {
    const olderPinned = makeAnnouncement({ id: "p1", is_pinned: true, publish_at: "2026-08-01T00:00:00.000Z" });
    const newerNormal = makeAnnouncement({ id: "n1", is_pinned: false, publish_at: "2026-08-05T00:00:00.000Z" });
    const olderNormal = makeAnnouncement({ id: "n2", is_pinned: false, publish_at: "2026-08-02T00:00:00.000Z" });

    const sorted = sortAnnouncements([olderNormal, newerNormal, olderPinned]);
    expect(sorted.map((x) => x.id)).toEqual(["p1", "n1", "n2"]);
  });

  it("validates attachments strictly as internal storage keys and rejects raw URLs", () => {
    const valid = attachmentSchema.safeParse({
      name: "Circular.pdf",
      storage_key: "tenants/t1/circulars/2026/cir-01.pdf",
      mime_type: "application/pdf",
      size_bytes: 102400,
    });
    expect(valid.success).toBe(true);

    const rawUrl = attachmentSchema.safeParse({
      name: "Evil.pdf",
      storage_key: "https://evil.example.com/payload.pdf",
      mime_type: "application/pdf",
      size_bytes: 1024,
    });
    expect(rawUrl.success).toBe(false);

    const full = createAnnouncementSchema.safeParse({
      title: "Fee Circular",
      body: "Please review attached fee schedule.",
      attachments_json: [{ name: "Fee.pdf", storage_key: "https://public.url/fee.pdf", mime_type: "application/pdf", size_bytes: 100 }],
    });
    expect(full.success).toBe(false);
  });

  it("supports idempotent read and mandatory acknowledgement receipts", async () => {
    const receipts: Array<Record<string, unknown>> = [];
    const announcement = makeAnnouncement({
      id: "ann-ack-1",
      tenant_id: "t-1",
      requires_acknowledgement: true,
    });

    // Minimal chainable mock for SupabaseClient
    const mockDb = {
      from(table: string) {
        const filters: Array<[string, unknown]> = [];
        let pendingInsert: Record<string, unknown> | null = null;
        let pendingUpdate: Record<string, unknown> | null = null;

        const api = {
          select() { return api; },
          eq(col: string, val: unknown) { filters.push([col, val]); return api; },
          not() { return api; },
          insert(row: Record<string, unknown>) { pendingInsert = row; return api; },
          update(patch: Record<string, unknown>) { pendingUpdate = patch; return api; },
          async maybeSingle() {
            if (table === "school_announcements") return { data: announcement, error: null };
            const hit = receipts.find((r) => filters.every(([k, v]) => r[k] === v));
            return { data: hit ?? null, error: null };
          },
          async single() {
            if (pendingInsert) {
              const row = { id: `rcpt-${receipts.length + 1}`, ...pendingInsert };
              receipts.push(row);
              return { data: row, error: null };
            }
            if (pendingUpdate) {
              const hit = receipts.find((r) => filters.every(([k, v]) => r[k] === v));
              if (hit) Object.assign(hit, pendingUpdate);
              return { data: hit ?? null, error: null };
            }
            return { data: null, error: null };
          },
        };
        return api;
      },
    };

    const svc = createAnnouncementsService(mockDb as unknown as Parameters<typeof createAnnouncementsService>[0]);
    const actor = { tenantId: "t-1", userId: "parent-1", role: "parent" };

    const r1 = await svc.markRead(actor, "ann-ack-1");
    const r2 = await svc.markRead(actor, "ann-ack-1");
    expect(r1.id).toBe(r2.id);
    expect(receipts).toHaveLength(1);

    const ack1 = await svc.acknowledge(actor, "ann-ack-1", { note: "Noted and agreed" });
    const ack2 = await svc.acknowledge(actor, "ann-ack-1", { note: "Different note ignored" });
    expect(ack1.acknowledged_at).toBeTruthy();
    expect(ack2.acknowledged_at).toBe(ack1.acknowledged_at);
    expect(ack2.acknowledgement_note).toBe("Noted and agreed");
  });
});
