import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import { GROUNDED_REFUSAL_MESSAGE } from "../chatbot/rag-engine";
import { AGENTS, agentForRole, canUseAgent, isBriefRequest, planTools, systemPromptFor, type PlannedStep } from "./agents";
import type { AiGateway, UsageRow, UsageSink } from "./gateway";
import { fenceSnippets, type KnowledgeHit } from "./knowledge";
import type { ToolInvocation, ToolRegistry } from "./tool-registry";
import { AGENT_KEYS, type AgentKey, type AiContext, type Citation, type ProposalType, type Row, type TaskStatus } from "./types";

export const orchestrateInput = z.object({
  agent_key: z.enum(AGENT_KEYS).optional(),
  prompt: z.string().trim().min(2).max(2000),
  language: z.enum(["en", "hi"]).default("en"),
  idempotency_key: z.string().trim().min(8).max(120),
  /** Structured details a drafting tool needs (keyed by tool id). Validated by that tool's own schema. */
  params: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
}).strict();
export type OrchestrateInput = z.infer<typeof orchestrateInput>;

export const briefInput = z.object({ idempotency_key: z.string().trim().min(8).max(120), language: z.enum(["en", "hi"]).default("en") }).strict();
export const decideInput = z.object({ decision: z.enum(["approve", "dismiss"]), note: z.string().trim().max(500).optional() }).strict();
export const quotaInput = z.object({
  monthly_request_cap: z.number().int().min(0).nullable().optional(), monthly_token_cap: z.number().int().min(0).nullable().optional(),
  soft_warning_pct: z.number().int().min(1).max(100).optional(), hard_cap_enabled: z.boolean().optional(), enabled_agent_keys: z.array(z.enum(AGENT_KEYS)).optional(),
}).strict();

interface TaskRow { id: string; status: TaskStatus; agent_key: AgentKey; result_json: Row; citations_json: Citation[]; plan_json: unknown[]; error_code: string | null; created_by: string; created_at: string; updated_at: string; completed_at: string | null; proposals?: Row[] }

export interface OrchestrationResult { task: TaskRow; answer: string; grounded: boolean; citations: Citation[]; proposals: Row[]; duplicate: boolean }

/** Moves a task only forward and only from a state that allows it; a second writer loses instead of overwriting. */
const FLOW: Record<string, TaskStatus[]> = { planning: ["created"], running: ["planning"], awaiting_approval: ["running"], completed: ["running", "awaiting_approval"], failed: ["created", "planning", "running"], cancelled: ["created", "planning", "running", "awaiting_approval"], expired: ["awaiting_approval"] };

export function createUsageSink(db: Rpc): UsageSink {
  return { async record(tenantId, row: UsageRow) { await call(db, "ai_usage_record", { p_tenant_id: tenantId, p_data: row }); } };
}

