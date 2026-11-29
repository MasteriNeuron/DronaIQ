import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { opsService } from "@/lib/modules/ops-intelligence/server";

/** Acknowledge, resolve or dismiss. `expected_version` must match the alert as the caller last saw it, or the answer is 409. */
export const PATCH = tenantRoute<{ id: string }>("ops:alerts_manage", "core.ops_intelligence", async ({ req, ctx, params }) =>
  json(await opsService().transition(ctx, z.string().uuid().parse(params.id), await readJson(req))));
