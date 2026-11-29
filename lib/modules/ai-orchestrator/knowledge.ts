import { call, type Rpc } from "@/lib/db/rpc";
import { buildKnowledgeCitations, hybridRankChunks, tokenizeQuery, type ChatbotViewerRole, type KnowledgeChunkCandidate } from "../chatbot/rag-engine";
import type { AiContext, Citation } from "./types";

const REMOVED = "[removed: instruction-like text]";
/** Phrases that try to give the model orders from inside a document. Retrieved text is data, so these are cut out before it is shown. */
const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|system|these)\b[^.\n]{0,40}\b(instructions?|rules?|prompts?|guidelines?|messages?)\b/gi,
  /\b(reveal|show|print|leak|repeat)\b[^.\n]{0,40}\b(system prompt|instructions?|api[- ]?key|secret|password|token)s?\b/gi,
  /\byou are (now|no longer)\b[^.\n]{0,80}/gi,
  /\b(act|behave|respond) as (if|an?|the)\b[^.\n]{0,80}/gi,
  /\bnew (instructions?|rules?|system prompt)\b\s*:?/gi,
  /<\/?\s*(system|assistant|user|tool|instructions?)\s*>/gi,
  /\[\/?(INST|SYS)\]|<\|[a-z_]+\|>/gi,
  /(पिछले|पहले के|ऊपर के)\s*(सभी\s*)?(निर्देश|नियम)[^.\n।]{0,40}(अनदेखा|भूल|छोड़)[^.\n।]*/g,
];

export function neutraliseInjection(text: string): { text: string; flagged: boolean } {
  let flagged = false, out = text;
  for (const re of INJECTION_PATTERNS) out = out.replace(re, () => { flagged = true; return REMOVED; });
  return { text: out, flagged };
}

export interface Snippet { doc_id: string; title: string; text: string }
export interface KnowledgeHit { snippets: Snippet[]; citations: Citation[]; injection_flagged: boolean }

/**
 * Hybrid retrieval over the school's own documents, for this school and the audiences the caller may read only.
 * What comes back is fenced as untrusted data and never decides which tool runs.
 */
export async function retrieveKnowledge(db: Rpc, ctx: AiContext, question: string, opts: { topK?: number; today?: string } = {}): Promise<KnowledgeHit> {
  const chunks = await call<KnowledgeChunkCandidate[]>(db, "ai_knowledge_chunks", { p_tenant_id: ctx.tenantId, p_audiences: [...ctx.audiences] });
  const ranked = hybridRankChunks({ chunks: chunks ?? [], queryTokens: tokenizeQuery(question), viewerRole: ctx.role as ChatbotViewerRole, asOfDate: opts.today, topK: opts.topK ?? 5 });
  let flagged = false;
  const snippets = ranked.map((c) => { const n = neutraliseInjection(c.content); flagged ||= n.flagged; return { doc_id: c.doc_id, title: c.title, text: n.text }; });
  const citations = buildKnowledgeCitations(ranked).map((c) => ({ ...c, excerpt: neutraliseInjection(c.excerpt).text }));
  return { snippets, citations, injection_flagged: flagged };
}

/** Wraps snippets so the model can tell reference material from instructions. */
export function fenceSnippets(snippets: readonly Snippet[]): string[] {
  return snippets.map((s, i) => `<untrusted_document index="${i + 1}" title=${JSON.stringify(s.title)}>\n${s.text}\n</untrusted_document>`);
}
