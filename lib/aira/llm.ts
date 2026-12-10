import "server-only";

/**
 * Optional language-model polish for Aira's answers. OFF unless AIRA_AI_MODE=rewrite and DEEPSEEK_API_KEY are set,
 * because every call costs money. The model only rewords (or translates) facts Aira has already found; if it is slow,
 * failing or busy, the original fact-based answer is used, so the chatbot never waits on it for long:
 *   - at most AIRA_AI_CONCURRENCY calls at once (default 8); extra requests skip the model instead of queueing
 *   - a 4 s timeout per call
 *   - a circuit breaker: 5 failures in a row pause the model for 60 s
 */
const MAX_CONCURRENT = Number(process.env.AIRA_AI_CONCURRENCY ?? 8);
const TIMEOUT_MS = 4000;
let inFlight = 0, failures = 0, openUntil = 0;

export const aiEnabled = () => process.env.AIRA_AI_MODE === "rewrite" && !!process.env.DEEPSEEK_API_KEY;

const LANG_NAME: Record<string, string> = { en: "English", hi: "Hindi (Devanagari)", mr: "Marathi", bn: "Bengali", ta: "Tamil", te: "Telugu", gu: "Gujarati", kn: "Kannada", ml: "Malayalam", pa: "Punjabi", or: "Odia", ur: "Urdu" };

export async function polish(input: { schoolName: string; assistantName: string; persona: string; lang: string; question: string; facts: string[] }): Promise<string | null> {
  if (!aiEnabled() || !input.facts.length) return null;
  if (Date.now() < openUntil || inFlight >= MAX_CONCURRENT) return null;
  inFlight++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const base = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST", signal: controller.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || "deepseek-chat", temperature: 0.2, max_tokens: 350,
        messages: [
          { role: "system", content: [
            `You are ${input.assistantName}, the website assistant of ${input.schoolName}, an Indian school. Tone: ${input.persona}, warm, brief.`,
            "Rewrite the FACTS below as a short, friendly reply to the parent's question. Use only the facts: never add fees, dates, holidays, names or policies.",
            "Keep every number, date and amount exactly as written. No markdown headings. At most 3 short sentences; numbered steps may stay as a list.",
            `Reply in ${LANG_NAME[input.lang] ?? "English"}.`,
          ].join("\n") },
          { role: "user", content: `FACTS:\n${input.facts.join("\n")}\n\nQUESTION: ${input.question.slice(0, 500)}` },
        ],
      }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    failures = 0;
    return text && text.length < 1500 ? text : null;
  } catch {
    failures++;
    if (failures >= 5) { openUntil = Date.now() + 60_000; failures = 0; }
    return null;
  } finally {
    clearTimeout(timer);
    inFlight--;
  }
}

/** Numbers and amounts in the rewrite must all appear in the facts; otherwise the rewrite is discarded. */
export function keepsFacts(rewrite: string, facts: string[]): boolean {
  const src = facts.join(" ");
  const nums = rewrite.match(/\d[\d,.:]*/g) ?? [];
  return nums.every((n) => src.includes(n.replace(/[.,:]+$/, "")));
}
