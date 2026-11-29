import { GROUNDED_REFUSAL_MESSAGE } from "./rag-engine";

export type DeepSeekBackendKind =
  | "bedrock_mumbai"
  | "deepseek_direct"
  | "deterministic_fallback";

export interface DeepSeekConfig {
  provider: DeepSeekBackendKind;
  endpointUrl: string;
  apiKey?: string;
  model: string;
  region?: string;
  timeoutMs: number;
}

export interface LlmGenerateInput {
  systemPrompt: string;
  userPrompt: string;
  groundedSnippets: readonly string[];
  language: "en" | "hi";
}

export interface LlmGenerateOutput {
  answer: string;
  providerUsed: DeepSeekBackendKind;
}

export interface LlmProvider {
  readonly kind: DeepSeekBackendKind;
  generate(input: LlmGenerateInput): Promise<LlmGenerateOutput>;
}

/**
 * Resolves DeepSeek provider configuration with safe defaults and mockable overrides
 * (avoids reading new env keys at module import time).
 */
export function getDeepSeekConfig(
  overrides: Partial<DeepSeekConfig> = {},
): DeepSeekConfig {
  const provider: DeepSeekBackendKind =
    overrides.provider ?? (overrides.apiKey ? "deepseek_direct" : "deterministic_fallback");

  const defaultEndpoint =
    provider === "bedrock_mumbai"
      ? "https://bedrock-runtime.ap-south-1.amazonaws.com/model/deepseek.r1-v1:0/invoke"
      : "https://api.deepseek.com/chat/completions";

  return {
    provider,
    endpointUrl: overrides.endpointUrl ?? defaultEndpoint,
    apiKey: overrides.apiKey,
    model:
      overrides.model ??
      (provider === "bedrock_mumbai" ? "deepseek.r1-v1:0" : "deepseek-chat"),
    region: overrides.region ?? (provider === "bedrock_mumbai" ? "ap-south-1" : undefined),
    timeoutMs: overrides.timeoutMs ?? 15_000,
  };
}

/**
 * Builds static-first system instructions to maximize DeepSeek prefix cache hits.
 */
export function buildGroundedSystemPrompt(
  schoolName: string,
  language: "en" | "hi",
): string {
  const langRule =
    language === "hi"
      ? "Respond clearly in Hindi (Devanagari) while keeping official dates, codes, and numbers accurate."
      : "Respond clearly and concisely in English.";

  return [
    "You are DronaIQ's official school assistant. Follow every rule strictly:",
    "1. Answer ONLY from the verified school knowledge excerpts and live school records provided below.",
    "2. Never guess, invent fees, exam dates, or policies, and never expose private data.",
    `3. If the provided context does not answer the question, reply exactly: "${GROUNDED_REFUSAL_MESSAGE}"`,
    `4. ${langRule}`,
    `School Context: ${schoolName}`,
  ].join("\n");
}

/**
 * Swappable DeepSeek LLM provider adapter supporting AWS Bedrock Mumbai (`ap-south-1`),
 * DeepSeek Direct API, and deterministic offline synthesis.
 */
export function createDeepSeekProvider(
  configOverrides: Partial<DeepSeekConfig> = {},
  fetchImpl: typeof fetch = fetch,
): LlmProvider {
  const cfg = getDeepSeekConfig(configOverrides);

  return {
    kind: cfg.provider,

    async generate(input: LlmGenerateInput): Promise<LlmGenerateOutput> {
      if (input.groundedSnippets.length === 0) {
        return {
          answer: GROUNDED_REFUSAL_MESSAGE,
          providerUsed: "deterministic_fallback",
        };
      }

      if (cfg.provider === "deterministic_fallback" || !cfg.apiKey) {
        const joined = input.groundedSnippets.slice(0, 4).join("\n• ");
        return {
          answer: `Based on official school records:\n• ${joined}`,
          providerUsed: "deterministic_fallback",
        };
      }

      const messages = [
        // Static system prompt placed first for DeepSeek prefix caching
        { role: "system", content: input.systemPrompt },
        {
          role: "user",
          content: [
            "Verified School Context:",
            ...input.groundedSnippets.map((s, idx) => `[${idx + 1}] ${s}`),
            "",
            `Question: ${input.userPrompt}`,
          ].join("\n"),
        },
      ];

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

      try {
        const res = await fetchImpl(cfg.endpointUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.model,
            temperature: 0.1,
            max_tokens: 600,
            messages,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          // Graceful grounded fallback instead of failing user chat
          const joined = input.groundedSnippets.slice(0, 3).join("\n• ");
          return {
            answer: `Based on official school records:\n• ${joined}`,
            providerUsed: "deterministic_fallback",
          };
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          output?: { message?: { content?: Array<{ text?: string }> } };
        };

        const text =
          data.choices?.[0]?.message?.content?.trim() ??
          data.output?.message?.content?.[0]?.text?.trim();

        if (!text) {
          return {
            answer: GROUNDED_REFUSAL_MESSAGE,
            providerUsed: cfg.provider,
          };
        }

        return { answer: text, providerUsed: cfg.provider };
      } catch {
        const joined = input.groundedSnippets.slice(0, 3).join("\n• ");
        return {
          answer: `Based on official school records:\n• ${joined}`,
          providerUsed: "deterministic_fallback",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
