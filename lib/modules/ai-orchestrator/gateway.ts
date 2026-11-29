import { ApiError } from "@/lib/api/errors";
import { GROUNDED_REFUSAL_MESSAGE } from "../chatbot/rag-engine";
import { rehydratePii, scrubPii, type KnownPiiEntities } from "../chatbot/pii-scrubber";
import type { LlmProvider } from "../chatbot/deepseek-provider";
import type { Language } from "./types";

export const TASK_CLASSES = ["intent", "qa", "reasoning", "drafting", "embedding"] as const;
export type TaskClass = (typeof TASK_CLASSES)[number];
export type Sensitivity = "public" | "internal" | "personal" | "financial";
/**
 * `in_india` is the approved regional endpoint; `local` runs inside our own process; `external` is anything else and is never used.
 * `tenant_consented` is an endpoint the school itself chose with its own key and recorded consent for: it is used only for public and
 * internal text (never personal or financial), and only after personal data has been scrubbed.
 */
export type Residency = "in_india" | "local" | "external" | "tenant_consented";

export interface ProviderRequest { taskClass: TaskClass; systemPrompt: string; userPrompt: string; snippets: readonly string[]; language: Language }
export interface ProviderOutput { text: string; inputTokens?: number; outputTokens?: number }

export interface AIModelProvider {
  readonly id: string;
  readonly residency: Residency;
  readonly taskClasses: readonly TaskClass[];
  generate(req: ProviderRequest, signal: AbortSignal): Promise<ProviderOutput>;
  stream?(req: ProviderRequest, signal: AbortSignal): AsyncIterable<string>;
  embed?(texts: readonly string[], signal: AbortSignal): Promise<number[][]>;
}

export interface GatewayRequest {
  taskClass: TaskClass;
  sensitivity: Sensitivity;
  systemPrompt: string;
  userPrompt: string;
  snippets?: readonly string[];
  language: Language;
  knownPii?: KnownPiiEntities;
  signal?: AbortSignal;
}
export interface UsageMeta { tenantId: string; userId: string | null; taskId?: string | null; agentKey: string; featureKey: string; grounded: boolean }
export interface UsageRow { user_id: string | null; task_id: string | null; agent_key: string; feature_key: string; model_id: string; input_tokens: number; output_tokens: number; latency_ms: number; pii_scrubbed: boolean; grounded: boolean; status: "ok" | "fallback" | "refused" | "error" }
export interface UsageSink { record(tenantId: string, row: UsageRow): Promise<void> }

export interface GatewayResult { text: string; modelId: string; residency: Residency; inputTokens: number; outputTokens: number; latencyMs: number; piiScrubbed: boolean; fellBack: boolean }

export const DEFAULT_TIMEOUTS: Record<TaskClass, number> = { intent: 4_000, qa: 15_000, reasoning: 25_000, drafting: 20_000, embedding: 8_000 };
const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/** Deterministic, in-process fallback. It can only restate the school's own text, so it can never leak or invent anything. */
export function createLocalProvider(): AIModelProvider {
  return {
    id: "local-deterministic", residency: "local", taskClasses: ["intent", "qa", "reasoning", "drafting"],
    async generate(req) {
      if (req.taskClass === "drafting") return { text: req.userPrompt };
      const first = req.snippets.map((s) => s.replace(/<\/?untrusted_document[^>]*>/g, "").trim()).find((s) => s.length > 0);
      if (!first) return { text: GROUNDED_REFUSAL_MESSAGE };
      const lead = req.language === "hi" ? "विद्यालय के रिकॉर्ड के अनुसार:" : "According to the school's records:";
      return { text: `${lead} ${first.replace(/\s+/g, " ").slice(0, 600)}` };
    },
  };
}

/** Lets the existing 034 provider (Bedrock Mumbai, DeepSeek direct or the deterministic one) serve the gateway; only its residency matters here. */
export function adaptLlmProvider(llm: LlmProvider): AIModelProvider {
  const residency: Residency = llm.kind === "bedrock_mumbai" ? "in_india" : llm.kind === "deterministic_fallback" ? "local" : "external";
  return {
    id: llm.kind, residency, taskClasses: ["intent", "qa", "reasoning", "drafting"],
    async generate(req) { const o = await llm.generate({ systemPrompt: req.systemPrompt, userPrompt: req.userPrompt, groundedSnippets: req.snippets, language: req.language }); return { text: o.answer }; },
  };
}

export interface GatewayOptions { providers: readonly AIModelProvider[]; /** The school's own providers, resolved per request. */ tenantProviders?: (tenantId: string) => Promise<readonly AIModelProvider[]>; usage?: UsageSink; retries?: number; timeouts?: Partial<Record<TaskClass, number>> }

