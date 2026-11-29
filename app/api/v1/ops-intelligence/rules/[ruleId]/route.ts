import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { opsService } from "@/lib/modules/ops-intelligence/server";

/** Saves the next version of one rule. The previous version stays on record for the alerts it produced. */
export const PATCH = tenantRoute<{ ruleId: string }>("ops:rules_manage", "core.ops_intelligence", async ({ req, ctx, params }) =>
  json(await opsService().updateRule(ctx, params.ruleId, await readJson(req))));
