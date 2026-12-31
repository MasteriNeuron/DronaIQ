import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

/** Own figure and a banded trust median only (needs the trust's opt-in, this school's own opt-in and five other opted-in schools). Never a peer's name or value. */
export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ url, ctx, svc }) => json(await svc.multicampus.schoolBenchmark(ctx, S.benchmarkSchema.parse({ metric: url.searchParams.get("metric") }).metric)));
/** The school takes part in peer benchmarking, or stops. Off until a school-wide principal turns it on. */
export const POST = tenantRoute("campus:approve", "core.multicampus", async ({ req, ctx, svc }) => { await svc.multicampus.benchmarkOptIn(ctx, S.benchmarkOptInSchema.parse(await readJson(req)).enabled); return json({ ok: true }); });
