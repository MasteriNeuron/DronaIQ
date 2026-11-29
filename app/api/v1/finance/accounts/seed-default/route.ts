import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/** Idempotent: re-running adds only what is missing. */
export const POST = tenantRoute("finance:coa_manage", "core.accounting", async ({ ctx, svc }) => json(await svc.finance.accounts.seedDefault(ctx), 201));