export function createAiGateway(opts: GatewayOptions) {
  const local = createLocalProvider();
  const timeouts = { ...DEFAULT_TIMEOUTS, ...opts.timeouts };
  const retries = Math.max(0, opts.retries ?? 1);
  // Residency is never negotiable: an external endpoint is not a candidate for any task, whatever the sensitivity.
  const approved = opts.providers.filter((p) => p.residency !== "external");

  async function attempt(p: AIModelProvider, req: ProviderRequest, ms: number, outer?: AbortSignal): Promise<ProviderOutput> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    const onAbort = () => ac.abort();
    outer?.addEventListener("abort", onAbort);
    try {
      return await Promise.race([p.generate(req, ac.signal), new Promise<never>((_, rej) => ac.signal.addEventListener("abort", () => rej(new Error("provider_timeout"))))]);
    } finally { clearTimeout(timer); outer?.removeEventListener("abort", onAbort); }
  }

  async function log(meta: UsageMeta, row: Omit<UsageRow, "user_id" | "task_id" | "agent_key" | "feature_key" | "grounded">) {
    try { await opts.usage?.record(meta.tenantId, { user_id: meta.userId, task_id: meta.taskId ?? null, agent_key: meta.agentKey, feature_key: meta.featureKey, grounded: meta.grounded, ...row }); } catch { /* accounting must never break an answer */ }
  }

  return {
    providers: () => opts.providers.map((p) => ({ id: p.id, residency: p.residency })),

    async generate(req: GatewayRequest, meta: UsageMeta): Promise<GatewayResult> {
      if (req.signal?.aborted) throw new ApiError(408, "aborted");
      const started = Date.now();
      const snippets = req.snippets ?? [];
      const providerReq: ProviderRequest = { taskClass: req.taskClass, systemPrompt: req.systemPrompt, userPrompt: req.userPrompt, snippets, language: req.language };
      // Anything that leaves this process is scrubbed first; the local provider never leaves it, so it sees the real text.
      const scrubbed = scrubPii([req.userPrompt, ...snippets].join("\u0000"), req.knownPii);
      const [scrubbedPrompt = "", ...scrubbedSnippets] = scrubbed.scrubbedText.split("\u0000");
      const remoteReq: ProviderRequest = { ...providerReq, userPrompt: scrubbedPrompt, snippets: scrubbedSnippets, systemPrompt: scrubPii(req.systemPrompt, req.knownPii).scrubbedText };
      const piiScrubbed = Object.keys(scrubbed.tokenMap).length > 0;
      const own = req.sensitivity === "public" || req.sensitivity === "internal" ? await opts.tenantProviders?.(meta.tenantId).catch(() => []) ?? [] : [];
      const candidates = [...approved, ...own.filter((p) => p.residency === "tenant_consented")].filter((p) => (p.residency === "in_india" || p.residency === "tenant_consented") && p.taskClasses.includes(req.taskClass));

      for (const p of candidates) {
        for (let i = 0; i <= retries; i++) {
          if (req.signal?.aborted) throw new ApiError(408, "aborted");
          try {
            const out = await attempt(p, remoteReq, timeouts[req.taskClass], req.signal);
            const text = rehydratePii(out.text, scrubbed.tokenMap);
            const r: GatewayResult = { text, modelId: p.id, residency: p.residency, inputTokens: out.inputTokens ?? estimateTokens(remoteReq.userPrompt + remoteReq.systemPrompt), outputTokens: out.outputTokens ?? estimateTokens(text), latencyMs: Date.now() - started, piiScrubbed, fellBack: false };
            await log(meta, { model_id: r.modelId, input_tokens: r.inputTokens, output_tokens: r.outputTokens, latency_ms: r.latencyMs, pii_scrubbed: piiScrubbed, status: "ok" });
            return r;
          } catch { /* retry, then the next provider, then the local fallback */ }
        }
      }
      const out = await local.generate(providerReq, new AbortController().signal);
      const r: GatewayResult = { text: out.text, modelId: local.id, residency: "local", inputTokens: estimateTokens(req.userPrompt), outputTokens: estimateTokens(out.text), latencyMs: Date.now() - started, piiScrubbed: false, fellBack: candidates.length > 0 };
      await log(meta, { model_id: r.modelId, input_tokens: r.inputTokens, output_tokens: r.outputTokens, latency_ms: r.latencyMs, pii_scrubbed: false, status: candidates.length > 0 ? "fallback" : "ok" });
      return r;
    },

    /** Embeddings only from an approved in-country provider; otherwise null and retrieval stays lexical. */
    async embed(texts: readonly string[], meta: UsageMeta): Promise<number[][] | null> {
      const p = approved.find((x) => x.residency === "in_india" && x.embed && x.taskClasses.includes("embedding"));
      if (!p?.embed) return null;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeouts.embedding);
      try {
        const clean = texts.map((t) => scrubPii(t).scrubbedText);
        const v = await p.embed(clean, ac.signal);
        await log(meta, { model_id: p.id, input_tokens: estimateTokens(clean.join(" ")), output_tokens: 0, latency_ms: 0, pii_scrubbed: true, status: "ok" });
        return v;
      } catch { return null; } finally { clearTimeout(timer); }
    },
  };
}
export type AiGateway = ReturnType<typeof createAiGateway>;
