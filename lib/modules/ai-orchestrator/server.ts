import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAiOrchestratorService } from "./service";
import type { OrchestrationResult } from "./orchestrator";

/** One service per request, on the server-side client. Routes pass the validated session's tenant and user, never a body field. */
export const aiService = () => createAiOrchestratorService(createAdminClient());

export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) });
export const taskFilter = z.object({ status: z.enum(["created", "planning", "running", "awaiting_approval", "completed", "failed", "cancelled", "expired"]).optional(), agent_key: z.string().max(40).optional() });
export const proposalFilter = z.object({ status: z.enum(["draft", "approved", "dismissed"]).optional(), proposal_type: z.enum(["executive_brief", "circular_draft", "parent_reply_draft", "substitution_plan"]).optional() });
export const idParam = z.string().uuid();

/** The shape the browser sees: the answer, where it came from, and the draft(s) waiting for a person. */
export function publicResult(r: OrchestrationResult) {
  return {
    task: { id: r.task.id, status: r.task.status, agent_key: r.task.agent_key, error_code: r.task.error_code },
    answer: r.answer, grounded: r.grounded, citations: r.citations, proposals: r.proposals, duplicate: r.duplicate,
    reported_at: (r.task.result_json as { reported_at?: string } | null)?.reported_at ?? null,
  };
}

export const compact = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