export function createOrchestrator(deps: { db: Rpc; registry: ToolRegistry; gateway: AiGateway; now?: () => Date }) {
  const { db, registry, gateway } = deps;
  const now = () => (deps.now ?? (() => new Date()))();
  const move = (ctx: AiContext, id: string, to: TaskStatus, patch: Row = {}) => call<TaskRow>(db, "ai_task_transition", { p_tenant_id: ctx.tenantId, p_task_id: id, p_from: FLOW[to], p_to: to, p_patch: patch });
  const refuse = (ctx: AiContext, agent: AgentKey, feature: string, status: UsageRow["status"] | "quota_exceeded") =>
    call(db, "ai_usage_record", { p_tenant_id: ctx.tenantId, p_data: { user_id: ctx.userId, agent_key: agent, feature_key: feature, model_id: "none", status, grounded: false, pii_scrubbed: false } }).catch(() => undefined);
  const audit = (ctx: AiContext, action: string, resource: string, metadata: Row = {}) =>
    call(db, "ai_audit", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_action: action, p_resource_type: "ai_agent_task", p_resource_id: resource, p_metadata: metadata }).catch(() => undefined);

  async function polishWith(ctx: AiContext, agent: AgentKey, taskId: string) {
    return async (text: string, kind: "circular" | "parent_reply") => {
      const r = await gateway.generate({
        taskClass: "drafting", sensitivity: kind === "parent_reply" ? "personal" : "internal", language: ctx.language,
        systemPrompt: "Improve the wording of this draft. Keep every fact, name, date and number exactly as written, add nothing, and keep it short and polite. Reply with the draft text only.",
        userPrompt: text, knownPii: { studentNames: ctx.students.map((s) => s.name) },
      }, { tenantId: ctx.tenantId, userId: ctx.userId, taskId, agentKey: agent, featureKey: `draft.${kind}`, grounded: false });
      return r.text.trim() || text;
    };
  }

  /** Runs planned steps through the registry; one failing step never takes the others down. */
  async function runSteps(ctx: AiContext, agent: AgentKey, taskId: string, steps: PlannedStep[], signal?: AbortSignal) {
    const polish = await polishWith(ctx, agent, taskId);
    const results: Array<{ step: PlannedStep; r?: ToolInvocation; error?: string }> = [];
    for (const step of steps) {
      try { results.push({ step, r: await registry.invoke(step.tool_id, step.input, ctx, { signal, polish }) }); }
      catch (e) { results.push({ step, error: e instanceof ApiError ? e.code : "tool_failed" }); }
    }
    return results;
  }

  async function answerFrom(ctx: AiContext, agent: AgentKey, taskId: string, question: string, results: Awaited<ReturnType<typeof runSteps>>, signal?: AbortSignal) {
    const profile = AGENTS[agent];
    const parts: string[] = [];
    let grounded = false, flagged = false;
    const citations: Citation[] = [];
    for (const { r } of results) {
      if (!r) continue;
      citations.push(...r.citations);
      if (r.tool_id === "knowledge.search") {
        const hit = r.output as KnowledgeHit;
        flagged ||= hit.injection_flagged;
        if (hit.snippets.length === 0) { await refuse(ctx, agent, "qa.no_source", "refused"); continue; }
        const g = await gateway.generate({
          taskClass: profile.taskClass === "reasoning" ? "qa" : profile.taskClass, sensitivity: profile.sensitivity, language: ctx.language, signal,
          systemPrompt: systemPromptFor(profile, ctx), userPrompt: question, snippets: fenceSnippets(hit.snippets), knownPii: { studentNames: ctx.students.map((s) => s.name) },
        }, { tenantId: ctx.tenantId, userId: ctx.userId, taskId, agentKey: agent, featureKey: "qa.grounded", grounded: true });
        parts.push(g.text); grounded = true;
      } else if (r.mode === "read") { parts.push(r.summary); grounded = true; }
    }
    return { answer: parts.length ? parts.join("\n") : GROUNDED_REFUSAL_MESSAGE, grounded: parts.length > 0 && grounded, citations, flagged };
  }

  async function persistProposals(ctx: AiContext, taskId: string, results: Awaited<ReturnType<typeof runSteps>>) {
    const out: Row[] = [];
    for (const { r } of results) {
      if (!r || r.mode !== "propose") continue;
      const d = r.output as { proposal_type: ProposalType; title: string; body: string; payload: Row };
      out.push(await call<Row>(db, "ai_proposal_create", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: { task_id: taskId, proposal_type: d.proposal_type, title: d.title, body: d.body, payload_json: d.payload, citations_json: r.citations } }));
    }
    return out;
  }

  async function finish(ctx: AiContext, agent: AgentKey, task: TaskRow, question: string, steps: PlannedStep[], extraNote: string | null, signal?: AbortSignal): Promise<OrchestrationResult> {
    await move(ctx, task.id, "running", { plan_json: steps });
    const results = await runSteps(ctx, agent, task.id, steps, signal);
    const a = await answerFrom(ctx, agent, task.id, question, results, signal);
    const proposals = await persistProposals(ctx, task.id, results);
    const lines = results.filter((x) => x.r?.mode === "propose").map((x) => x.r!.summary);
    const answer = [a.answer === GROUNDED_REFUSAL_MESSAGE && lines.length ? "" : a.answer, ...lines, extraNote ?? ""].filter(Boolean).join("\n") || GROUNDED_REFUSAL_MESSAGE;
    const failed = results.filter((x) => x.error).map((x) => ({ tool_id: x.step.tool_id, error: x.error }));
    const reported = results.map((x) => x.r?.as_of).filter(Boolean).sort().pop() ?? now().toISOString();
    const body = { answer, grounded: a.grounded, agent_key: agent, language: ctx.language, reported_at: reported, injection_flagged: a.flagged, steps: results.map((x) => ({ tool_id: x.step.tool_id, ok: !x.error, ...(x.error ? { error: x.error } : { summary: x.r!.summary, as_of: x.r!.as_of }) })), proposal_ids: proposals.map((p) => p.id), failed };
    const allFailed = steps.length > 0 && results.every((x) => x.error);
    if (allFailed) {
      const t = await move(ctx, task.id, "failed", { result_json: body, error_code: failed[0]?.error ?? "tool_failed" });
      return { task: t, answer: GROUNDED_REFUSAL_MESSAGE, grounded: false, citations: [], proposals: [], duplicate: false };
    }
    const t = await move(ctx, task.id, proposals.length ? "awaiting_approval" : "completed", { result_json: body, citations_json: a.citations });
    await audit(ctx, "ai.task_finished", task.id, { agent, status: t.status, grounded: a.grounded, steps: steps.length });
    return { task: t, answer, grounded: a.grounded, citations: a.citations, proposals, duplicate: false };
  }

  async function open(ctx: AiContext, agent: AgentKey, key: string, prompt: string): Promise<{ task: TaskRow; created: boolean }> {
    const r = await call<{ created: boolean; task: TaskRow }>(db, "ai_task_create", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: { idempotency_key: key, agent_key: agent, language: ctx.language, prompt_text: prompt } });
    return r;
  }

  /** Quota gate for requests that are not tasks (natural-language MIS): counts against the same monthly allowance. */
  async function meter(ctx: AiContext, agent: AgentKey) {
    const q = await call<{ allowed: boolean; agent_enabled: boolean }>(db, "ai_quota_check", { p_tenant_id: ctx.tenantId, p_agent_key: agent, p_now: now().toISOString() });
    if (!q.allowed) { await refuse(ctx, agent, "quota", "quota_exceeded"); throw q.agent_enabled ? new ApiError(429, "ai_quota_exceeded", "this school's monthly AI allowance is used up") : new ApiError(403, "agent_disabled"); }
    await call(db, "ai_usage_record", { p_tenant_id: ctx.tenantId, p_data: { user_id: ctx.userId, agent_key: agent, feature_key: "task", model_id: "none", status: "ok", grounded: false, pii_scrubbed: false } });
  }

  async function admit(ctx: AiContext, agent: AgentKey, task: TaskRow) {
    const q = await call<{ allowed: boolean; agent_enabled: boolean; over_cap: boolean; soft_warning: boolean }>(db, "ai_quota_check", { p_tenant_id: ctx.tenantId, p_agent_key: agent, p_now: now().toISOString() });
    if (q.allowed) {
      // One 'task' row per admitted request is what the monthly request cap counts.
      await call(db, "ai_usage_record", { p_tenant_id: ctx.tenantId, p_data: { user_id: ctx.userId, task_id: task.id, agent_key: agent, feature_key: "task", model_id: "none", status: "ok", grounded: false, pii_scrubbed: false } });
      return q;
    }
    await refuse(ctx, agent, "quota", "quota_exceeded");
    await move(ctx, task.id, "failed", { error_code: q.agent_enabled ? "quota_exceeded" : "agent_disabled" });
    await audit(ctx, "ai.quota_blocked", task.id, { agent, agent_enabled: q.agent_enabled });
    throw q.agent_enabled ? new ApiError(429, "ai_quota_exceeded", "this school's monthly AI allowance is used up") : new ApiError(403, "agent_disabled");
  }

  const duplicate = async (ctx: AiContext, task: TaskRow): Promise<OrchestrationResult> => {
    const full = await call<TaskRow>(db, "ai_task_get", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_task_id: task.id });
    const r = (full.result_json ?? {}) as Row;
    return { task: full, answer: String(r.answer ?? ""), grounded: r.grounded === true, citations: full.citations_json ?? [], proposals: full.proposals ?? [], duplicate: true };
  };

  return {
    async orchestrate(ctx: AiContext, raw: unknown, signal?: AbortSignal): Promise<OrchestrationResult> {
      const i = orchestrateInput.parse(raw);
      if (!ctx.userId) throw new ApiError(401, "unauthenticated");
      const lctx: AiContext = { ...ctx, language: i.language };
      const agent = i.agent_key ?? agentForRole(ctx.role);
      if (!canUseAgent(agent, ctx.role)) throw new ApiError(403, "forbidden");
      const { task, created } = await open(lctx, agent, i.idempotency_key, i.prompt);
      if (!created) return duplicate(lctx, task);
      await admit(lctx, agent, task);
      try {
        await move(lctx, task.id, "planning");
        const brief = AGENTS[agent].toolIds.includes("finance.fee_collection") && agent === "principal_intelligence" && isBriefRequest(i.prompt);
        const { steps, needs } = brief ? { steps: briefSteps(lctx, agent), needs: [] as string[] } : planTools(AGENTS[agent], i.prompt, lctx, registry, i.params ?? {});
        const note = needs.length ? `To prepare that draft I need details: ${needs.join(", ")}.` : null;
        return await finish(lctx, agent, task, i.prompt, steps, note, signal);
      } catch (e) {
        await move(lctx, task.id, "failed", { error_code: e instanceof ApiError ? e.code : "internal_error" }).catch(() => undefined);
        throw e;
      }
    },

    /** The principal's executive brief: figures from the services, composed without a model, held as a draft for review. */
    async brief(ctx: AiContext, raw: unknown): Promise<OrchestrationResult> {
      const i = briefInput.parse(raw);
      if (!ctx.userId) throw new ApiError(401, "unauthenticated");
      const lctx: AiContext = { ...ctx, language: i.language };
      const agent: AgentKey = "principal_intelligence";
      if (!canUseAgent(agent, ctx.role)) throw new ApiError(403, "forbidden");
      const { task, created } = await open(lctx, agent, i.idempotency_key, "executive brief");
      if (!created) return duplicate(lctx, task);
      await admit(lctx, agent, task);
      try {
        await move(lctx, task.id, "planning");
        await move(lctx, task.id, "running", { plan_json: briefSteps(lctx, agent) });
        const results = await runSteps(lctx, agent, task.id, briefSteps(lctx, agent));
        const ok = results.filter((x) => x.r && x.r.mode === "read");
        if (ok.length === 0) { const t = await move(lctx, task.id, "failed", { error_code: "no_data" }); return { task: t, answer: GROUNDED_REFUSAL_MESSAGE, grounded: false, citations: [], proposals: [], duplicate: false }; }
        const reported = ok.map((x) => x.r!.as_of).sort().pop()!;
        const title = lctx.language === "hi" ? "कार्यकारी सारांश" : "Executive brief";
        const body = [`${title} — ${lctx.schoolName}`, ...ok.map((x) => `• ${x.r!.summary}`), `${lctx.language === "hi" ? "रिपोर्ट समय" : "Reported at"}: ${reported}`].join("\n");
        const citations = ok.flatMap((x) => x.r!.citations);
        const p = await call<Row>(db, "ai_proposal_create", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: { task_id: task.id, proposal_type: "executive_brief", title, body, payload_json: { reported_at: reported, sources: ok.map((x) => x.step.tool_id) }, citations_json: citations } });
        const t = await move(lctx, task.id, "awaiting_approval", { result_json: { answer: body, grounded: true, agent_key: agent, reported_at: reported, proposal_ids: [p.id], steps: results.map((x) => ({ tool_id: x.step.tool_id, ok: !x.error, ...(x.error ? { error: x.error } : {}) })) }, citations_json: citations });
        await audit(lctx, "ai.task_finished", task.id, { agent, status: t.status, brief: true });
        return { task: t, answer: body, grounded: true, citations, proposals: [p], duplicate: false };
      } catch (e) {
        await move(lctx, task.id, "failed", { error_code: e instanceof ApiError ? e.code : "internal_error" }).catch(() => undefined);
        throw e;
      }
    },

    meter,

    async cancel(ctx: AiContext, taskId: string) {
      await call(db, "ai_task_get", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_task_id: taskId });
      return move(ctx, taskId, "cancelled");
    },

    listTasks: (ctx: AiContext, filters: Row = {}, page = { limit: 50, offset: 0 }) => call<{ items: TaskRow[] }>(db, "ai_tasks_list", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
    getTask: (ctx: AiContext, id: string) => call<TaskRow>(db, "ai_task_get", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_task_id: id }),
    listProposals: (ctx: AiContext, filters: Row = {}, page = { limit: 50, offset: 0 }) => call<{ items: Row[] }>(db, "ai_proposals_list", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_filters: filters, p_limit: page.limit, p_offset: page.offset }),
    async decideProposal(ctx: AiContext, id: string, raw: unknown) {
      const i = decideInput.parse(raw);
      return call<Row>(db, "ai_proposal_decide", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_proposal_id: id, p_decision: i.decision, p_note: i.note ?? null });
    },
    usage: (ctx: AiContext, range: { from: string; to: string }) => call<Row>(db, "ai_usage_summary", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_from: range.from, p_to: range.to }),
    quota: (ctx: AiContext) => call<Row>(db, "ai_quota_get", { p_tenant_id: ctx.tenantId, p_now: now().toISOString() }),
    setQuota: (ctx: AiContext, raw: unknown) => call<Row>(db, "ai_quota_set", { p_tenant_id: ctx.tenantId, p_actor: ctx.userId, p_data: quotaInput.parse(raw) }),
  };

  function briefSteps(ctx: AiContext, agent: AgentKey): PlannedStep[] {
    const ids = ["academic.attendance_today", "portal.principal_overview", "finance.fee_collection", "admissions.funnel", "academic.exam_publication_status", "ops.pending_leave", "ops.low_stock", "finance.cashflow_insights"];
    return ids.filter((id) => AGENTS[agent].toolIds.includes(id) && registry.isAccessible(id, ctx)).map((tool_id) => ({ tool_id, input: {} }));
  }
}
export type Orchestrator = ReturnType<typeof createOrchestrator>;
