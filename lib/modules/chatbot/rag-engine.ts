import type { KnowledgeAudience } from "./schemas";
import { istToday } from "@/lib/admin/format";

export const GROUNDED_REFUSAL_MESSAGE =
  "I do not have an official school record or notice for this—please contact the school office.";

// ---------------------------------------------------------------------------
// Document chunker
// ---------------------------------------------------------------------------

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

export interface TextChunk {
  chunk_index: number;
  content: string;
  token_estimate: number;
}

/**
 * Splits a document into overlapping chunks along paragraph/sentence boundaries.
 */
export function chunkDocumentText(
  text: string,
  options: ChunkOptions = {},
): TextChunk[] {
  const maxChars = Math.max(100, options.maxChars ?? 900);
  const overlapChars = Math.min(Math.max(0, options.overlapChars ?? 150), maxChars - 20);

  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  if (normalized.length <= maxChars) {
    return [
      {
        chunk_index: 0,
        content: normalized,
        token_estimate: Math.max(1, Math.ceil(normalized.length / 4)),
      },
    ];
  }

  const chunks: TextChunk[] = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + maxChars, normalized.length);

    if (end < normalized.length) {
      // Prefer paragraph boundary, then sentence boundary, then space boundary
      const windowSlice = normalized.slice(start, end);
      const minBreakPos = Math.floor(maxChars * 0.45);
      const paraBreak = windowSlice.lastIndexOf("\n\n");
      const sentBreak = Math.max(
        windowSlice.lastIndexOf(". "),
        windowSlice.lastIndexOf(".\n"),
        windowSlice.lastIndexOf("? "),
        windowSlice.lastIndexOf("! "),
        windowSlice.lastIndexOf("। "),
      );
      const spaceBreak = windowSlice.lastIndexOf(" ");

      if (paraBreak >= minBreakPos) {
        end = start + paraBreak + 2;
      } else if (sentBreak >= minBreakPos) {
        end = start + sentBreak + 1;
      } else if (spaceBreak >= minBreakPos) {
        end = start + spaceBreak;
      }
    }

    const content = normalized.slice(start, end).trim();
    if (content.length > 0) {
      chunks.push({
        chunk_index: chunks.length,
        content,
        token_estimate: Math.max(1, Math.ceil(content.length / 4)),
      });
    }

    if (end >= normalized.length) break;
    const nextStart = end - overlapChars;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// Cosine similarity & tokenization
// ---------------------------------------------------------------------------

/** Safe numeric cosine similarity returning `0` on mismatch, empty, or zero vectors. */
export function cosineSimilarity(
  a: readonly number[] | null | undefined,
  b: readonly number[] | null | undefined,
): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return 0;
  return dot / denom;
}

const STOPWORDS = new Set([
  "the",
  "is",
  "am",
  "are",
  "was",
  "were",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "and",
  "or",
  "a",
  "an",
  "what",
  "when",
  "where",
  "how",
  "which",
  "who",
  "can",
  "do",
  "does",
  "my",
  "our",
  "school",
  // Hindi function words (Devanagari), so a Hindi question is matched on its content words.
  "है",
  "हैं",
  "कब",
  "क्या",
  "कौन",
  "और",
  "का",
  "की",
  "के",
  "में",
  "से",
  "को",
  "पर",
  "मेरा",
  "मेरी",
]);

export function tokenizeQuery(text: string): string[] {
  // \p{M} keeps Devanagari vowel signs attached to their letters; without it every Hindi word splits into one-letter pieces.
  const matches = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? [];
  return [...new Set(matches.filter((t) => !STOPWORDS.has(t)))];
}

// ---------------------------------------------------------------------------
// Audience scope & hybrid RRF ranker
// ---------------------------------------------------------------------------

export type ChatbotViewerRole =
  | "public"
  | "student"
  | "parent"
  | "teacher"
  | "admin_staff"
  | "principal"
  | "super_admin"
  | "accountant"
  | "trustee";

export function allowedAudiencesForRole(role: ChatbotViewerRole): readonly KnowledgeAudience[] {
  if (role === "public") return ["public"];
  if (role === "student" || role === "parent") return ["public", "students_parents"];
  return ["public", "students_parents", "staff_only"];
}

export interface KnowledgeChunkCandidate {
  id: string;
  doc_id: string;
  title: string;
  category: string;
  audience: KnowledgeAudience;
  content: string;
  embedding?: readonly number[] | null;
  status?: "active" | "archived";
  expires_on?: string | null;
}

