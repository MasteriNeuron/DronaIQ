import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomBytes } from "node:crypto";
import { as, createDb, denied } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { createAiOrchestratorService } from "@/lib/modules/ai-orchestrator/service";
import { createAiGateway, type AIModelProvider } from "@/lib/modules/ai-orchestrator/gateway";
import { assertSafeBaseUrl, createProviderAdapter, type FetchLike } from "@/lib/modules/ai-orchestrator/provider-adapters";
import { decryptSecret, encryptSecret, KeyConfigError, loadEncryptionKey } from "@/lib/modules/ai-orchestrator/provider-crypto";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const PRINCIPAL = "10000000-0000-4000-8000-0000000000a1";
const TEACHER = "10000000-0000-4000-8000-0000000000d1";
const PRINCIPAL_B = "10000000-0000-4000-8000-0000000000b1";
const KEY = randomBytes(32);
const SECRET = "sk-live-super-secret-key-1234";
let db: PGlite, rpc: Rpc;
const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
let reply: unknown = { choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } };
let httpOk = true;
const fakeFetch: FetchLike = async (url, init) => { calls.push({ url, headers: init.headers, body: init.body }); return { ok: httpOk, status: httpOk ? 200 : 401, json: async () => reply }; };
const svc = () => createAiOrchestratorService(rpc as never, { fetchImpl: fakeFetch, encryptionKey: KEY });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { return e instanceof RpcError ? e.code : (e as { status?: number }).status ?? (e as Error).name; } throw new Error("expected a failure"); };

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${PRINCIPAL}'), ('${TEACHER}'), ('${PRINCIPAL_B}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'Sunrise'), ('${TB}', 'school-b', 'CBSE', 'Other');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${PRINCIPAL}', 'principal', 'active'), ('${TA}', '${TEACHER}', 'teacher', 'active'), ('${TB}', '${PRINCIPAL_B}', 'principal', 'active');
  `);
}, 240_000);

describe("key encryption", () => {
  it("round-trips, never stores the plaintext, and binds the school", () => {
    const c = encryptSecret(SECRET, TA, KEY);
    expect(c).not.toContain(SECRET);
    expect(decryptSecret(c, TA, KEY)).toBe(SECRET);
    expect(() => decryptSecret(c, TB, KEY)).toThrow();
    expect(() => decryptSecret(c.slice(0, -2) + "xx", TA, KEY)).toThrow();
    expect(encryptSecret(SECRET, TA, KEY)).not.toBe(c);
  });
  it("refuses to run without a proper key", () => {
    expect(() => loadEncryptionKey(undefined)).toThrow(KeyConfigError);
    expect(() => loadEncryptionKey(Buffer.from("short").toString("base64"))).toThrow(KeyConfigError);
    expect(loadEncryptionKey(KEY.toString("base64")).length).toBe(32);
  });
});

describe("adapters", () => {
  const mk = (providerKey: "deepseek" | "openai" | "anthropic" | "google_gemini" | "openai_compatible", baseUrl: string | null = null) => createProviderAdapter({ providerKey, model: "m1", baseUrl, apiKey: SECRET, fetchImpl: fakeFetch });
  const req = { taskClass: "qa" as const, systemPrompt: "sys", userPrompt: "hi", snippets: ["doc"], language: "en" as const };
  it("speaks each provider's wire format with the key only in the header", async () => {
    calls.length = 0;
    await mk("deepseek").generate(req, new AbortController().signal);
    expect(calls[0]!.url).toBe("https://api.deepseek.com/chat/completions");
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    reply = { content: [{ type: "text", text: "A" }], usage: { input_tokens: 3, output_tokens: 1 } };
    const a = await mk("anthropic").generate(req, new AbortController().signal);
    expect(a).toEqual({ text: "A", inputTokens: 3, outputTokens: 1 });
    expect(calls[1]!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[1]!.headers["x-api-key"]).toBe(SECRET);
    reply = { candidates: [{ content: { parts: [{ text: "G" }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 } };
    expect((await mk("google_gemini").generate(req, new AbortController().signal)).text).toBe("G");
    expect(calls[2]!.url).toContain("/v1beta/models/m1:generateContent");
    reply = { choices: [{ message: { content: "O" } }] };
    expect((await mk("openai_compatible", "https://llm.example.org/v1").generate(req, new AbortController().signal)).text).toBe("O");
    expect(calls[3]!.url).toBe("https://llm.example.org/v1/chat/completions");
    for (const c of calls) expect(c.body).not.toContain(SECRET);
  });
  it("reports a failed call by status only, never the key", async () => {
    httpOk = false;
    const e = await mk("openai").generate(req, new AbortController().signal).catch((x: Error) => x);
    httpOk = true;
    expect((e as Error).message).toBe("provider_http_401");
  });
  it("only accepts public https endpoints", () => {
    for (const bad of ["http://api.example.com", "https://localhost/v1", "https://127.0.0.1", "https://10.0.0.5/x", "https://192.168.1.2", "https://172.20.1.1", "https://169.254.169.254/latest", "https://metadata.google.internal", "https://user:pw@example.com", "not a url"]) expect(() => assertSafeBaseUrl(bad), bad).toThrow();
    expect(assertSafeBaseUrl("https://api.example.com/v1/")).toBe("https://api.example.com/v1");
  });
});

describe("school-owned provider settings", () => {
  const p = { tenantId: TA, userId: PRINCIPAL };
  it("stores only ciphertext and returns only the last four characters", async () => {
    const s = svc();
    const out = await s.providerConfig.save(p, { provider_key: "deepseek", api_key: SECRET });
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(out[0]).toMatchObject({ provider_key: "deepseek", model: "deepseek-chat", key_last4: "1234", enabled: false, external_consent: false });
    expect(out[0]).not.toHaveProperty("key_ciphertext");
    const raw = (await db.query<{ key_ciphertext: string }>(`select key_ciphertext from public.ai_provider_configs where tenant_id = $1`, [TA])).rows[0]!;
    expect(raw.key_ciphertext).not.toContain(SECRET);
    expect(decryptSecret(raw.key_ciphertext, TA, KEY)).toBe(SECRET);
    expect(JSON.stringify((await db.query(`select metadata from public.audit_logs where action like 'ai.provider%'`).catch(() => ({ rows: [] }))).rows)).not.toContain(SECRET);
  });
  it("cannot be turned on without recorded consent, and a key is required the first time", async () => {
    const s = svc();
    expect(await code(s.providerConfig.setEnabled(p, "deepseek", true))).toBe("22023");
    expect(await code(s.providerConfig.save(p, { provider_key: "openai", enabled: true, external_consent: true }))).toBe("22023");
    expect(await code(s.providerConfig.save(p, { provider_key: "openai_compatible", api_key: SECRET }))).toBe(422);
  });
  it("is for the principal only and is private to each school", async () => {
    const s = svc();
    expect(await code(s.providerConfig.save({ tenantId: TA, userId: TEACHER }, { provider_key: "openai", api_key: SECRET }))).toBe("42501");
    expect(await code(s.providerConfig.save({ tenantId: TA, userId: PRINCIPAL_B }, { provider_key: "openai", api_key: SECRET }))).toBe("42501");
    expect(await s.providerConfig.list({ tenantId: TB })).toEqual([]);
  });
  it("tests the connection once enabled with consent, and records only pass or fail", async () => {
    const s = svc();
    await s.providerConfig.save(p, { provider_key: "deepseek", external_consent: true, enabled: true });
    const t = await s.providerConfig.test(p, "deepseek");
    expect(t).toEqual({ ok: true });
    expect((await s.providerConfig.list(p))[0]).toMatchObject({ enabled: true, external_consent: true, last_test_ok: true });
    httpOk = false;
    expect(await s.providerConfig.test(p, "deepseek")).toEqual({ ok: false });
    httpOk = true;
  });
  it("is unreadable and unwritable by any signed-in client", async () => {
    for (const role of ["authenticated", "anon"] as const) {
      expect(await denied(as(db, { role, userId: PRINCIPAL }, () => db.query(`select key_ciphertext from public.ai_provider_configs`))), role).toMatch(/permission denied|42501/i);
      expect(await denied(as(db, { role, userId: PRINCIPAL }, () => db.query(`insert into public.ai_provider_configs (tenant_id, provider_key, label, model, key_ciphertext, key_last4) values ('${TA}', 'openai', 'x', 'm', 'c', '1')`))), role).toMatch(/permission denied|42501/i);
      expect(await denied(as(db, { role, userId: PRINCIPAL }, () => db.query(`select public.ai_provider_runtime('${TA}')`))), role).toMatch(/permission denied|42501/i);
    }
  });
  it("can be removed", async () => {
    const s = svc();
    expect(await s.providerConfig.remove(p, "deepseek")).toEqual([]);
    expect(await code(s.providerConfig.remove(p, "deepseek"))).toBe("P0404");
  });
});

describe("gateway use of a school's own provider", () => {
  const own = (seen: string[]): AIModelProvider => ({ id: "deepseek:deepseek-chat", residency: "tenant_consented", taskClasses: ["qa", "intent"], async generate(r) { seen.push(r.userPrompt); return { text: "own answer" }; } });
  const meta = { tenantId: TA, userId: null, agentKey: "x", featureKey: "y", grounded: true };
  const base = { taskClass: "qa" as const, systemPrompt: "s", userPrompt: "Call Rohan on 9876543210", language: "en" as const, knownPii: undefined };
  it("is used for public and internal text, with personal details scrubbed first", async () => {
    const seen: string[] = [];
    const gw = createAiGateway({ providers: [], tenantProviders: async () => [own(seen)] });
    const r = await gw.generate({ ...base, sensitivity: "internal" }, meta);
    expect(r.modelId).toBe("deepseek:deepseek-chat");
    expect(seen[0]).not.toContain("9876543210");
  });
  it("is never used for personal or financial text", async () => {
    const seen: string[] = [];
    const gw = createAiGateway({ providers: [], tenantProviders: async () => [own(seen)] });
    for (const sensitivity of ["personal", "financial"] as const) expect((await gw.generate({ ...base, sensitivity }, meta)).modelId).toBe("local-deterministic");
    expect(seen).toEqual([]);
  });
  it("falls back to the in-process answer if the provider lookup or the call fails", async () => {
    const down: AIModelProvider = { ...own([]), async generate() { throw new Error("boom"); } };
    expect((await createAiGateway({ providers: [], retries: 0, tenantProviders: async () => [down] }).generate({ ...base, sensitivity: "internal" }, meta)).fellBack).toBe(true);
    expect((await createAiGateway({ providers: [], tenantProviders: async () => { throw new Error("db"); } }).generate({ ...base, sensitivity: "internal" }, meta)).modelId).toBe("local-deterministic");
  });
  it("still refuses an endpoint labelled external", async () => {
    let n = 0;
    const ext: AIModelProvider = { id: "x", residency: "external", taskClasses: ["qa"], async generate() { n++; return { text: "no" }; } };
    expect((await createAiGateway({ providers: [ext], tenantProviders: async () => [ext] }).generate({ ...base, sensitivity: "public" }, meta)).modelId).toBe("local-deterministic");
    expect(n).toBe(0);
  });
});
