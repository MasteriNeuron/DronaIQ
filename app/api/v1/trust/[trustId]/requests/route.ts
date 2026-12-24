import { trustRoute } from "@/lib/api/trust";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { trustId: string };
export const POST = trustRoute<P>(async ({ req, userId, trust, params }) => json({ id: await trust.request(userId, params.trustId, S.trustRequestSchema.parse(await readJson(req))) }, 201));
