import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The per-school SQLite chat store, on real files in a temporary folder. */
const dir = mkdtempSync(join(tmpdir(), "aira-"));
process.env.AIRA_CHAT_DIR = dir;
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";
let chatStore: typeof import("@/lib/aira/chat-store").chatStore;
beforeAll(async () => { ({ chatStore } = await import("@/lib/aira/chat-store")); });
afterAll(() => { chatStore.closeAll(); rmSync(dir, { recursive: true, force: true }); });

describe("chat store", () => {
  it("keeps each school in its own database file", async () => {
    const sa = await chatStore.createSession(A, { scope: "public_website", user_id: null, user_role: "public", visitor_key: "v1", language: "en" });
    await chatStore.append(A, sa.id, [{ session_id: sa.id, role: "user", content: "fees?", question: null, topic: null, provider: null }]);
    const sb = await chatStore.createSession(B, { scope: "public_website", user_id: null, user_role: "public", visitor_key: "v1", language: "en" });
    chatStore.flushAll();
    expect(readdirSync(join(dir, "schools")).filter((f) => f.endsWith(".db")).sort()).toEqual([`${A}.db`, `${B}.db`]);
    // school B cannot see school A's session or messages, even with the exact ids
    expect(await chatStore.findSession(B, sa.id)).toBeNull();
    expect(await chatStore.listMessages(B, sa.id)).toEqual([]);
    expect((await chatStore.listMessages(A, sa.id)).map((m) => m.content)).toEqual(["fees?"]);
    expect(await chatStore.findSession(A, sb.id)).toBeNull();
  });
  it("refuses tenant ids that are not UUIDs (no path tricks)", async () => {
    await expect(chatStore.findSession("../../etc/passwd", A)).rejects.toThrow("invalid tenant id");
    await expect(chatStore.counts("aaaa.db")).rejects.toThrow("invalid tenant id");
  });
  it("batches writes but reads its own writes", async () => {
    const s = await chatStore.createSession(A, { scope: "public_website", user_id: null, user_role: "public", visitor_key: "v2", language: "en" });
    expect((await chatStore.findSession(A, s.id))?.id).toBe(s.id); // still queued, still visible
    const rows = await chatStore.append(A, s.id, Array.from({ length: 250 }, (_, i) => ({ session_id: s.id, role: "user" as const, content: `q${i}`, question: null, topic: null, provider: null })));
    expect(rows).toHaveLength(250);
    expect(await chatStore.listMessages(A, s.id, 1000)).toHaveLength(250);
    expect(await chatStore.visitorMessagesSince(A, "v2", new Date(Date.now() - 60_000).toISOString())).toBe(250);
  });
  it("groups unanswered questions and purges old conversations", async () => {
    const s = await chatStore.createSession(A, { scope: "public_website", user_id: null, user_role: "public", visitor_key: "v3", language: "en" });
    for (const q of ["Swimming pool?", "swimming pool?", "Horse riding?"]) await chatStore.append(A, s.id, [{ session_id: s.id, role: "assistant", content: "I don't know", question: q, topic: "unknown", grounded: false, provider: "aira" }]);
    const u = await chatStore.unanswered(A, new Date(Date.now() - 60_000).toISOString());
    expect(u[0]).toMatchObject({ q: "swimming pool?", n: 2 });
    expect(await chatStore.purge(A, -1)).toBeGreaterThan(0); // cutoff a day in the future: everything is older
    expect((await chatStore.counts(A)).messages).toBe(0);
    expect((await chatStore.counts(B)).sessions).toBe(1); // another school's retention is its own
  });
});
