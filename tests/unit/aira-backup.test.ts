import { it, expect } from "vitest";
import { mkdtempSync, existsSync, statSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
it("backup", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bk-")); process.env.AIRA_CHAT_DIR = dir;
  const { chatStore, schoolsWithChats } = await import("@/lib/aira/chat-store");
  const T = "cccccccc-0000-4000-8000-000000000003";
  const s = await chatStore.createSession(T, { scope: "public_website", user_id: null, user_role: "public", visitor_key: "v", language: "en" });
  await chatStore.append(T, s.id, [{ session_id: s.id, role: "user", content: "hi", question: null, topic: null, provider: null }]);
  await chatStore.backupTo(T, join(dir, "copy.db"));
  expect(existsSync(join(dir, "copy.db")) && statSync(join(dir, "copy.db")).size > 0).toBe(true);
  expect(schoolsWithChats()).toEqual([T]);
});
