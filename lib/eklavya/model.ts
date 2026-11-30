import { LIMITS } from "./config";

/**
 * The assistant model call (DeepSeek's OpenAI-compatible chat endpoint). SERVER ONLY. The key and base address come from environment variables and are never
 * logged or returned. A multi-turn history is sent (callAi's single-prompt helper cannot carry one). Only a short, fixed set of failure reasons ever leaves
 * this module, never a provider message that might carry details.
 */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type ModelResult = { ok: true; text: string } | { ok: false; reason: "not_configured" | "timeout" | "provider_error" | "empty" };

export const modelConfigured = () => Boolean(process.env.DEEPSEEK_API_KEY);

function endpoint(): string {
  const base = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").trim().replace(/\/+$/, "");
  return `${base}/chat/completions`;
}

export async function askModel(system: string, history: ChatTurn[], fetchImpl: typeof fetch = fetch): Promise<ModelResult> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, reason: "not_configured" };
  const body = JSON.stringify({
    model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    temperature: 0.3,
    max_tokens: LIMITS.maxTokens,
    messages: [{ role: "system", content: system }, ...history.slice(-LIMITS.context)],
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(endpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body,
        signal: AbortSignal.timeout(LIMITS.timeoutMs),
      });
      if (res.status >= 500 && attempt === 0) continue; // one retry for a provider hiccup
      if (!res.ok) return { ok: false, reason: "provider_error" };
      const json = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
      const text = json?.choices?.[0]?.message?.content;
      return typeof text === "string" && text.trim() ? { ok: true, text: text.trim() } : { ok: false, reason: "empty" };
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      if (attempt === 1 || timedOut) return { ok: false, reason: timedOut ? "timeout" : "provider_error" };
    }
  }
  return { ok: false, reason: "provider_error" };
}
