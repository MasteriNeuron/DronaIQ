import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

/** Own figure and the trust median only (needs the trust's opt-in and five other schools). Never a peer's name or value. */
export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ url, ctx, svc }) => json(await svc.multicampus.schoolBenchmark(ctx, S.benchmarkSchema.parse({ metric: url.searchParams.get("metric") }).metric)));
