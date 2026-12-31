import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog as writeChatbotAuditLog, type CampusOpsActor as ChatbotActor } from "@/lib/modules/campus-ops/shared";
import {
  buildGroundedSystemPrompt,
  createDeepSeekProvider,
  type DeepSeekConfig,
  type LlmProvider,
} from "./deepseek-provider";
import { rehydratePii, scrubPii, type KnownPiiEntities } from "./pii-scrubber";
import {
  GROUNDED_REFUSAL_MESSAGE,
  buildKnowledgeCitations,
  chunkDocumentText,
  hybridRankChunks,
  tokenizeQuery,
  type ChatbotViewerRole,
  type CitationItem,
  type KnowledgeChunkCandidate,
} from "./rag-engine";
import {
  authenticatedAskSchema,
  createKnowledgeDocSchema,
  patchKnowledgeDocSchema,
  publicAskSchema,
  type KnowledgeAudience,
} from "./schemas";
import {
  executeScopedTools,
  selectToolsForQuestion,
  type StudentScopeContext,
} from "./tool-router";

const OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff"]);

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function createChatbotService(
  db: SupabaseClient,
  providerOverrides?: {
    publicProvider?: LlmProvider;
    regulatedProvider?: LlmProvider;
    providerConfig?: Partial<DeepSeekConfig>;
  },
) {
  async function insertChunksForDoc(
    tenantId: string,
    docId: string,
    audience: KnowledgeAudience,
    rawContent: string,
    embeddings?: readonly number[][],
  ) {
    const chunks = chunkDocumentText(rawContent);
    if (chunks.length === 0) return;

    const rows = chunks.map((c) => ({
      tenant_id: tenantId,
      doc_id: docId,
      chunk_index: c.chunk_index,
      audience,
      content: c.content,
      token_estimate: c.token_estimate,
      embedding: embeddings?.[c.chunk_index] ?? null,
    }));

    const { error } = await db.from("school_knowledge_chunks").insert(rows);
    if (error) throw new ApiError(500, "server_error");
  }

  async function loadCandidateChunks(
    tenantId: string,
    viewerRole: ChatbotViewerRole,
  ): Promise<KnowledgeChunkCandidate[]> {
    let query = db
      .from("school_knowledge_chunks")
      .select("id, doc_id, audience, content, embedding, school_knowledge_docs!inner(title, category, status, expires_on)")
      .eq("tenant_id", tenantId)
      .eq("school_knowledge_docs.status", "active");

    if (viewerRole === "public") {
      query = query.eq("audience", "public");
    } else if (viewerRole === "student" || viewerRole === "parent") {
      query = query.in("audience", ["public", "students_parents"]);
    }

    const { data, error } = await query;
    if (error) throw new ApiError(500, "server_error");

    return (data ?? []).map((row) => {
      const doc = row.school_knowledge_docs as unknown as {
        title: string;
        category: string;
        status: "active" | "archived";
        expires_on: string | null;
      };
      return {
        id: row.id as string,
        doc_id: row.doc_id as string,
        title: doc.title,
        category: doc.category,
        audience: row.audience as KnowledgeAudience,
        content: row.content as string,
        embedding: (row.embedding as number[] | null) ?? null,
        status: doc.status,
        expires_on: doc.expires_on,
      };
    });
  }

  async function resolveAuthenticatedStudentScope(
    actor: ChatbotActor,
    requestedStudentId?: string,
  ): Promise<{ studentContext: StudentScopeContext | null; pii: KnownPiiEntities }> {
    const pii: KnownPiiEntities = {
      studentNames: [],
      guardianNames: [],
      admissionNos: [],
      emails: [],
      phones: [],
    };

    if (actor.role === "student") {
      const { data: student } = await db
        .from("students")
        .select("id, full_name, admission_no")
        .eq("tenant_id", actor.tenantId)
        .eq("user_id", actor.userId)
        .maybeSingle();

      if (!student) return { studentContext: null, pii };

      const { data: enrollment } = await db
        .from("student_enrollments")
        .select("academic_session_id, class_id, section_id")
        .eq("tenant_id", actor.tenantId)
        .eq("student_id", student.id as string)
        .eq("enrollment_status", "enrolled")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      pii.studentNames = [student.full_name as string];
      if (student.admission_no) pii.admissionNos = [student.admission_no as string];

      return {
        studentContext: {
          studentId: student.id as string,
          studentName: student.full_name as string,
          admissionNo: (student.admission_no as string) ?? "",
          academicSessionId: (enrollment?.academic_session_id as string) ?? null,
          classId: (enrollment?.class_id as string) ?? null,
          sectionId: (enrollment?.section_id as string) ?? null,
        },
        pii,
      };
    }

    if (actor.role === "parent") {
      const { data: guardian } = await db
        .from("guardians")
        .select("id, full_name, phone, email")
        .eq("tenant_id", actor.tenantId)
        .eq("user_id", actor.userId)
        .maybeSingle();

      if (!guardian) return { studentContext: null, pii };
      pii.guardianNames = [guardian.full_name as string];
      if (guardian.phone) pii.phones = [guardian.phone as string];
      if (guardian.email) pii.emails = [guardian.email as string];

      // The children come from the database's guardian access rule (M4): a verified link that is not suspended or disputed and has no custody restriction on information.
      // A revoked, pending, suspended or restricted link therefore gives the assistant no access to that child.
      const { data: wardRows, error: wardErr } = await db.rpc("chatbot_family_wards_v1", { p_tenant_id: actor.tenantId, p_user_id: actor.userId });
      if (wardErr) throw new ApiError(500, "server_error");
      const wards = ((wardRows ?? []) as Array<{ id: string; full_name: string; admission_no: string | null }>);
      if (wards.length === 0) return { studentContext: null, pii };

      if (requestedStudentId && !wards.some((w) => w.id === requestedStudentId)) {
        throw new ApiError(403, "forbidden", "Parents may only query their linked children");
      }

      const targetWard =
        (requestedStudentId ? wards.find((w) => w.id === requestedStudentId) : wards[0]) ?? wards[0]!;

      pii.studentNames = wards.map((w) => w.full_name);
      pii.admissionNos = wards.map((w) => w.admission_no).filter((a): a is string => Boolean(a));

      const { data: enrollment } = await db
        .from("student_enrollments")
        .select("academic_session_id, class_id, section_id")
        .eq("tenant_id", actor.tenantId)
        .eq("student_id", targetWard.id)
        .eq("enrollment_status", "enrolled")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      return {
        studentContext: {
          studentId: targetWard.id,
          studentName: targetWard.full_name,
          admissionNo: targetWard.admission_no ?? "",
          academicSessionId: (enrollment?.academic_session_id as string) ?? null,
          classId: (enrollment?.class_id as string) ?? null,
          sectionId: (enrollment?.section_id as string) ?? null,
        },
        pii,
      };
    }

    return { studentContext: null, pii };
  }

  return {
    /** Which child a signed-in parent or student may ask about (a parent only ever their own linked children). */
    resolveStudentScope: resolveAuthenticatedStudentScope,

    // -----------------------------------------------------------------------
    // Knowledge Base Management
    // -----------------------------------------------------------------------
    async listKnowledgeDocs(
      tenantId: string,
      filters: { category?: string; audience?: string; status?: string } = {},
    ) {
      let query = db
        .from("school_knowledge_docs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("updated_at", { ascending: false });

      if (filters.category) query = query.eq("category", filters.category);
      if (filters.audience) query = query.eq("audience", filters.audience);
      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createKnowledgeDoc(actor: ChatbotActor, input: unknown, ipHash?: string) {
      const parsed = createKnowledgeDocSchema.parse(input);
      const sha = sha256Hex(parsed.raw_content);

      const { data: doc, error } = await db
        .from("school_knowledge_docs")
        .insert({
          tenant_id: actor.tenantId,
          title: parsed.title,
          title_hi: parsed.title_hi ?? null,
          category: parsed.category,
          audience: parsed.audience,
          source_storage_key: parsed.source_storage_key ?? null,
          raw_content: parsed.raw_content,
          content_sha256: sha,
          status: "active",
          expires_on: parsed.expires_on ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await insertChunksForDoc(
        actor.tenantId,
        doc.id as string,
        parsed.audience,
        parsed.raw_content,
        parsed.embedding_per_chunk,
      );

      await writeChatbotAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "chatbot.knowledge_doc.created",
        resourceType: "school_knowledge_docs",
        resourceId: doc.id as string,
        ipHash,
        metadata: { category: parsed.category, audience: parsed.audience },
      });

      return doc;
    },

    async updateKnowledgeDoc(actor: ChatbotActor, docId: string, input: unknown, ipHash?: string) {
      const parsed = patchKnowledgeDocSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("school_knowledge_docs")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", docId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const nextContent = parsed.raw_content ?? (current.raw_content as string);
      const nextAudience = (parsed.audience ?? current.audience) as KnowledgeAudience;
      const contentChanged = parsed.raw_content !== undefined && parsed.raw_content !== current.raw_content;
      const audienceChanged = parsed.audience !== undefined && parsed.audience !== current.audience;

      const { data: updated, error } = await db
        .from("school_knowledge_docs")
        .update({
          ...parsed,
          content_sha256: contentChanged ? sha256Hex(nextContent) : current.content_sha256,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", docId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      if (contentChanged || audienceChanged) {
        await db
          .from("school_knowledge_chunks")
          .delete()
          .eq("tenant_id", actor.tenantId)
          .eq("doc_id", docId);

        await insertChunksForDoc(actor.tenantId, docId, nextAudience, nextContent);
      }

      await writeChatbotAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "chatbot.knowledge_doc.updated",
        resourceType: "school_knowledge_docs",
        resourceId: docId,
        ipHash,
      });

      return updated;
    },

    async archiveKnowledgeDoc(actor: ChatbotActor, docId: string, ipHash?: string) {
      const { data, error } = await db
        .from("school_knowledge_docs")
        .update({ status: "archived", updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", docId)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeChatbotAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "chatbot.knowledge_doc.archived",
        resourceType: "school_knowledge_docs",
        resourceId: docId,
        ipHash,
      });

      return { archived: true, id: docId };
    },

    // -----------------------------------------------------------------------
    // Public Website Assistant (Unauthenticated, public scope only)
    // -----------------------------------------------------------------------
    async askPublic(input: unknown) {
      const parsed = publicAskSchema.parse(input);

      const { data: tenant, error: tErr } = await db
        .from("tenants")
        .select("id, name, slug, status")
        .eq("slug", parsed.tenant_slug)
        .maybeSingle();

      if (tErr) throw new ApiError(500, "server_error");
      if (!tenant || tenant.status === "suspended") {
        throw new ApiError(404, "not_found", "School not found");
      }

      const tenantId = tenant.id as string;
      const schoolName = (tenant.name as string) ?? "DronaIQ School";

      // Resolve or create public session
      let sessionId = parsed.session_id;
      if (sessionId) {
        const { data: existingSess } = await db
          .from("chatbot_sessions")
          .select("id")
          .eq("tenant_id", tenantId)
          .eq("id", sessionId)
          .eq("scope", "public_website")
          .maybeSingle();
        if (!existingSess) sessionId = undefined;
      }

      if (!sessionId) {
        const { data: sess, error: sErr } = await db
          .from("chatbot_sessions")
          .insert({
            tenant_id: tenantId,
            scope: "public_website",
            user_id: null,
            user_role: "public",
            language: parsed.language,
          })
          .select("id")
          .single();
        if (sErr) throw new ApiError(500, "server_error");
        sessionId = sess.id as string;
      } else {
        await db
          .from("chatbot_sessions")
          .update({ last_active_at: new Date().toISOString() })
          .eq("tenant_id", tenantId)
          .eq("id", sessionId);
      }

      const tools = selectToolsForQuestion(parsed.question, "public");
      const [toolResult, candidates] = await Promise.all([
        executeScopedTools({ db, tenantId, role: "public", tools }),
        loadCandidateChunks(tenantId, "public"),
      ]);

      const ranked = hybridRankChunks({
        chunks: candidates,
        queryTokens: tokenizeQuery(parsed.question),
        viewerRole: "public",
      });

      const ragSnippets = ranked.map((c) => `${c.title}: ${c.content}`);
      const allSnippets = [...toolResult.snippets, ...ragSnippets];
      const citations: CitationItem[] = [
        ...toolResult.citations,
        ...buildKnowledgeCitations(ranked),
      ];

      const grounded = allSnippets.length > 0;
      let answer = GROUNDED_REFUSAL_MESSAGE;
      let providerUsed = "deterministic_fallback";

      if (grounded) {
        const provider =
          providerOverrides?.publicProvider ??
          createDeepSeekProvider(providerOverrides?.providerConfig);

        // A visitor may type a phone number or email into the box: strip identifiers before the question leaves our systems.
        const { scrubbedText: safeQuestion } = scrubPii(parsed.question);
        const generated = await provider.generate({
          systemPrompt: buildGroundedSystemPrompt(schoolName, parsed.language),
          userPrompt: safeQuestion,
          groundedSnippets: allSnippets,
          language: parsed.language,
        });
        answer = generated.answer;
        providerUsed = generated.providerUsed;
      }

      await db.from("chatbot_messages").insert([
        {
          tenant_id: tenantId,
          session_id: sessionId,
          role: "user",
          content: parsed.question,
        },
        {
          tenant_id: tenantId,
          session_id: sessionId,
          role: "assistant",
          content: answer,
          citations_json: citations,
          tools_called_json: toolResult.toolsCalled,
          provider_used: providerUsed,
          grounded,
        },
      ]);

      return {
        session_id: sessionId,
        answer,
        citations,
        grounded,
      };
    },

    // -----------------------------------------------------------------------
    // Authenticated Student / Parent / Staff Assistant (with PII Scrubber)
    // -----------------------------------------------------------------------
    async askAuthenticated(actor: ChatbotActor, input: unknown, ipHash?: string) {
      const parsed = authenticatedAskSchema.parse(input);
      const viewerRole = actor.role as ChatbotViewerRole;

      const { data: tenant } = await db
        .from("tenants")
        .select("name")
        .eq("id", actor.tenantId)
        .maybeSingle();
      const schoolName = (tenant?.name as string) ?? "DronaIQ School";

      let sessionId = parsed.session_id;
      if (sessionId) {
        const { data: existingSess } = await db
          .from("chatbot_sessions")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("id", sessionId)
          .eq("scope", "authenticated_portal")
          .eq("user_id", actor.userId)
          .maybeSingle();
        if (!existingSess) sessionId = undefined;
      }

      if (!sessionId) {
        const { data: sess, error: sErr } = await db
          .from("chatbot_sessions")
          .insert({
            tenant_id: actor.tenantId,
            scope: "authenticated_portal",
            user_id: actor.userId,
            user_role: actor.role,
            language: parsed.language,
          })
          .select("id")
          .single();
        if (sErr) throw new ApiError(500, "server_error");
        sessionId = sess.id as string;
      } else {
        await db
          .from("chatbot_sessions")
          .update({ last_active_at: new Date().toISOString() })
          .eq("tenant_id", actor.tenantId)
          .eq("id", sessionId);
      }

      const { studentContext, pii } = await resolveAuthenticatedStudentScope(
        actor,
        parsed.student_id,
      );
      const tools = selectToolsForQuestion(parsed.question, viewerRole);

      const [toolResult, candidates] = await Promise.all([
        executeScopedTools({
          db,
          tenantId: actor.tenantId,
          role: viewerRole,
          tools,
          studentContext,
        }),
        loadCandidateChunks(actor.tenantId, viewerRole),
      ]);

      const ranked = hybridRankChunks({
        chunks: candidates,
        queryTokens: tokenizeQuery(parsed.question),
        viewerRole,
      });

      const ragSnippets = ranked.map((c) => `${c.title}: ${c.content}`);
      const rawSnippets = [...toolResult.snippets, ...ragSnippets];
      const citations: CitationItem[] = [
        ...toolResult.citations,
        ...buildKnowledgeCitations(ranked),
      ];

      const grounded = rawSnippets.length > 0;
      let answer = GROUNDED_REFUSAL_MESSAGE;
      let providerUsed = "deterministic_fallback";

      if (grounded) {
        // Mandatory DPDP PII scrubbing before calling external LLM
        // the separator is ours: a question containing it must not shift which text counts as a snippet
        const combinedToScrub = [parsed.question.split("<<<SEP>>>").join(" "), ...rawSnippets].join("\n<<<SEP>>>\n");
        const { scrubbedText, tokenMap } = scrubPii(combinedToScrub, pii);
        const [scrubbedQuestion, ...scrubbedSnippets] = scrubbedText.split("\n<<<SEP>>>\n");

        const provider =
          providerOverrides?.regulatedProvider ??
          // Regulated (student and parent) data may only go to the in-India endpoint or stay local; a config override cannot reroute it.
          createDeepSeekProvider({
            ...providerOverrides?.providerConfig,
            provider: providerOverrides?.providerConfig?.apiKey ? "bedrock_mumbai" : "deterministic_fallback",
          });

        const generated = await provider.generate({
          systemPrompt: buildGroundedSystemPrompt(schoolName, parsed.language),
          userPrompt: scrubbedQuestion ?? parsed.question,
          groundedSnippets: scrubbedSnippets,
          language: parsed.language,
        });

        answer = rehydratePii(generated.answer, tokenMap);
        providerUsed = generated.providerUsed;
      }

      const { data: insertedMessages } = await db.from("chatbot_messages").insert([
        {
          tenant_id: actor.tenantId,
          session_id: sessionId,
          role: "user",
          content: parsed.question,
        },
        {
          tenant_id: actor.tenantId,
          session_id: sessionId,
          role: "assistant",
          content: answer,
          citations_json: citations,
          tools_called_json: toolResult.toolsCalled,
          provider_used: providerUsed,
          grounded,
        },
      ]).select("id, role");
      // The assistant message id lets the person rate this answer (helpful / not helpful).
      const messageId = (insertedMessages as Array<{ id: string; role: string }> | null)?.find((m) => m.role === "assistant")?.id;

      await writeChatbotAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "chatbot.authenticated.asked",
        resourceType: "chatbot_sessions",
        resourceId: sessionId,
        ipHash,
        metadata: { tools_called: toolResult.toolsCalled, grounded, provider_used: providerUsed },
      });

      return {
        session_id: sessionId,
        answer,
        citations,
        tools_called: toolResult.toolsCalled,
        grounded,
        ...(messageId ? { message_id: messageId } : {}),
      };
    },

    // -----------------------------------------------------------------------
    // Conversation Sessions & Review
    // -----------------------------------------------------------------------
    async listSessions(actor: ChatbotActor) {
      let query = db
        .from("chatbot_sessions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("scope", "authenticated_portal")
        .order("last_active_at", { ascending: false })
        .limit(100);

      if (!OFFICE_ROLES.has(actor.role)) {
        query = query.eq("user_id", actor.userId);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async getSessionById(actor: ChatbotActor, sessionId: string) {
      const { data: session, error: sErr } = await db
        .from("chatbot_sessions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", sessionId)
        .eq("scope", "authenticated_portal")
        .maybeSingle();

      if (sErr) throw new ApiError(500, "server_error");
      if (!session) throw new ApiError(404, "not_found");

      if (!OFFICE_ROLES.has(actor.role) && session.user_id !== actor.userId) {
        throw new ApiError(403, "forbidden");
      }

      const { data: messages, error: mErr } = await db
        .from("chatbot_messages")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      if (mErr) throw new ApiError(500, "server_error");

      return { session, messages: messages ?? [] };
    },
  };
}
