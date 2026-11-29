import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import type { AIModelProvider } from "./gateway";
import { createProviderAdapter, assertSafeBaseUrl, PROVIDER_DEFAULTS, PROVIDER_KEYS, TEST_REQUEST, type FetchLike } from "./provider-adapters";
import { decryptSecret, encryptSecret, last4 } from "./provider-crypto";

const providerKey = z.enum(PROVIDER_KEYS);

export const providerSaveInput = z.object({
  provider_key: providerKey,
  label: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  base_url: z.string().trim().max(300).nullable().optional(),
  /** Sent only when the key is being set or replaced; it is encrypted before it leaves this module and is never read back. */
  api_key: z.string().trim().min(8).max(500).optional(),
  enabled: z.boolean().optional(),
  /** The principal's recorded agreement that school text, with personal details removed, may be sent to this provider. */
  external_consent: z.boolean().optional(),
}).strict();

export const providerKeyParam = providerKey;
export const providerEnableInput = z.object({ enabled: z.boolean() }).strict();

export interface ProviderConfigRow { id: string; provider_key: string; label: string; model: string; base_url: string | null; key_last4: string; enabled: boolean; external_consent: boolean; consent_at: string | null; last_test_at: string | null; last_test_ok: boolean | null; updated_at: string }
interface RuntimeRow { provider_key: (typeof PROVIDER_KEYS)[number]; model: string; base_url: string | null; key_ciphertext: string }

/** School-owned provider settings. The key is encrypted here, stored as ciphertext and decrypted only to make a call. */
export function createProviderConfigService(rpc: Rpc, opts: { fetchImpl?: FetchLike; encryptionKey?: Buffer } = {}) {
  const enc = (plain: string, tenantId: string) => encryptSecret(plain, tenantId, opts.encryptionKey);
  const dec = (cipher: string, tenantId: string) => decryptSecret(cipher, tenantId, opts.encryptionKey);

  function build(tenantId: string, r: RuntimeRow): AIModelProvider {
    return createProviderAdapter({ providerKey: r.provider_key, model: r.model, baseUrl: r.base_url, apiKey: dec(r.key_ciphertext, tenantId), fetchImpl: opts.fetchImpl });
  }

  return {
    defaults: () => PROVIDER_DEFAULTS,
    list: (c: { tenantId: string }) => call<ProviderConfigRow[]>(rpc, "ai_provider_list", { p_tenant_id: c.tenantId }),

    async save(c: { tenantId: string; userId: string }, raw: unknown) {
      const i = providerSaveInput.parse(raw);
      const d = PROVIDER_DEFAULTS[i.provider_key];
      const base = i.base_url === undefined ? undefined : i.base_url === null || i.base_url === "" ? null : i.base_url;
      if (i.provider_key === "openai_compatible" && base === null) throw new ApiError(422, "An OpenAI-compatible provider needs an endpoint URL.");
      if (base) { try { assertSafeBaseUrl(base); } catch (e) { throw new ApiError(422, (e as Error).message); } }
      const data: Record<string, unknown> = { provider_key: i.provider_key, label: i.label ?? d.label, model: i.model ?? d.model, enabled: i.enabled ?? false, external_consent: i.external_consent ?? false };
      if (!data.model) throw new ApiError(422, "A model name is required.");
      if (base !== undefined) data.base_url = base;
      if (i.api_key) { data.key_ciphertext = enc(i.api_key, c.tenantId); data.key_last4 = last4(i.api_key); }
      return call<ProviderConfigRow[]>(rpc, "ai_provider_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: data });
    },

    setEnabled: (c: { tenantId: string; userId: string }, key: string, enabled: boolean) => call<ProviderConfigRow[]>(rpc, "ai_provider_set_enabled", { p_tenant_id: c.tenantId, p_actor: c.userId, p_provider_key: providerKey.parse(key), p_enabled: enabled }),
    remove: (c: { tenantId: string; userId: string }, key: string) => call<ProviderConfigRow[]>(rpc, "ai_provider_delete", { p_tenant_id: c.tenantId, p_actor: c.userId, p_provider_key: providerKey.parse(key) }),

    /** Sends one harmless request with the stored key. The outcome is recorded; the key and the provider's reply text are not returned. */
    async test(c: { tenantId: string; userId: string }, key: string) {
      const k = providerKey.parse(key);
      const rows = await call<RuntimeRow[]>(rpc, "ai_provider_runtime", { p_tenant_id: c.tenantId });
      // a provider that is not yet enabled cannot be tested through the runtime view, so the saved row is read through the same path after enabling
      const row = rows.find((r) => r.provider_key === k);
      if (!row) throw new ApiError(409, "Turn the provider on, with consent recorded, before testing the connection.");
      let ok = false;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 10_000);
      try { ok = (await build(c.tenantId, row).generate(TEST_REQUEST, ac.signal)).text.length > 0; } catch { ok = false; } finally { clearTimeout(timer); }
      await call(rpc, "ai_provider_record_test", { p_tenant_id: c.tenantId, p_actor: c.userId, p_provider_key: k, p_ok: ok });
      return { ok };
    },

    /** The school's enabled, consented providers as gateway providers. A row that cannot be decrypted or built is skipped, never fatal. */
    async tenantProviders(tenantId: string): Promise<AIModelProvider[]> {
      const rows = await call<RuntimeRow[]>(rpc, "ai_provider_runtime", { p_tenant_id: tenantId });
      const out: AIModelProvider[] = [];
      for (const r of rows) { try { out.push(build(tenantId, r)); } catch { /* skip */ } }
      return out;
    },
  };
}
export type ProviderConfigService = ReturnType<typeof createProviderConfigService>;
