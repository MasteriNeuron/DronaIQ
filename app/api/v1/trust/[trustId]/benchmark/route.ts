import { trustRoute } from "@/lib/api/trust";
import { json } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { trustId: string };
export const GET = trustRoute<P>(async ({ url, userId, trust, params }) => json(await trust.benchmark(userId, params.trustId, S.benchmarkSchema.parse({ metric: url.searchParams.get("metric") }).metric)));
