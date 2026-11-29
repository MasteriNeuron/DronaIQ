import { describe, expect, it } from "vitest";
import {
  buildGroundedSystemPrompt,
  createDeepSeekProvider,
  getDeepSeekConfig,
} from "@/lib/modules/chatbot/deepseek-provider";
import { rehydratePii, scrubPii } from "@/lib/modules/chatbot/pii-scrubber";
import {
  GROUNDED_REFUSAL_MESSAGE,
  buildKnowledgeCitations,
  chunkDocumentText,
  cosineSimilarity,
  hybridRankChunks,
  tokenizeQuery,
  type KnowledgeChunkCandidate,
} from "@/lib/modules/chatbot/rag-engine";
import {
  canUseTool,
  selectToolsForQuestion,
} from "@/lib/modules/chatbot/tool-router";

describe("chatbot RAG, PII scrubber, DeepSeek adapter, and tool router", () => {
  it("chunks documents with overlap while preserving paragraph/sentence boundaries", () => {
    const para1 =
      "Students must wear the navy blue winter blazer from November 15 onwards. " +
      "Black leather shoes with navy socks are mandatory on Monday, Tuesday, Thursday, and Friday.";
    const para2 =
      "Sports uniform is worn every Wednesday and Saturday. " +
      "House T-shirts correspond to the student's assigned house.";
    const para3 =
      "No expensive jewelry or electronic smartwatches are allowed inside classrooms.";

    const fullText = `${para1}\n\n${para2}\n\n${para3}`;
    const chunks = chunkDocumentText(fullText, { maxChars: 190, overlapChars: 40 });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.chunk_index).toBe(0);
    expect(chunks[1]?.chunk_index).toBe(1);
    for (const c of chunks) {
      expect(c.content.length).toBeGreaterThan(0);
      expect(c.token_estimate).toBeGreaterThan(0);
    }
    // Check overlap carries tail characters/words into subsequent chunk
    const tailWords = chunks[0]!.content.split(" ").slice(-2);
    expect(tailWords.some((w) => chunks[1]!.content.includes(w))).toBe(true);
  });

  it("ranks hybrid RRF results, enforces strict audience isolation, and excludes expired docs", () => {
    const candidates: KnowledgeChunkCandidate[] = [
      {
        id: "c-public-uniform",
        doc_id: "d1",
        title: "School Uniform Policy",
        category: "uniform",
        audience: "public",
        content: "Winter uniform starts November 15 with navy blazer and tie.",
        embedding: [0.9, 0.1, 0],
        status: "active",
        expires_on: "2027-03-31",
      },
      {
        id: "c-family-fee",
        doc_id: "d2",
        title: "Quarter 3 Fee Schedule",
        category: "fee_policy",
        audience: "students_parents",
        content: "Quarter 3 tuition uniform and lab fee is due by December 10.",
        embedding: [0.5, 0.5, 0],
        status: "active",
        expires_on: null,
      },
      {
        id: "c-staff-confidential",
        doc_id: "d3",
        title: "Staff Appraisal & Payroll Rules",
        category: "general",
        audience: "staff_only",
        content: "Confidential staff uniform allowance and appraisal rubric.",
        embedding: [1, 0, 0],
        status: "active",
        expires_on: null,
      },
      {
        id: "c-expired-notice",
        doc_id: "d4",
        title: "Old Winter Uniform Notice 2025",
        category: "holiday_notice",
        audience: "public",
        content: "Winter uniform relaxation in 2025.",
        embedding: [0.95, 0.05, 0],
        status: "active",
        expires_on: "2026-01-31",
      },
    ];

    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 0], [1])).toBe(0);

    const queryTokens = tokenizeQuery("What is the winter uniform rule?");
    const queryEmbedding = [0.9, 0.1, 0];

    // Public viewer: sees ONLY public, non-expired doc
    const publicRanked = hybridRankChunks({
      chunks: candidates,
      queryTokens,
      queryEmbedding,
      viewerRole: "public",
      asOfDate: "2026-11-29",
    });
    expect(publicRanked.map((c) => c.id)).toEqual(["c-public-uniform"]);

    // Parent viewer: sees public + students_parents, NEVER staff_only or expired
    const parentRanked = hybridRankChunks({
      chunks: candidates,
      queryTokens,
      queryEmbedding,
      viewerRole: "parent",
      asOfDate: "2026-11-29",
    });
    expect(parentRanked.map((c) => c.id)).toContain("c-public-uniform");
    expect(parentRanked.map((c) => c.id)).toContain("c-family-fee");
    expect(parentRanked.map((c) => c.id)).not.toContain("c-staff-confidential");
    expect(parentRanked.map((c) => c.id)).not.toContain("c-expired-notice");

    // Staff viewer: allowed to see staff_only too
    const staffRanked = hybridRankChunks({
      chunks: candidates,
      queryTokens,
      queryEmbedding,
      viewerRole: "teacher",
      asOfDate: "2026-11-29",
    });
    expect(staffRanked.map((c) => c.id)).toContain("c-staff-confidential");
  });

  it("scrubs student names, admission numbers, emails, and Indian phone numbers then rehydrates cleanly", () => {
    const prompt =
      "When is Aarav Sharma (Adm ADM-2026-042) scheduled for Math unit test? " +
      "Notify guardian Rajesh Sharma on +919876543210 or rajesh@example.com.";

    const { scrubbedText, tokenMap } = scrubPii(prompt, {
      studentNames: ["Aarav Sharma"],
      guardianNames: ["Rajesh Sharma"],
      admissionNos: ["ADM-2026-042"],
      phones: ["+919876543210"],
      emails: ["rajesh@example.com"],
    });

    expect(scrubbedText).not.toContain("Aarav Sharma");
    expect(scrubbedText).not.toContain("Rajesh Sharma");
    expect(scrubbedText).not.toContain("ADM-2026-042");
    expect(scrubbedText).not.toContain("9876543210");
    expect(scrubbedText).not.toContain("rajesh@example.com");
    expect(scrubbedText).toContain("[STUDENT_1]");
    expect(scrubbedText).toContain("[GUARDIAN_1]");
    expect(scrubbedText).toContain("[ADMISSION_1]");
    expect(scrubbedText).toContain("[PHONE_1]");
    expect(scrubbedText).toContain("[EMAIL_1]");

    const llmReply =
      "[STUDENT_1] ([ADMISSION_1]) has Math Unit Test on Dec 5. Alert sent to [GUARDIAN_1] at [PHONE_1] / [EMAIL_1].";
    const finalAnswer = rehydratePii(llmReply, tokenMap);

    expect(finalAnswer).toContain("Aarav Sharma");
    expect(finalAnswer).toContain("ADM-2026-042");
    expect(finalAnswer).toContain("Rajesh Sharma");
    expect(finalAnswer).toContain("+919876543210");
    expect(finalAnswer).toContain("rajesh@example.com");
  });

  it("returns grounded refusal when no chunks/tools match and builds citations otherwise", async () => {
    const fallback = createDeepSeekProvider({ provider: "deterministic_fallback" });

    const refusal = await fallback.generate({
      systemPrompt: buildGroundedSystemPrompt("Drona Public School", "en"),
      userPrompt: "What is the moon mission schedule?",
      groundedSnippets: [],
      language: "en",
    });
    expect(refusal.answer).toBe(GROUNDED_REFUSAL_MESSAGE);

    const bedrockCfg = getDeepSeekConfig({ provider: "bedrock_mumbai", apiKey: "mock-key" });
    expect(bedrockCfg.region).toBe("ap-south-1");
    expect(bedrockCfg.endpointUrl).toContain("ap-south-1");

    const citations = buildKnowledgeCitations([
      {
        id: "c1",
        doc_id: "doc-1",
        title: "Transport Rules",
        category: "transport",
        audience: "public",
        content: "School buses depart campus at 14:15 PM sharp.",
        lexical_score: 1,
        semantic_score: 0.9,
        rrf_score: 0.032,
      },
    ]);
    expect(citations).toEqual([
      {
        source_type: "knowledge_doc",
        source_id: "doc-1",
        title: "Transport Rules",
        excerpt: "School buses depart campus at 14:15 PM sharp.",
      },
    ]);
  });

  it("blocks public scope from student exams, homework, and timetable live tools", () => {
    expect(canUseTool("get_upcoming_holidays", "public")).toBe(true);
    expect(canUseTool("get_recent_notices", "public")).toBe(true);
    expect(canUseTool("get_upcoming_unit_tests_and_exams", "public")).toBe(false);
    expect(canUseTool("get_student_homework", "public")).toBe(false);
    expect(canUseTool("get_student_timetable", "public")).toBe(false);

    const publicTools = selectToolsForQuestion(
      "Show me upcoming holidays, notices, unit test exams, homework, and timetable!",
      "public",
    );
    expect(publicTools).toEqual(["get_upcoming_holidays", "get_recent_notices"]);

    const parentTools = selectToolsForQuestion(
      "Show me upcoming holidays, unit test exams, homework, and timetable!",
      "parent",
    );
    expect(parentTools).toContain("get_upcoming_holidays");
    expect(parentTools).toContain("get_upcoming_unit_tests_and_exams");
    expect(parentTools).toContain("get_student_homework");
    expect(parentTools).toContain("get_student_timetable");
  });
});
