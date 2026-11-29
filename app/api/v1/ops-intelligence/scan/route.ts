import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { opsService } from "@/lib/modules/ops-intelligence/server";

/** Runs the deterministic scanners now. A second scan while one is running gets 409. */
export const POST = tenantRoute("ops:scan", "core.ops_intelligence", async ({ ctx }) => json(await opsService().runScan(ctx)));
