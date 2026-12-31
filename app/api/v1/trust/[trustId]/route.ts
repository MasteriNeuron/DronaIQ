import { trustRoute } from "@/lib/api/trust";
import { json } from "@/lib/api/errors";

type P = { trustId: string };
export const GET = trustRoute<P>(async ({ userId, trust, params }) => json(await trust.overview(userId, params.trustId)));