export interface RankedKnowledgeChunk extends KnowledgeChunkCandidate {
  lexical_score: number;
  semantic_score: number;
  rrf_score: number;
}

const RRF_K = 60;

/**
 * Hybrid Reciprocal Rank Fusion (RRF) combining lexical keyword/BM25-style relevance
 * and semantic cosine similarity, strictly gated by viewer `audience` and expiry date.
 */
export function hybridRankChunks(params: {
  chunks: readonly KnowledgeChunkCandidate[];
  queryTokens: readonly string[];
  queryEmbedding?: readonly number[] | null;
  viewerRole: ChatbotViewerRole;
  asOfDate?: string;
  topK?: number;
  minScore?: number;
}): RankedKnowledgeChunk[] {
  const allowedAudiences = new Set(allowedAudiencesForRole(params.viewerRole));
  const asOf = params.asOfDate ?? istToday();
  const topK = Math.max(1, params.topK ?? 5);
  const minScore = params.minScore ?? 0.01;

  // Step 1: Strictly isolate by active status, non-expiry, and viewer audience
  const eligible = params.chunks.filter((chunk) => {
    if (chunk.status && chunk.status !== "active") return false;
    if (chunk.expires_on && chunk.expires_on < asOf) return false;
    return allowedAudiences.has(chunk.audience);
  });

  if (eligible.length === 0) return [];

  // Step 2: Score lexical and semantic components
  const scored = eligible.map((chunk) => {
    const haystack = `${chunk.title} ${chunk.content}`.toLowerCase();
    let hits = 0;
    let totalTf = 0;

    for (const token of params.queryTokens) {
      if (haystack.includes(token)) {
        hits += 1;
        // Count approximate occurrences capped at 5
        const parts = haystack.split(token).length - 1;
        totalTf += Math.min(5, parts);
      }
    }

    const tokenCount = Math.max(1, params.queryTokens.length);
    const lexicalScore = hits > 0 ? hits / tokenCount + totalTf * 0.05 : 0;

    const semanticScore = params.queryEmbedding
      ? Math.max(0, cosineSimilarity(params.queryEmbedding, chunk.embedding))
      : 0;

    return {
      chunk,
      lexicalScore,
      semanticScore,
    };
  });

  // Step 3: Build lexical and semantic rank maps (only for items with positive signal)
  const lexRanked = [...scored]
    .filter((s) => s.lexicalScore > 0)
    .sort((a, b) => b.lexicalScore - a.lexicalScore);
  const semRanked = [...scored]
    .filter((s) => s.semanticScore > 0.2)
    .sort((a, b) => b.semanticScore - a.semanticScore);

  const lexRankById = new Map<string, number>();
  lexRanked.forEach((s, idx) => lexRankById.set(s.chunk.id, idx + 1));

  const semRankById = new Map<string, number>();
  semRanked.forEach((s, idx) => semRankById.set(s.chunk.id, idx + 1));

  // Step 4: Fuse with RRF and filter by minScore
  const fused: RankedKnowledgeChunk[] = [];
  for (const s of scored) {
    const lexRank = lexRankById.get(s.chunk.id);
    const semRank = semRankById.get(s.chunk.id);
    if (!lexRank && !semRank) continue;

    const rrfScore =
      (lexRank ? 1 / (RRF_K + lexRank) : 0) +
      (semRank ? 1 / (RRF_K + semRank) : 0);

    if (rrfScore >= minScore) {
      fused.push({
        ...s.chunk,
        lexical_score: Math.round(s.lexicalScore * 10_000) / 10_000,
        semantic_score: Math.round(s.semanticScore * 10_000) / 10_000,
        rrf_score: Math.round(rrfScore * 100_000) / 100_000,
      });
    }
  }

  return fused.sort((a, b) => b.rrf_score - a.rrf_score).slice(0, topK);
}

export interface CitationItem {
  source_type: string;
  source_id: string;
  title: string;
  excerpt: string;
}

export function buildKnowledgeCitations(chunks: readonly RankedKnowledgeChunk[]): CitationItem[] {
  return chunks.map((c) => ({
    source_type: "knowledge_doc",
    source_id: c.doc_id,
    title: c.title,
    excerpt: c.content.length > 220 ? `${c.content.slice(0, 217)}...` : c.content,
  }));
}
