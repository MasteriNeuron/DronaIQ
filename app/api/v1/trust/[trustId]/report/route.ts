import { trustRoute } from "@/lib/api/trust";
import { json } from "@/lib/api/errors";

type P = { trustId: string };
/** Aggregates only, for schools that granted this user access; groups below the trust's minimum size are suppressed. Every read is audited. */
export const GET = trustRoute<P>(async ({ userId, trust, params }) => json(await trust.report(userId, params.trustId)));
