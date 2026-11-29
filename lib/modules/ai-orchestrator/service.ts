import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { createFinanceIntelligenceService } from "../finance/intelligence-service";
import { createFinanceService } from "../finance/service";
import { createGateService } from "../gate/service";
import { createInventoryService } from "../inventory/service";
import { createLeaveService } from "../leave/service";
import { createLibraryService } from "../library/service";
import { createMessagingService } from "../messaging/service";
import { createMisService } from "../mis/service";
import { createOpsIntelligenceService } from "../ops-intelligence/service";
import { createPortalsService } from "../portals/service";
import { createTimetableService } from "../timetable/service";
import { agentForRole } from "./agents";
import { resolveAiContext } from "./context";
import { createAiGateway, type AIModelProvider } from "./gateway";
import { createKnowledgeSync } from "./knowledge-sync";
import { createProviderConfigService } from "./provider-config";
import type { FetchLike } from "./provider-adapters";
import { createNlMis } from "./nl-mis";
import { createOrchestrator, createUsageSink } from "./orchestrator";
import { createToolRegistry, type ToolDeps } from "./tool-registry";
import type { Language } from "./types";

export const feedbackInput = z.object({
  message_id: z.string().uuid(),
  rating: z.enum(["helpful", "not_helpful", "cleared"]),
  note: z.string().trim().max(500).optional(),
}).strict();

export const usageQuery = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() }).strict();

/**
 * Wires the orchestrator to the real school services. The gateway has no model providers unless one is injected, which keeps every
 * answer on the deterministic in-process path until an approved in-India endpoint is configured.
 */
export function createAiOrchestratorService(db: SupabaseClient, opts: { providers?: readonly AIModelProvider[]; now?: () => Date; deps?: Partial<ToolDeps>; fetchImpl?: FetchLike; encryptionKey?: Buffer } = {}) {
  const rpc = db as unknown as Rpc;
  const now = opts.now ?? (() => new Date());
  const deps: ToolDeps = {
    db: rpc, now,
    mis: createMisService(rpc), portals: createPortalsService(rpc), finance: createFinanceService(rpc), intel: createFinanceIntelligenceService(rpc),
    leave: createLeaveService(db), inventory: createInventoryService(db), gate: createGateService(db), library: createLibraryService(db),
    messaging: createMessagingService(rpc), timetable: createTimetableService(db), ops: createOpsIntelligenceService(rpc, { now }), ...opts.deps,
  };
  const registry = createToolRegistry(deps, {
    audit: async (r) => { await call(rpc, "ai_audit", { p_tenant_id: r.tenantId, p_actor: r.actor, p_action: r.action, p_resource_type: "ai_tool", p_resource_id: r.resourceId, p_metadata: r.metadata }); },
  });
  const providerConfig = createProviderConfigService(rpc, { fetchImpl: opts.fetchImpl, encryptionKey: opts.encryptionKey });
  // the school's own enabled providers are looked up per request; with none (or no encryption key) every answer stays on the in-process path
  const gateway = createAiGateway({ providers: opts.providers ?? [], tenantProviders: (t) => providerConfig.tenantProviders(t), usage: createUsageSink(rpc) });
  const orchestrator = createOrchestrator({ db: rpc, registry, gateway, now });
  return {
    registry, gateway, orchestrator, providerConfig,
    nlMis: createNlMis({ registry, gateway, meter: (ctx) => orchestrator.meter(ctx, agentForRole(ctx.role)) }),
    sync: createKnowledgeSync(rpc, { now }),
    /** Who is asking, from the database. The tenant and user come from the validated session, never the request. */
    context: (c: { tenantId: string; userId: string }, language: Language = "en") => resolveAiContext(rpc, { tenantId: c.tenantId, userId: c.userId, language }),
    async feedback(c: { tenantId: string; userId: string }, raw: unknown) {
      const i = feedbackInput.parse(raw);
      return call<{ message_id: string; rating: string | null }>(rpc, "chatbot_feedback_record", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_message_id: i.message_id, p_rating: i.rating, p_note: i.note ?? null });
    },
  };
}
export type AiOrchestratorService = ReturnType<typeof createAiOrchestratorService>;
