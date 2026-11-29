import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/** The active plan catalogue: prices in whole paise (before GST), billing cycles and what each plan switches on. */
export const GET = tenantRoute("billing:read", "core.billing", async ({ svc }) => json(await svc.billing.plans()));
